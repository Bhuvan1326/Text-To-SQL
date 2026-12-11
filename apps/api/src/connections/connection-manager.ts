import {
  getRemoteAdapter,
  type RemoteConnection,
  type RemoteDatabaseAdapter
} from "@querypilot/database-adapters";
import type {
  ConnectionStatusView,
  RemoteConnectionConfig,
  RemoteDialectId,
  SchemaObjectInfo
} from "@querypilot/shared";

import { AppError, ErrorCode } from "../lib/errors.js";

interface ManagedConnection {
  connection: RemoteConnection;
  adapter: RemoteDatabaseAdapter;
  config: RemoteConnectionConfig;
}

interface PendingConnect {
  cancelled: boolean;
}

export class ConnectionManager {
  private readonly connections = new Map<string, ManagedConnection>();
  private readonly pending = new Map<string, PendingConnect>();
  private readonly sessionChains = new Map<string, Promise<void>>();

  constructor(
    private readonly maxConnections: number,
    private readonly idleTimeoutMs: number
  ) {}

  /** Live + in-flight connection count, for the /api/metrics gauge. */
  get activeCount(): number {
    return this.connections.size + this.pending.size;
  }

  get capacity(): number {
    return this.maxConnections;
  }

  async test(config: RemoteConnectionConfig): Promise<void> {
    const adapter = getRemoteAdapter(config.dialect);
    try {
      await (adapter as RemoteDatabaseAdapter<RemoteConnectionConfig>).testConnection(config);
    } catch (err) {
      throw mapAdapterError(err);
    }
  }

  async connect(sessionId: string, config: RemoteConnectionConfig): Promise<ConnectionStatusView> {
    const prior = this.sessionChains.get(sessionId) ?? Promise.resolve();
    const run = prior.then(() => this.doConnect(sessionId, config));
    const tracked = run
      .then(
        () => {},
        () => {}
      )
      .finally(() => {
        if (this.sessionChains.get(sessionId) === tracked) this.sessionChains.delete(sessionId);
      });
    this.sessionChains.set(sessionId, tracked);
    return run;
  }

  private async doConnect(
    sessionId: string,
    config: RemoteConnectionConfig
  ): Promise<ConnectionStatusView> {
    await this.disconnect(sessionId);

    if (this.connections.size + this.pending.size >= this.maxConnections) {
      throw new AppError(
        ErrorCode.RATE_LIMITED,
        `Too many concurrent database connections (max ${this.maxConnections}). Disconnect an existing session first.`
      );
    }

    const adapter = getRemoteAdapter(config.dialect) as RemoteDatabaseAdapter<
      RemoteConnectionConfig,
      RemoteConnection
    >;
    const pending: PendingConnect = { cancelled: false };
    this.pending.set(sessionId, pending);

    let connection: RemoteConnection;
    try {
      connection = await adapter.connect(config);
    } catch (err) {
      if (this.pending.get(sessionId) === pending) this.pending.delete(sessionId);
      throw mapAdapterError(err);
    }
    if (this.pending.get(sessionId) === pending) this.pending.delete(sessionId);

    if (pending.cancelled) {
      try {
        await adapter.disconnect(connection);
      } catch {}
      throw new AppError(ErrorCode.NOT_FOUND, "Connection attempt was cancelled.");
    }

    this.connections.set(sessionId, { connection, adapter, config });
    return this.toStatusView(sessionId, connection);
  }

  async disconnect(sessionId: string): Promise<void> {
    const inFlight = this.pending.get(sessionId);
    if (inFlight) {
      inFlight.cancelled = true;
      return;
    }
    const managed = this.connections.get(sessionId);
    if (!managed) return;
    this.connections.delete(sessionId);
    try {
      await managed.adapter.disconnect(managed.connection);
    } catch {}
  }

  get(sessionId: string): { connection: RemoteConnection; adapter: RemoteDatabaseAdapter } | null {
    const managed = this.connections.get(sessionId);
    if (!managed) return null;
    managed.adapter.touch(managed.connection);
    return { connection: managed.connection, adapter: managed.adapter };
  }

  status(sessionId: string): ConnectionStatusView | null {
    const managed = this.connections.get(sessionId);
    if (!managed) return null;
    return this.toStatusView(sessionId, managed.connection);
  }

  async listObjects(
    sessionId: string,
    kind: "databases" | "schemas" | "tables" | "collections",
    parent?: string
  ): Promise<SchemaObjectInfo[]> {
    const managed = this.connections.get(sessionId);
    if (!managed) {
      throw new AppError(ErrorCode.NOT_FOUND, "No active database connection for this session.");
    }
    managed.adapter.touch(managed.connection);
    try {
      return await managed.adapter.listObjects(managed.connection, kind, parent);
    } catch (err) {
      throw mapAdapterError(err);
    }
  }

  async reapIdle(now: number = Date.now()): Promise<number> {
    let reaped = 0;
    for (const [sessionId, managed] of this.connections) {
      const idleMs = now - new Date(managed.connection.lastUsedAt).getTime();
      if (idleMs > this.idleTimeoutMs) {
        await this.disconnect(sessionId);
        reaped++;
      }
    }
    return reaped;
  }

  async closeAll(): Promise<void> {
    for (const pending of this.pending.values()) pending.cancelled = true;
    await Promise.all([...this.connections.keys()].map((id) => this.disconnect(id)));
  }

  private toStatusView(sessionId: string, connection: RemoteConnection): ConnectionStatusView {
    return {
      sessionId,
      dialect: connection.dialect,
      label: connection.label,
      state: "connected",
      connectedAt: connection.connectedAt,
      lastUsedAt: connection.lastUsedAt
    };
  }
}

export function mapAdapterError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  const code = (err as { code?: string }).code;
  const message = err instanceof Error ? err.message : "Database operation failed.";
  switch (code) {
    case "authentication_failed":
      return new AppError(ErrorCode.DB_CONNECTION_FAILED, "Authentication failed.", null);
    case "blocked_destination":
      return new AppError(ErrorCode.VALIDATION_ERROR, message, null);
    case "timeout":
      return new AppError(ErrorCode.QUERY_TIMEOUT, message, null);
    case "invalid_config":
    case "invalid_query":
      return new AppError(ErrorCode.VALIDATION_ERROR, message, null);
    case "not_connected":
      return new AppError(ErrorCode.NOT_FOUND, message, null);
    default:
      return new AppError(ErrorCode.DB_CONNECTION_FAILED, "The database operation failed.", null);
  }
}

export type { RemoteDialectId };
