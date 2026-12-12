import type { MongoConnectionConfig, MongoQuerySpec } from "@text-to-sql/shared";
import { describe, expect, it, vi } from "vitest";

import { AdapterError } from "../shared/errors.js";

import { MongoAdapter, type MongoConnection } from "./adapter.js";

const baseConfig: MongoConnectionConfig = {
  dialect: "mongodb",
  uri: "mongodb://user:pass@mongo.example.com:27017/appdb",
  tls: true
};

function makeConnection(overrides: Partial<MongoConnection> = {}): MongoConnection {
  return {
    client: {} as never,
    config: baseConfig,
    databaseName: "appdb",
    dialect: "mongodb",
    label: "mongodb://mongo.example.com:27017/appdb",
    connectedAt: new Date().toISOString(),
    lastUsedAt: new Date().toISOString(),
    ...overrides
  };
}

const EXEC_OPTS = { timeoutMs: 5_000, maxRows: 10, maxResultBytes: 1_000_000 };

function fakeDb(docs: Record<string, unknown>[], capture: Record<string, unknown>) {
  const collection = {
    find: vi.fn(() => ({
      limit: vi.fn(() => ({ toArray: vi.fn(async () => docs) }))
    })),
    aggregate: vi.fn(() => ({
      toArray: vi.fn(async () => docs)
    })),
    estimatedDocumentCount: vi.fn(async () => docs.length),
    listCollections: undefined as never
  };
  const db = {
    collection: vi.fn(() => collection),
    listCollections: vi.fn(() => ({ toArray: vi.fn(async () => []) })),
    command: vi.fn(async () => ({}))
  };
  void capture;
  return { db, collection };
}

describe("MongoAdapter.executeReadOnly", () => {
  it("executes a find spec with maxTimeMS and returns normalized docs", async () => {
    const docs = [
      { _id: "a", name: "Ada", salary: 100 },
      { _id: "b", name: "Bob", salary: 200 }
    ];
    const { db, collection } = fakeDb(docs, {});
    const client = { db: vi.fn(() => db), close: vi.fn() };
    const conn = makeConnection({ client: client as never });

    const spec: MongoQuerySpec = {
      operation: "find",
      collection: "employees",
      filter: { salary: { $gt: 50 } },
      sort: { salary: -1 },
      limit: 5
    };

    const adapter = new MongoAdapter();
    const result = await adapter.executeReadOnly(conn, JSON.stringify(spec), EXEC_OPTS);

    expect(collection.find).toHaveBeenCalledWith(
      { salary: { $gt: 50 } },
      expect.objectContaining({ maxTimeMS: 5_000 })
    );
    expect(result.columns.map((c) => c.name)).toEqual(["_id", "name", "salary"]);
    expect(result.rows).toHaveLength(2);
    expect(result.truncated).toBe(false);
  });

  it("executes an aggregate spec", async () => {
    const docs = [{ _id: "Eng", value: 300 }];
    const { db, collection } = fakeDb(docs, {});
    const client = { db: vi.fn(() => db), close: vi.fn() };
    const conn = makeConnection({ client: client as never });

    const spec: MongoQuerySpec = {
      operation: "aggregate",
      collection: "employees",
      pipeline: [
        { $match: { dept: "Eng" } },
        { $group: { _id: "$dept", value: { $sum: "$salary" } } }
      ]
    };

    const result = await new MongoAdapter().executeReadOnly(conn, JSON.stringify(spec), EXEC_OPTS);
    expect(collection.aggregate).toHaveBeenCalledWith(
      spec.pipeline,
      expect.objectContaining({ maxTimeMS: 5_000, allowDiskUse: false })
    );
    expect(result.rows).toEqual([["Eng", 300]]);
  });

  it("rejects unsafe specs before touching the driver", async () => {
    const client = { db: vi.fn(), close: vi.fn() };
    const conn = makeConnection({ client: client as never });
    const evil = JSON.stringify({
      operation: "aggregate",
      collection: "employees",
      pipeline: [{ $out: "other" }]
    });
    await expect(new MongoAdapter().executeReadOnly(conn, evil, EXEC_OPTS)).rejects.toMatchObject({
      code: "invalid_query"
    });
    expect(client.db).not.toHaveBeenCalled();
  });

  it("rejects non-JSON query text", async () => {
    const conn = makeConnection();
    await expect(
      new MongoAdapter().executeReadOnly(conn, "not json{", EXEC_OPTS)
    ).rejects.toBeInstanceOf(AdapterError);
  });
});
