import { createRequire } from "node:module";
import type { DatabaseSync as DatabaseSyncType } from "node:sqlite";

import { detectSensitiveColumns } from "@querypilot/security";
import type { SchemaTable, ForeignKey, SchemaColumn } from "@querypilot/shared";

import type {
  DatabaseAdapter,
  ExecuteReadOnlyOptions,
  ExecuteReadOnlyResult
} from "./adapter-interface.js";

// node:sqlite is loaded via createRequire rather than a static ESM import.
// It's a newer Node built-in (stable usage requires Node >=22.5) that
// some bundler/test-runner toolchains (Vite's dependency externalization
// in particular) don't yet recognize as a Node built-in, causing them to
// try to resolve "sqlite" as a bare npm package and fail. A plain runtime
// require() call is invisible to static import analysis and side-steps
// that entirely — this is not a difference in what actually gets loaded
// at runtime, only in how it's requested.
const nodeRequire = createRequire(import.meta.url);
const { DatabaseSync } = nodeRequire("node:sqlite") as { DatabaseSync: typeof DatabaseSyncType };

interface SqliteMasterRow {
  name: string;
  type: string;
}
interface TableInfoRow {
  name: string;
  type: string;
  notnull: number;
  pk: number;
}
interface ForeignKeyRow {
  table: string;
  from: string;
  to: string;
}
interface IndexListRow {
  name: string;
}

/**
 * SQLite adapter. Used for:
 *  - Uploaded .db/.sqlite/.sqlite3 files (Private Execution Mode).
 *  - The isolated temp SQLite database that CSV/JSON imports land in.
 *
 * Every connection this adapter opens for schema inspection or execution
 * is opened with `readOnly: true`, which SQLite enforces at the engine
 * level — this is defense-in-depth on top of the AST-level validator in
 * apps/sql-engine (docs/THREAT_MODEL.md T19).
 */
export class SqliteAdapter implements DatabaseAdapter {
  readonly dialect = "sqlite" as const;

  async extractSchema(filePath: string): Promise<SchemaTable[]> {
    const db = new DatabaseSync(filePath, { readOnly: true });
    try {
      const masterRows = db
        .prepare(
          "SELECT name, type FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%'"
        )
        .all() as unknown as SqliteMasterRow[];

      const tables: SchemaTable[] = [];
      for (const master of masterRows) {
        const columnRows = db
          .prepare(`PRAGMA table_info(${quoteIdentifier(master.name)})`)
          .all() as unknown as TableInfoRow[];
        const fkRows = db
          .prepare(`PRAGMA foreign_key_list(${quoteIdentifier(master.name)})`)
          .all() as unknown as ForeignKeyRow[];
        const indexRows = db
          .prepare(`PRAGMA index_list(${quoteIdentifier(master.name)})`)
          .all() as unknown as IndexListRow[];

        const sensitiveNames = new Set(detectSensitiveColumns(columnRows.map((c) => c.name)));

        const columns: SchemaColumn[] = columnRows.map((c) => ({
          name: c.name,
          type: c.type || "unknown",
          nullable: c.notnull === 0 && c.pk === 0,
          primaryKey: c.pk > 0,
          sensitive: sensitiveNames.has(c.name)
        }));

        const foreignKeys: ForeignKey[] = fkRows.map((fk) => ({
          column: fk.from,
          referencesTable: fk.table,
          referencesColumn: fk.to
        }));

        let approxRowCount: number | null = null;
        if (master.type === "table") {
          try {
            // Identifier comes from sqlite_master (trusted, enumerated above), never from user/query text.
            /* eslint-disable no-restricted-syntax */
            const row = db
              .prepare(`SELECT COUNT(*) AS c FROM ${quoteIdentifier(master.name)}`)
              .get() as { c: number } | undefined;
            /* eslint-enable no-restricted-syntax */
            approxRowCount = row?.c ?? null;
          } catch {
            approxRowCount = null;
          }
        }

        tables.push({
          name: master.name,
          columns,
          foreignKeys,
          indexes: indexRows.map((i) => i.name),
          approxRowCount,
          isView: master.type === "view"
        });
      }

      return tables;
    } finally {
      db.close();
    }
  }

  async executeReadOnly(
    filePath: string,
    query: string,
    options: ExecuteReadOnlyOptions
  ): Promise<ExecuteReadOnlyResult> {
    const db = new DatabaseSync(filePath, { readOnly: true });
    const start = performance.now();
    try {
      // node:sqlite is synchronous and has no native per-statement timeout;
      // we enforce a coarse wall-clock timeout around the call instead.
      // Documented limitation: a truly malicious/pathological query could
      // still run past this check before we notice — full statement-level
      // cancellation is tracked as a follow-up (docs/TODO.md, Phase 6).
      const timeoutHandle = setTimeout(() => {
        try {
          db.close();
        } catch {
          // already closed
        }
      }, options.timeoutMs);

      let rows: Record<string, unknown>[];
      try {
        rows = db.prepare(query).all() as unknown as Record<string, unknown>[];
      } finally {
        clearTimeout(timeoutHandle);
      }

      const truncated = rows.length > options.maxRows;
      const limited = truncated ? rows.slice(0, options.maxRows) : rows;
      const columnNames = limited.length > 0 ? Object.keys(limited[0]!) : [];

      return {
        columns: columnNames.map((name) => ({ name, type: inferJsTypeLabel(limited[0]?.[name]) })),
        rows: limited.map((r) => columnNames.map((c) => r[c])),
        truncated,
        executionTimeMs: Math.round(performance.now() - start)
      };
    } finally {
      try {
        db.close();
      } catch {
        // may already be closed by the timeout handler above
      }
    }
  }
}

function quoteIdentifier(identifier: string): string {
  // SQLite identifier quoting: double the embedded double-quotes and wrap.
  // Used only for PRAGMA/COUNT calls against names we ourselves just read
  // out of sqlite_master — never user-supplied query text.
  return `"${identifier.replace(/"/g, '""')}"`;
}

function inferJsTypeLabel(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "number") return Number.isInteger(value) ? "integer" : "real";
  if (typeof value === "bigint") return "integer";
  if (Buffer.isBuffer(value)) return "blob";
  return "text";
}
