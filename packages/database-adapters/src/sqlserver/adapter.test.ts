import type { SqlServerConnectionConfig } from "@text-to-sql/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

const txState = {
  beginCalls: 0,
  rollbackCalls: 0,
  queryImpl: async (): Promise<unknown> => ({ recordset: [{ id: 1 }] })
};

vi.mock("mssql", () => {
  class FakeTransaction {
    begin = vi.fn(async () => {
      txState.beginCalls++;
    });
    rollback = vi.fn(async () => {
      txState.rollbackCalls++;
    });
    commit = vi.fn(async () => undefined);
  }
  class FakeRequest {
    timeout = 0;
    query = vi.fn(async () => txState.queryImpl());
  }
  return {
    default: {
      Transaction: FakeTransaction,
      Request: FakeRequest,
      ConnectionPool: class {}
    }
  };
});

import { SqlServerAdapter, type SqlServerConnection } from "./adapter.js";

const baseConfig: SqlServerConnectionConfig = {
  dialect: "mssql",
  server: "sql.example.com",
  port: 1433,
  database: "appdb",
  user: "reader",
  password: "secret",
  schema: "dbo",
  encrypt: true,
  trustServerCertificate: false
};

function makeConnection(): SqlServerConnection {
  return {
    client: {} as never,
    config: baseConfig,
    dialect: "mssql",
    label: "appdb@sql.example.com:1433",
    connectedAt: new Date().toISOString(),
    lastUsedAt: new Date().toISOString()
  };
}

const EXEC_OPTS = { timeoutMs: 5_000, maxRows: 10, maxResultBytes: 1_000_000 };

describe("SqlServerAdapter.executeReadOnly", () => {
  beforeEach(() => {
    txState.beginCalls = 0;
    txState.rollbackCalls = 0;
    txState.queryImpl = async () => ({ recordset: [{ id: 1, name: "Ada" }] });
  });

  it("runs inside a transaction that is always rolled back", async () => {
    const result = await new SqlServerAdapter().executeReadOnly(
      makeConnection(),
      "SELECT id, name FROM dbo.employees",
      EXEC_OPTS
    );
    expect(txState.beginCalls).toBe(1);
    expect(txState.rollbackCalls).toBe(1);
    expect(result.columns.map((c) => c.name)).toEqual(["id", "name"]);
    expect(result.rows).toEqual([[1, "Ada"]]);
  });

  it("rolls back even when the query fails", async () => {
    txState.queryImpl = async () => {
      throw new Error("Invalid object name");
    };
    await expect(
      new SqlServerAdapter().executeReadOnly(makeConnection(), "SELECT bad", EXEC_OPTS)
    ).rejects.toMatchObject({ code: "query_failed" });
    expect(txState.rollbackCalls).toBe(1);
  });
});
