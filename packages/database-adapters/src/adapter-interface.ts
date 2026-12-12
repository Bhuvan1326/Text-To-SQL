import type {
  DialectId,
  RemoteConnectionConfig,
  RemoteDialectId,
  SchemaObjectInfo,
  SchemaTable
} from "@text-to-sql/shared";

export interface ExecuteReadOnlyOptions {
  timeoutMs: number;
  maxRows: number;
  maxResultBytes?: number;
}

export interface ExecuteReadOnlyResult {
  columns: Array<{ name: string; type: string }>;
  rows: unknown[][];
  truncated: boolean;
  executionTimeMs: number;
}

export interface DatabaseAdapter {
  readonly dialect: DialectId;

  extractSchema(source: unknown): Promise<SchemaTable[]>;

  executeReadOnly(
    source: unknown,
    query: string,
    options: ExecuteReadOnlyOptions
  ): Promise<ExecuteReadOnlyResult>;
}

export interface RemoteConnection {
  readonly client: unknown;
  readonly dialect: RemoteDialectId;
  readonly label: string;
  readonly connectedAt: string;
  lastUsedAt: string;
  scope?: { schema?: string; database?: string };
}

export interface RemoteDatabaseAdapter<
  C extends RemoteConnectionConfig = RemoteConnectionConfig,
  H extends RemoteConnection = RemoteConnection
> extends DatabaseAdapter {
  testConnection(config: C): Promise<void>;

  connect(config: C): Promise<H>;

  disconnect(connection: H): Promise<void>;

  touch(connection: H): void;

  listObjects(
    connection: H,
    kind: "databases" | "schemas" | "tables" | "collections",
    parent?: string
  ): Promise<SchemaObjectInfo[]>;
}

export class AdapterNotImplementedError extends Error {
  constructor(dialect: DialectId, capability: string) {
    super(
      `${capability} is not yet implemented for dialect '${dialect}' (generation-only in this build).`
    );
    this.name = "AdapterNotImplementedError";
  }
}
