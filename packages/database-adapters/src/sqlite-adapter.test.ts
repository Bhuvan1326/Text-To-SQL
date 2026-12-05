import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import type { DatabaseSync as DatabaseSyncType } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { SqliteAdapter } from "./sqlite-adapter.js";

const nodeRequire = createRequire(import.meta.url);
const { DatabaseSync } = nodeRequire("node:sqlite") as { DatabaseSync: typeof DatabaseSyncType };

let dir: string;
let dbPath: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "qp-sqlite-test-"));
  dbPath = path.join(dir, "sample.sqlite");
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE departments (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE employees (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      department_id INTEGER REFERENCES departments(id),
      salary NUMERIC,
      hire_date DATE,
      city TEXT,
      email TEXT
    );
    CREATE INDEX idx_emp_dept ON employees(department_id);
  `);
  db.exec("INSERT INTO departments (name) VALUES ('Engineering'), ('Sales')");
  db.exec(
    "INSERT INTO employees (name, department_id, salary, hire_date, city, email) VALUES " +
      "('Asha Patil', 1, 185000, '2020-01-15', 'Pune', 'asha@example.com')," +
      "('Ravi Shah', 2, 120000, '2019-03-01', 'Mumbai', 'ravi@example.com')"
  );
  db.close();
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("SqliteAdapter.extractSchema", () => {
  it("extracts tables, columns, types, nullability, and primary keys", async () => {
    const adapter = new SqliteAdapter();
    const tables = await adapter.extractSchema(dbPath);
    const names = tables.map((t) => t.name).sort();
    expect(names).toEqual(["departments", "employees"]);

    const employees = tables.find((t) => t.name === "employees")!;
    const idCol = employees.columns.find((c) => c.name === "id")!;
    expect(idCol.primaryKey).toBe(true);
    expect(idCol.nullable).toBe(false);

    const nameCol = employees.columns.find((c) => c.name === "name")!;
    expect(nameCol.nullable).toBe(false);

    const cityCol = employees.columns.find((c) => c.name === "city")!;
    expect(cityCol.nullable).toBe(true);
  });

  it("flags sensitive columns (e.g. email, salary) via the shared detector", async () => {
    const adapter = new SqliteAdapter();
    const tables = await adapter.extractSchema(dbPath);
    const employees = tables.find((t) => t.name === "employees")!;
    const salaryCol = employees.columns.find((c) => c.name === "salary")!;
    const emailCol = employees.columns.find((c) => c.name === "email")!;
    expect(salaryCol.sensitive).toBe(true);
    expect(emailCol.sensitive).toBe(true);
    const idCol = employees.columns.find((c) => c.name === "id")!;
    expect(idCol.sensitive).toBe(false);
  });

  it("extracts foreign keys", async () => {
    const adapter = new SqliteAdapter();
    const tables = await adapter.extractSchema(dbPath);
    const employees = tables.find((t) => t.name === "employees")!;
    expect(employees.foreignKeys).toEqual([
      { column: "department_id", referencesTable: "departments", referencesColumn: "id" }
    ]);
  });

  it("extracts approximate row counts", async () => {
    const adapter = new SqliteAdapter();
    const tables = await adapter.extractSchema(dbPath);
    const employees = tables.find((t) => t.name === "employees")!;
    expect(employees.approxRowCount).toBe(2);
  });

  it("extracts index names", async () => {
    const adapter = new SqliteAdapter();
    const tables = await adapter.extractSchema(dbPath);
    const employees = tables.find((t) => t.name === "employees")!;
    expect(employees.indexes).toContain("idx_emp_dept");
  });
});

describe("SqliteAdapter.executeReadOnly", () => {
  it("executes a validated SELECT and returns typed rows", async () => {
    const adapter = new SqliteAdapter();
    const result = await adapter.executeReadOnly(
      dbPath,
      "SELECT name, salary FROM employees ORDER BY salary DESC LIMIT 10",
      { timeoutMs: 5000, maxRows: 1000 }
    );
    expect(result.rows.length).toBe(2);
    expect(result.columns.map((c) => c.name)).toEqual(["name", "salary"]);
    expect(result.rows[0]![0]).toBe("Asha Patil");
    expect(result.truncated).toBe(false);
  });

  it("truncates results exceeding maxRows and reports truncated:true", async () => {
    const adapter = new SqliteAdapter();
    const result = await adapter.executeReadOnly(dbPath, "SELECT * FROM employees", {
      timeoutMs: 5000,
      maxRows: 1
    });
    expect(result.rows.length).toBe(1);
    expect(result.truncated).toBe(true);
  });

  it("cannot execute a write statement even if handed one directly (defense in depth — the connection itself is read-only)", async () => {
    const adapter = new SqliteAdapter();
    await expect(
      adapter.executeReadOnly(dbPath, "DELETE FROM employees", { timeoutMs: 5000, maxRows: 1000 })
    ).rejects.toThrow(/readonly/i);
  });
});
