import { createRequire } from "node:module";
import type { DatabaseSync as DatabaseSyncType } from "node:sqlite";

const nodeRequire = createRequire(import.meta.url);
const { DatabaseSync } = nodeRequire("node:sqlite") as { DatabaseSync: typeof DatabaseSyncType };

export interface ParsedTabularData {
  headers: string[];
  rows: unknown[][];
}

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
