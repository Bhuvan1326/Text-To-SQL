import { createRequire } from "node:module";
import type { DatabaseSync as DatabaseSyncType } from "node:sqlite";

import { detectSensitiveColumns } from "@text-to-sql/security";
import type { SchemaTable, ForeignKey, SchemaColumn } from "@text-to-sql/shared";

import type {
  DatabaseAdapter,
  ExecuteReadOnlyOptions,
  ExecuteReadOnlyResult
} from "./adapter-interface.js";
import { assertSingleStatement } from "./shared/sql-guard.js";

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
    assertSingleStatement(query);
    const db = new DatabaseSync(filePath, { readOnly: true });
    const start = performance.now();
    try {
      const timeoutHandle = setTimeout(() => {
        try {
          db.close();
        } catch {}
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
      } catch {}
    }
  }
}

function quoteIdentifier(identifier: string): string {
  return `"${identifier.replace(/"/g, '""')}"`;
}

function inferJsTypeLabel(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "number") return Number.isInteger(value) ? "integer" : "real";
  if (typeof value === "bigint") return "integer";
  if (Buffer.isBuffer(value)) return "blob";
  return "text";
}
