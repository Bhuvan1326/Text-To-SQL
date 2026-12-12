import type { PostgresConnectionConfig } from "@text-to-sql/shared";
import { describe, expect, it, vi } from "vitest";

import { AdapterError } from "../shared/errors.js";

import { PostgresAdapter, type PostgresConnection } from "./adapter.js";

const baseConfig: PostgresConnectionConfig = {
  dialect: "postgresql",
  host: "db.example.com",
  port: 5432,
  database: "appdb",
  user: "reader",
  password: "secret",
  schema: "public",
  ssl: "prefer"
};

function makeConnection(overrides: Partial<PostgresConnection> = {}): PostgresConnection {
  return {
    client: { connect: vi.fn(), query: vi.fn(), end: vi.fn() } as never,
    config: baseConfig,
    dialect: "postgresql",
    label: "appdb@db.example.com:5432",
    connectedAt: new Date().toISOString(),
    lastUsedAt: new Date().toISOString(),
    ...overrides
  };
}

const EXEC_OPTS = { timeoutMs: 5_000, maxRows: 10, maxResultBytes: 1_000_000 };

describe("PostgresAdapter.executeReadOnly", () => {
  it("wraps execution in BEGIN READ ONLY + SET LOCAL + ROLLBACK", async () => {
    const queries: string[] = [];
    const fakeClient = {
      query: vi.fn(async (sql: string) => {
        queries.push(sql);
        if (sql === "SELECT id, name FROM employees") {
          return {
            rows: [{ id: 1, name: "Ada" }],
            fields: [
              { name: "id", dataTypeID: 23 },
              { name: "name", dataTypeID: 25 }
            ]
          };
        }
        return { rows: [], fields: [] };
      }),
      release: vi.fn()
    };
    const pool = { connect: vi.fn(async () => fakeClient) };
    const conn = makeConnection({ client: pool as never });

    const adapter = new PostgresAdapter();
    const result = await adapter.executeReadOnly(conn, "SELECT id, name FROM employees", EXEC_OPTS);

    expect(queries[0]).toBe("BEGIN TRANSACTION READ ONLY");
    expect(queries[1]).toMatch(/^SET LOCAL statement_timeout = 5000$/);
    expect(queries).toContain("SELECT id, name FROM employees");
    expect(queries[queries.length - 1]).toBe("ROLLBACK");
    expect(result.columns.map((c) => c.name)).toEqual(["id", "name"]);
    expect(result.columns[0]!.type).toBe("integer");
    expect(result.rows).toEqual([[1, "Ada"]]);
    expect(result.truncated).toBe(false);
    expect(fakeClient.release).toHaveBeenCalledOnce();
  });

  it("enforces maxRows and marks truncation", async () => {
    const fakeClient = {
      query: vi.fn(async (sql: string) =>
        sql.startsWith("SELECT")
          ? {
              rows: Array.from({ length: 15 }, (_, i) => ({ id: i })),
              fields: [{ name: "id", dataTypeID: 23 }]
            }
          : { rows: [], fields: [] }
      ),
      release: vi.fn()
    };
    const conn = makeConnection({ client: { connect: async () => fakeClient } as never });
    const result = await new PostgresAdapter().executeReadOnly(conn, "SELECT id FROM t", {
      ...EXEC_OPTS,
      maxRows: 10
    });
    expect(result.rows).toHaveLength(10);
    expect(result.truncated).toBe(true);
  });

  it("maps statement-timeout errors to AdapterError('timeout')", async () => {
    const fakeClient = {
      query: vi.fn(async (sql: string) => {
        if (sql.startsWith("SELECT")) {
          const err = new Error("canceling statement due to statement timeout") as Error & {
            code?: string;
          };
          err.code = "57014";
          throw err;
        }
        return { rows: [], fields: [] };
      }),
      release: vi.fn()
    };
    const conn = makeConnection({ client: { connect: async () => fakeClient } as never });
    await expect(
      new PostgresAdapter().executeReadOnly(conn, "SELECT pg_sleep(999)", EXEC_OPTS)
    ).rejects.toMatchObject({ code: "timeout" });
    expect(fakeClient.release).toHaveBeenCalledOnce();
  });

  it("still rolls back when the query fails", async () => {
    const queries: string[] = [];
    const fakeClient = {
      query: vi.fn(async (sql: string) => {
        queries.push(sql);
        if (sql.startsWith("SELECT")) throw new Error("syntax error");
        return { rows: [], fields: [] };
      }),
      release: vi.fn()
    };
    const conn = makeConnection({ client: { connect: async () => fakeClient } as never });
    await expect(
      new PostgresAdapter().executeReadOnly(conn, "SELECT bad syntax", EXEC_OPTS)
    ).rejects.toBeInstanceOf(AdapterError);
    expect(queries).toContain("ROLLBACK");
  });
});

describe("PostgresAdapter.extractSchema", () => {
  it("normalizes tables, columns, PKs, FKs, indexes", async () => {
    const pool = {
      query: vi.fn(async (sql: string) => {
        if (sql.includes("information_schema.tables")) {
          return { rows: [{ table_name: "employees", table_type: "BASE TABLE" }] };
        }
        if (sql.includes("information_schema.columns")) {
          return {
            rows: [
              {
                table_name: "employees",
                column_name: "id",
                data_type: "integer",
                is_nullable: "NO",
                ordinal_position: 1
              },
              {
                table_name: "employees",
                column_name: "email",
                data_type: "text",
                is_nullable: "YES",
                ordinal_position: 2
              },
              {
                table_name: "employees",
                column_name: "dept_id",
                data_type: "integer",
                is_nullable: "YES",
                ordinal_position: 3
              }
            ]
          };
        }
        if (sql.includes("constraint_type = 'PRIMARY KEY'")) {
          return { rows: [{ table_name: "employees", column_name: "id" }] };
        }
        if (sql.includes("constraint_type = 'FOREIGN KEY'")) {
          return {
            rows: [
              {
                table_name: "employees",
                column_name: "dept_id",
                foreign_table_name: "departments",
                foreign_column_name: "id"
              }
            ]
          };
        }
        if (sql.includes("pg_indexes")) {
          return { rows: [{ tablename: "employees", indexname: "employees_pkey" }] };
        }
        return { rows: [] };
      })
    };
    const conn = makeConnection({ client: pool as never });
    const tables = await new PostgresAdapter().extractSchema(conn);

    expect(tables).toHaveLength(1);
    const t = tables[0]!;
    expect(t.name).toBe("employees");
    expect(t.columns.find((c) => c.name === "id")).toMatchObject({
      primaryKey: true,
      nullable: false
    });
    expect(t.columns.find((c) => c.name === "email")).toMatchObject({ sensitive: true });
    expect(t.foreignKeys).toEqual([
      { column: "dept_id", referencesTable: "departments", referencesColumn: "id" }
    ]);
    expect(t.indexes).toContain("employees_pkey");
  });
});

describe("PostgresAdapter — SSRF guard", () => {
  it("rejects cloud-metadata hosts before dialing", async () => {
    const adapter = new PostgresAdapter();
    await expect(
      adapter.testConnection({ ...baseConfig, host: "169.254.169.254" })
    ).rejects.toMatchObject({ code: "blocked_destination" });
    await expect(
      adapter.testConnection({ ...baseConfig, host: "metadata.google.internal" })
    ).rejects.toMatchObject({ code: "blocked_destination" });
  });
});
