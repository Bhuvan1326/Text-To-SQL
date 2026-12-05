import { rmSync } from "node:fs";
import { mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import type { DatabaseSync as DatabaseSyncType } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  buildSqliteFromTabularData,
  normalizeIdentifier,
  parseCsv,
  parseJsonRecords,
  TabularImportError
} from "./tabular-import.js";

const nodeRequire = createRequire(import.meta.url);
const { DatabaseSync } = nodeRequire("node:sqlite") as { DatabaseSync: typeof DatabaseSyncType };

describe("parseCsv", () => {
  it("parses a simple CSV with header and rows", () => {
    const result = parseCsv("name,salary\nAsha,150000\nRavi,120000\n");
    expect(result.headers).toEqual(["name", "salary"]);
    expect(result.rows).toEqual([
      ["Asha", "150000"],
      ["Ravi", "120000"]
    ]);
  });

  it("handles quoted fields with embedded commas", () => {
    const result = parseCsv('name,note\n"Asha, Patil","says ""hi"""\n');
    expect(result.rows).toEqual([["Asha, Patil", 'says "hi"']]);
  });

  it("handles a file without a trailing newline", () => {
    const result = parseCsv("a,b\n1,2");
    expect(result.rows).toEqual([["1", "2"]]);
  });

  it("handles CRLF line endings", () => {
    const result = parseCsv("a,b\r\n1,2\r\n3,4\r\n");
    expect(result.rows).toEqual([
      ["1", "2"],
      ["3", "4"]
    ]);
  });

  it("returns empty headers/rows for empty input", () => {
    const result = parseCsv("");
    expect(result.headers).toEqual([]);
    expect(result.rows).toEqual([]);
  });
});

describe("parseJsonRecords", () => {
  it("parses an array of flat objects, unioning keys across records", () => {
    const result = parseJsonRecords(
      '[{"name":"Alice","salary":50000},{"name":"Bob","city":"Pune"}]'
    );
    expect(result.headers.sort()).toEqual(["city", "name", "salary"].sort());
  });

  it("rejects non-array JSON", () => {
    expect(() => parseJsonRecords('{"name":"Alice"}')).toThrow(TabularImportError);
  });

  it("rejects an empty array", () => {
    expect(() => parseJsonRecords("[]")).toThrow(TabularImportError);
  });

  it("rejects nested objects", () => {
    expect(() => parseJsonRecords('[{"name":"Alice","address":{"city":"Pune"}}]')).toThrow(
      TabularImportError
    );
  });

  it("rejects malformed JSON", () => {
    expect(() => parseJsonRecords("not json")).toThrow(TabularImportError);
  });

  it("rejects an array of non-objects", () => {
    expect(() => parseJsonRecords("[1, 2, 3]")).toThrow(TabularImportError);
  });
});

describe("normalizeIdentifier", () => {
  it("lowercases and replaces unsafe characters", () => {
    const used = new Set<string>();
    expect(normalizeIdentifier("Customer Name", used)).toBe("customer_name");
  });

  it("prefixes an identifier that starts with a digit", () => {
    const used = new Set<string>();
    expect(normalizeIdentifier("2024_sales", used)).toBe("c_2024_sales");
  });

  it("deduplicates collisions", () => {
    const used = new Set<string>();
    const a = normalizeIdentifier("Name", used);
    const b = normalizeIdentifier("name!!", used); // normalizes to the same base as "Name"
    expect(a).toBe("name");
    expect(b).toBe("name_2");
  });

  it("falls back to a default when nothing safe remains", () => {
    const used = new Set<string>();
    expect(normalizeIdentifier("!!!", used, "column_1")).toBe("column_1");
  });
});

describe("buildSqliteFromTabularData", () => {
  let dir: string;
  let filePath: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "qp-import-test-"));
    filePath = path.join(dir, "import.sqlite");
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("creates a table with inferred types and imports all rows", () => {
    const parsed = parseCsv(
      "name,salary,hire_date\nAsha,150000,2020-01-15\nRavi,120000,2019-03-01\n"
    );
    const info = buildSqliteFromTabularData(filePath, "employees.csv", parsed, 1000);

    expect(info.tableName).toBe("employees_csv");
    expect(info.columnTypes).toEqual(["TEXT", "INTEGER", "TEXT"]);
    expect(info.rowCount).toBe(2);
    expect(info.truncated).toBe(false);

    const db = new DatabaseSync(filePath, { readOnly: true });
    // info.tableName is a normalizeIdentifier() output ([a-z0-9_] only), not raw input.
    // eslint-disable-next-line no-restricted-syntax
    const rows = db.prepare(`SELECT * FROM "${info.tableName}" ORDER BY salary DESC`).all();
    expect(rows).toHaveLength(2);
    db.close();
  });

  it("infers REAL for decimal columns", () => {
    const parsed = parseCsv("amount\n10.5\n20.25\n");
    const info = buildSqliteFromTabularData(filePath, "orders", parsed, 1000);
    expect(info.columnTypes).toEqual(["REAL"]);
  });

  it("infers TEXT when a column mixes numeric and non-numeric values", () => {
    const parsed = parseCsv("status\n1\nactive\n");
    const info = buildSqliteFromTabularData(filePath, "orders", parsed, 1000);
    expect(info.columnTypes).toEqual(["TEXT"]);
  });

  it("enforces the row limit and reports truncation", () => {
    const parsed = parseCsv("id\n1\n2\n3\n4\n5\n");
    const info = buildSqliteFromTabularData(filePath, "t", parsed, 3);
    expect(info.rowCount).toBe(3);
    expect(info.truncated).toBe(true);
  });

  it("rejects a file with no data rows", () => {
    const parsed = parseCsv("a,b\n");
    expect(() => buildSqliteFromTabularData(filePath, "t", parsed, 1000)).toThrow(
      TabularImportError
    );
  });

  it("normalizes the table name from the filename", () => {
    const parsed = parseCsv("id\n1\n");
    const info = buildSqliteFromTabularData(filePath, "My Sales Data 2024.csv", parsed, 1000);
    expect(info.tableName).toBe("my_sales_data_2024_csv");
  });

  it("stores null for empty CSV cells rather than the literal empty string", () => {
    const parsed = parseCsv("name,note\nAsha,\nRavi,ok\n");
    const info = buildSqliteFromTabularData(filePath, "t", parsed, 1000);
    const db = new DatabaseSync(filePath, { readOnly: true });
    const rows = db
      // eslint-disable-next-line no-restricted-syntax -- same identifier-only justification as above
      .prepare(`SELECT note FROM "${info.tableName}" WHERE name = 'Asha'`)
      .all() as Array<{
      note: unknown;
    }>;
    expect(rows[0]?.note).toBeNull();
    db.close();
  });
});
