import { createRequire } from "node:module";
import type { DatabaseSync as DatabaseSyncType } from "node:sqlite";

// node:sqlite loaded via createRequire rather than a static import — see
// packages/database-adapters/src/sqlite-adapter.ts for why (Vite/bundler
// dependency-externalization gap for this newer Node built-in).
const nodeRequire = createRequire(import.meta.url);
const { DatabaseSync } = nodeRequire("node:sqlite") as { DatabaseSync: typeof DatabaseSyncType };

/**
 * CSV import → temp SQLite pipeline (product spec §13):
 *   upload -> validate -> infer columns/types -> schema preview -> user
 *   approves -> committed as the session's active schema.
 *
 * This module only handles parsing/inference/SQLite construction. File
 * size, row count, MIME/magic-byte validation, and filename sanitization
 * are enforced by the caller (apps/api/src/routes/schema.ts) using the
 * existing @querypilot/security primitives — this module does not
 * duplicate that.
 */

export interface ParsedTabularData {
  headers: string[];
  /** Raw string/JSON-primitive cell values, one array per row, aligned to `headers`. */
  rows: unknown[][];
}

/**
 * A small dependency-free RFC4180-style CSV parser: handles quoted
 * fields, embedded commas/newlines within quotes, and escaped ("")
 * quotes. Does not attempt to support every CSV dialect variant (e.g.
 * alternate delimiters) — sufficient for the "upload a CSV export" use
 * case this feature targets.
 */
export function parseCsv(text: string): ParsedTabularData {
  const allRows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let sawAnyContent = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
      sawAnyContent = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
      sawAnyContent = true;
    } else if (ch === "\r") {
      // skip; \n (below) closes the row for both \n and \r\n line endings
    } else if (ch === "\n") {
      row.push(field);
      allRows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
      sawAnyContent = true;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    allRows.push(row);
  }

  if (!sawAnyContent && allRows.length === 0) {
    return { headers: [], rows: [] };
  }

  const headers = allRows.shift() ?? [];
  return { headers, rows: allRows };
}

export class TabularImportError extends Error {}

/**
 * Accepts a JSON array of flat objects (product spec §14 example:
 * `[{"name": "Alice", "salary": 50000}]`). Rejects anything else
 * (non-array, nested objects/arrays as values, empty array) rather than
 * guessing a structure — an unsafe/unexpected JSON shape is refused, not
 * silently reinterpreted.
 */
export function parseJsonRecords(text: string): ParsedTabularData {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new TabularImportError("The file is not valid JSON.");
  }

  if (!Array.isArray(parsed)) {
    throw new TabularImportError('Expected a JSON array of objects, e.g. [{"name": "Alice"}].');
  }
  if (parsed.length === 0) {
    throw new TabularImportError("The JSON array is empty.");
  }
  if (!parsed.every((r) => typeof r === "object" && r !== null && !Array.isArray(r))) {
    throw new TabularImportError("Every array element must be a flat JSON object.");
  }

  const records = parsed as Array<Record<string, unknown>>;
  const headerSet = new Set<string>();
  for (const record of records) {
    for (const key of Object.keys(record)) headerSet.add(key);
  }
  const headers = [...headerSet];

  for (const record of records) {
    for (const value of Object.values(record)) {
      if (value !== null && typeof value === "object") {
        throw new TabularImportError(
          "Nested objects/arrays are not supported — only flat key-value records."
        );
      }
    }
  }

  const rows = records.map((record) => headers.map((h) => record[h] ?? null));
  return { headers, rows };
}

const INTEGER_RE = /^-?\d+$/;
const REAL_RE = /^-?\d+\.\d+$/;

function inferSqliteType(values: unknown[]): "INTEGER" | "REAL" | "TEXT" {
  let sawInteger = false;
  let sawReal = false;
  let sawNonNumeric = false;

  for (const v of values) {
    if (v === null || v === undefined || v === "") continue;
    if (typeof v === "number") {
      if (Number.isInteger(v)) sawInteger = true;
      else sawReal = true;
      continue;
    }
    const str = String(v);
    if (INTEGER_RE.test(str)) sawInteger = true;
    else if (REAL_RE.test(str)) sawReal = true;
    else sawNonNumeric = true;
  }

  if (sawNonNumeric) return "TEXT";
  if (sawReal) return "REAL";
  if (sawInteger) return "INTEGER";
  return "TEXT";
}

/** Normalizes a raw name into a safe SQL identifier: alphanumeric/underscore, not starting with a digit, deduplicated. */
export function normalizeIdentifier(
  raw: string,
  usedNames: Set<string>,
  fallback = "column"
): string {
  let normalized = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (normalized.length === 0) normalized = fallback;
  if (/^[0-9]/.test(normalized)) normalized = `c_${normalized}`;
  normalized = normalized.slice(0, 63);

  let candidate = normalized;
  let suffix = 2;
  while (usedNames.has(candidate)) {
    candidate = `${normalized}_${suffix}`;
    suffix++;
  }
  usedNames.add(candidate);
  return candidate;
}

export interface ImportedTableInfo {
  tableName: string;
  columnNames: string[];
  columnTypes: Array<"INTEGER" | "REAL" | "TEXT">;
  rowCount: number;
  truncated: boolean;
}

/**
 * Builds a brand-new SQLite database at `filePath` (which must not
 * already exist — this always creates a fresh, isolated temp database,
 * never appends to an existing one) containing a single table populated
 * from the parsed tabular data, enforcing `maxRows`.
 */
export function buildSqliteFromTabularData(
  filePath: string,
  rawTableName: string,
  data: ParsedTabularData,
  maxRows: number
): ImportedTableInfo {
  if (data.headers.length === 0) {
    throw new TabularImportError("No columns were found in the file.");
  }
  if (data.rows.length === 0) {
    throw new TabularImportError("No data rows were found in the file.");
  }

  const usedColumnNames = new Set<string>();
  const columnNames = data.headers.map((h, i) =>
    normalizeIdentifier(h, usedColumnNames, `column_${i + 1}`)
  );

  const usedTableNames = new Set<string>();
  const tableName = normalizeIdentifier(rawTableName, usedTableNames, "imported_table");

  const truncated = data.rows.length > maxRows;
  const rows = truncated ? data.rows.slice(0, maxRows) : data.rows;

  const columnTypes = columnNames.map((_, colIndex) =>
    inferSqliteType(rows.map((r) => r[colIndex]))
  );

  const db = new DatabaseSync(filePath);
  try {
    const columnDefs = columnNames.map((name, i) => `"${name}" ${columnTypes[i]}`).join(", ");
    // Identifiers here (tableName, columnNames) were produced exclusively
    // by normalizeIdentifier() above, which restricts output to
    // [a-z0-9_] — never raw user/file input — mirroring the same
    // justified pattern already used in
    // packages/database-adapters/src/sqlite-adapter.ts.
    db.exec(`CREATE TABLE "${tableName}" (${columnDefs})`);

    const placeholders = columnNames.map(() => "?").join(", ");
    // eslint-disable-next-line no-restricted-syntax -- same identifier-only justification as above
    const insertStmt = db.prepare(`INSERT INTO "${tableName}" VALUES (${placeholders})`);

    db.exec("BEGIN");
    try {
      for (const row of rows) {
        insertStmt.run(...row.map((v) => coerceForInsert(v)));
      }
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  } finally {
    db.close();
  }

  return { tableName, columnNames, columnTypes, rowCount: rows.length, truncated };
}

function coerceForInsert(value: unknown): string | number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return value;
  if (typeof value === "boolean") return value ? 1 : 0;
  return String(value);
}
