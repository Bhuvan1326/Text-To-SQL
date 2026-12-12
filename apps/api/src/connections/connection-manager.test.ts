import type { RemoteConnectionConfig } from "@text-to-sql/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

const connectDeferreds: Array<() => void> = [];
const disconnectCalls: string[] = [];

vi.mock("@text-to-sql/database-adapters", () => ({
  getRemoteAdapter: () => ({
    connect: () =>
      new Promise((resolve) => {
        connectDeferreds.push(() =>
          resolve({
            dialect: "postgresql",
            label: "test",
            connectedAt: new Date().toISOString(),
            lastUsedAt: new Date().toISOString()
          })
        );
      }),
    disconnect: async (conn: { label?: string }) => {
      disconnectCalls.push(conn.label ?? "conn");
    },
    touch: () => {},
    listObjects: async () => [],
    testConnection: async () => {},
    executeReadOnly: async () => ({ columns: [], rows: [] }),
    normalizeResult: (r: unknown) => r
  })
}));

import { ConnectionManager } from "./connection-manager.js";

const config = {
  dialect: "postgresql",
  host: "db.internal",
  port: 5432,
  database: "app",
  user: "u",
  password: "p"
} as RemoteConnectionConfig;

const flush = () => new Promise((r) => setImmediate(r));

describe("ConnectionManager concurrency", () => {
  beforeEach(() => {
    connectDeferreds.length = 0;
    disconnectCalls.length = 0;
  });

  it("counts in-flight connects against the connection cap", async () => {
    const manager = new ConnectionManager(1, 60_000);
    const first = manager.connect("s1", config);
    const second = manager.connect("s2", config);
    const capped = expect(second).rejects.toMatchObject({ code: "RATE_LIMITED" });
    await flush();
    await capped;
    connectDeferreds.forEach((release) => release());
    await first;
  });

  it("disconnect during an in-flight connect cancels and tears it down", async () => {
    const manager = new ConnectionManager(5, 60_000);
    const pending = manager.connect("s1", config);
    const cancelled = expect(pending).rejects.toMatchObject({ code: "NOT_FOUND" });
    await flush();
    await manager.disconnect("s1");
    connectDeferreds.forEach((release) => release());
    await cancelled;
    expect(disconnectCalls).toHaveLength(1);
    expect(manager.status("s1")).toBeNull();
  });

  it("serializes same-session connects; the last one wins without leaking", async () => {
    const manager = new ConnectionManager(5, 60_000);
    const first = manager.connect("s1", config);
    const second = manager.connect("s1", config);
    await flush();
    expect(connectDeferreds).toHaveLength(1);
    connectDeferreds[0]!();
    await expect(first).resolves.toMatchObject({ sessionId: "s1", state: "connected" });
    await vi.waitFor(() => expect(connectDeferreds).toHaveLength(2));
    connectDeferreds[1]!();
    await expect(second).resolves.toMatchObject({ sessionId: "s1", state: "connected" });
    expect(disconnectCalls).toHaveLength(1);
    expect(manager.status("s1")).not.toBeNull();
  });
});
