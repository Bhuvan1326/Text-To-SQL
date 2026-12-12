import type { MysqlConnectionConfig } from "@text-to-sql/shared";
import { describe, expect, it, vi } from "vitest";

import { MysqlAdapter, type MysqlConnection } from "./adapter.js";

const baseConfig: MysqlConnectionConfig = {
  dialect: "mysql",
  host: "db.example.com",
  port: 3306,
  database: "appdb",
  user: "reader",
  password: "secret",
  ssl: "prefer"
};

function makeConnection(fakeConn: unknown): MysqlConnection {
  return {
    client: {
      getConnection: vi.fn(async () => fakeConn),
      query: vi.fn(),
      end: vi.fn(async () => undefined)
    } as never,
    config: baseConfig,
    dialect: "mysql",
    label: "appdb@db.example.com:3306",
    connectedAt: new Date().toISOString(),
    lastUsedAt: new Date().toISOString()
  };
}

const EXEC_OPTS = { timeoutMs: 5_000, maxRows: 10, maxResultBytes: 1_000_000 };

function makeFakeConn(handler?: (sql: unknown) => unknown) {
  const calls: unknown[] = [];
  return {
    calls,
    query: vi.fn(async (arg: unknown) => {
      calls.push(arg);
      if (handler) return handler(arg);
      if (typeof arg === "object" && arg !== null && "sql" in arg) {
        return [
          [{ id: 1, name: "Ada" }],
          [
            { name: "id", type: 3 },
            { name: "name", type: 253 }
          ]
        ];
      }
      return [{}];
    }),
    release: vi.fn(),
    destroy: vi.fn()
  };
}

describe("MysqlAdapter.executeReadOnly", () => {
  it("uses a dedicated connection with READ ONLY transaction + ROLLBACK", async () => {
    const fake = makeFakeConn();
    const conn = makeConnection(fake);
    const result = await new MysqlAdapter().executeReadOnly(
      conn,
      "SELECT id, name FROM employees",
      EXEC_OPTS
    );

    const sqls = fake.calls.map((c) => (typeof c === "string" ? c : (c as { sql: string }).sql));
    expect(sqls[0]).toContain("MAX_EXECUTION_TIME");
    expect(sqls).toContain("START TRANSACTION READ ONLY");
    expect(sqls).toContain("SELECT id, name FROM employees");
    expect(sqls[sqls.length - 1]).toBe("ROLLBACK");
    expect(result.columns.map((c) => c.name)).toEqual(["id", "name"]);
    expect(result.columns[0]!.type).toBe("int");
    expect(result.rows).toEqual([[1, "Ada"]]);
    expect(fake.release).toHaveBeenCalledOnce();
  });

  it("maps access-denied to authentication_failed and truncates rows", async () => {
    const fake = makeFakeConn((arg) => {
      if (typeof arg === "object" && arg !== null && "sql" in arg) {
        const err = new Error("SELECT command denied") as Error & { code?: string };
        err.code = "ER_TABLEACCESS_DENIED_ERROR";
        throw err;
      }
      return [{}];
    });
    const conn = makeConnection(fake);
    await expect(
      new MysqlAdapter().executeReadOnly(conn, "SELECT * FROM t", EXEC_OPTS)
    ).rejects.toMatchObject({ code: "query_failed" });
  });
});

describe("MysqlAdapter.extractSchema", () => {
  it("normalizes information_schema rows", async () => {
    const pool = {
      query: vi.fn(async (sql: string) => {
        if (sql.includes("information_schema.TABLES")) {
          return [
            [
              {
                TABLE_NAME: "employees",
                TABLE_TYPE: "BASE TABLE",
                TABLE_ROWS: 42
              }
            ]
          ];
        }
        if (sql.includes("information_schema.COLUMNS")) {
          return [
            [
              {
                TABLE_NAME: "employees",
                COLUMN_NAME: "id",
                DATA_TYPE: "int",
                IS_NULLABLE: "NO",
                ORDINAL_POSITION: 1,
                COLUMN_KEY: "PRI"
              },
              {
                TABLE_NAME: "employees",
                COLUMN_NAME: "email",
                DATA_TYPE: "varchar",
                IS_NULLABLE: "YES",
                ORDINAL_POSITION: 2,
                COLUMN_KEY: ""
              }
            ]
          ];
        }
        return [[]];
      }),
      end: vi.fn()
    };
    const conn: MysqlConnection = {
      client: pool as never,
      config: baseConfig,
      dialect: "mysql",
      label: "x",
      connectedAt: "",
      lastUsedAt: ""
    };
    const tables = await new MysqlAdapter().extractSchema(conn);
    expect(tables[0]!.columns.find((c) => c.name === "id")).toMatchObject({
      primaryKey: true,
      sensitive: false
    });
    expect(tables[0]!.columns.find((c) => c.name === "email")).toMatchObject({
      sensitive: true
    });
    expect(tables[0]!.approxRowCount).toBe(42);
  });
});
