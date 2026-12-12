import type { OracleConnectionConfig } from "@text-to-sql/shared";
import { describe, expect, it, vi } from "vitest";

import { OracleAdapter, type OracleConnection } from "./adapter.js";

const baseConfig: OracleConnectionConfig = {
  dialect: "oracle",
  host: "db.example.com",
  port: 1521,
  serviceName: "ORCLPDB1",
  user: "reader",
  password: "secret"
};

function makeConnection(fakeConn: unknown): OracleConnection {
  return {
    client: { getConnection: vi.fn(async () => fakeConn), close: vi.fn() } as never,
    config: baseConfig,
    dialect: "oracle",
    label: "reader@db.example.com:1521/ORCLPDB1",
    connectedAt: new Date().toISOString(),
    lastUsedAt: new Date().toISOString()
  };
}

const EXEC_OPTS = { timeoutMs: 5_000, maxRows: 10, maxResultBytes: 1_000_000 };

describe("OracleAdapter.executeReadOnly", () => {
  it("uses SET TRANSACTION READ ONLY + rollback and normalizes rows", async () => {
    const calls: string[] = [];
    const fakeConn = {
      execute: vi.fn(async (sql: string) => {
        calls.push(sql);
        if (sql.startsWith("SELECT")) {
          return {
            rows: [{ ID: 1, NAME: "Ada" }],
            metaData: [
              { name: "ID", dbTypeName: "NUMBER" },
              { name: "NAME", dbTypeName: "VARCHAR2" }
            ]
          };
        }
        return {};
      }),
      rollback: vi.fn(async () => undefined),
      close: vi.fn(async () => undefined)
    };
    const conn = makeConnection(fakeConn);
    const result = await new OracleAdapter().executeReadOnly(
      conn,
      "SELECT id, name FROM employees",
      EXEC_OPTS
    );

    expect(calls[0]).toBe("SET TRANSACTION READ ONLY");
    expect(calls).toContain("SELECT id, name FROM employees");
    expect(fakeConn.rollback).toHaveBeenCalledOnce();
    expect(fakeConn.close).toHaveBeenCalledOnce();
    expect(result.columns.map((c) => c.name)).toEqual(["ID", "NAME"]);
    expect(result.rows).toEqual([[1, "Ada"]]);
  });

  it("fetches maxRows+1 so truncation is detectable", async () => {
    let seenMaxRows: number | undefined;
    const fakeConn = {
      execute: vi.fn(async (sql: string, _binds: unknown, opts?: { maxRows?: number }) => {
        if (sql.startsWith("SELECT")) {
          seenMaxRows = opts?.maxRows;
          return { rows: [{ ID: 1 }], metaData: [{ name: "ID" }] };
        }
        return {};
      }),
      rollback: vi.fn(async () => undefined),
      close: vi.fn(async () => undefined)
    };
    await new OracleAdapter().executeReadOnly(makeConnection(fakeConn), "SELECT 1 FROM DUAL", {
      ...EXEC_OPTS,
      maxRows: 10
    });
    expect(seenMaxRows).toBe(11);
  });

  it("rejects disallowed characters in a custom connectString", async () => {
    const adapter = new OracleAdapter();
    await expect(
      adapter.testConnection({
        ...baseConfig,
        connectString: "host:1521/svc; DROP TABLE x"
      })
    ).rejects.toMatchObject({ code: "invalid_config" });
  });
});
