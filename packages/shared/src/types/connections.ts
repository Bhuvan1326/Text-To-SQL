import type { DialectId } from "./index.js";

export type RemoteDialectId = Exclude<DialectId, "sqlite">;

export type SslMode = "disable" | "prefer" | "no-verify" | "require";

export interface PostgresConnectionConfig {
  dialect: "postgresql";
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  schema?: string;
  ssl: SslMode;
}

export interface MysqlConnectionConfig {
  dialect: "mysql";
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  ssl: SslMode;
}

export interface OracleConnectionConfig {
  dialect: "oracle";
  host: string;
  port: number;
  serviceName?: string;
  sid?: string;
  connectString?: string;
  user: string;
  password: string;
}

export interface SqlServerConnectionConfig {
  dialect: "mssql";
  server: string;
  port: number;
  database: string;
  user: string;
  password: string;
  schema?: string;
  encrypt: boolean;
  trustServerCertificate: boolean;
}

export interface MongoConnectionConfig {
  dialect: "mongodb";
  uri: string;
  database?: string;
  tls: boolean;
}

export type RemoteConnectionConfig =
  | PostgresConnectionConfig
  | MysqlConnectionConfig
  | OracleConnectionConfig
  | SqlServerConnectionConfig
  | MongoConnectionConfig;

export interface ConnectionStatusView {
  sessionId: string;
  dialect: RemoteDialectId;
  label: string;
  state: "connected" | "degraded";
  connectedAt: string;
  lastUsedAt: string;
}

export interface SchemaObjectInfo {
  kind: "database" | "schema" | "table" | "collection";
  name: string;
  parent: string | null;
}
