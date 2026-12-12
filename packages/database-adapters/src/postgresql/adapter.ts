import { detectSensitiveColumns } from "@text-to-sql/security";
import type {
  PostgresConnectionConfig,
  RemoteDialectId,
  SchemaObjectInfo,
  SchemaTable,
  SslMode
} from "@text-to-sql/shared";
import type { SchemaColumn, ForeignKey } from "@text-to-sql/shared";
import { Pool, type PoolClient, type QueryResultRow } from "pg";

import type {
  ExecuteReadOnlyOptions,
  ExecuteReadOnlyResult,
  RemoteConnection,
  RemoteDatabaseAdapter
} from "../adapter-interface.js";
import { assertSingleStatement } from "../shared/sql-guard.js";
import { AdapterError, driverErrorCode } from "../shared/errors.js";
import { assertHostAllowed } from "../shared/host-guard.js";
import { guardPoolErrors } from "../shared/pool-guard.js";
import { enforceResultByteCap, rowsToColumnsAndCells } from "../shared/result-normalizer.js";

const POOL_MAX = 4;
const CONNECT_TIMEOUT_MS = 8_000;

export interface PostgresConnection extends RemoteConnection {
  client: Pool;
  config: PostgresConnectionConfig;
}

type ColumnRow = {
  table_name: string;
  column_name: string;
  data_type: string;
  is_nullable: string;
  ordinal_position: number;
};
type PrimaryKeyRow = {
  table_name: string;
  column_name: string;
};
type ForeignKeyRow = {
  table_name: string;
  column_name: string;
  foreign_table_name: string;
  foreign_column_name: string;
};
type TableRow = {
  table_name: string;
  table_type: string;
};
type IndexRow = {
  tablename: string;
  indexname: string;
};
type EstimateRow = {
  relname: string;
  n_live_tup: string | number | null;
};

export class PostgresAdapter implements RemoteDatabaseAdapter<
  PostgresConnectionConfig,
  PostgresConnection
> {
  readonly dialect: RemoteDialectId = "postgresql";

  async testConnection(config: PostgresConnectionConfig): Promise<void> {
    assertHostAllowed(config.host);
    const pool = await this.createReadyPool(config, 1);
    try {
      const client = await pool.connect();
      client.release();
    } finally {
      await pool.end().catch(() => undefined);
    }
  }

  async connect(config: PostgresConnectionConfig): Promise<PostgresConnection> {
    assertHostAllowed(config.host);
    const pool = await this.createReadyPool(config, POOL_MAX);
    return {
      client: pool,
      config,
      dialect: "postgresql",
      label: connectionLabel(config),
      connectedAt: new Date().toISOString(),
      lastUsedAt: new Date().toISOString()
    };
  }

  async disconnect(connection: PostgresConnection): Promise<void> {
    await connection.client.end().catch(() => undefined);
  }

  touch(connection: PostgresConnection): void {
    connection.lastUsedAt = new Date().toISOString();
  }

  async listObjects(
    connection: PostgresConnection,
    kind: "databases" | "schemas" | "tables" | "collections",
    parent?: string
  ): Promise<SchemaObjectInfo[]> {
    if (kind === "schemas" || kind === "databases") {
      const res = await connection.client.query<{ schema_name: string }>(
        `SELECT schema_name FROM information_schema.schemata
         WHERE schema_name NOT IN ('pg_catalog', 'information_schema')
           AND schema_name NOT LIKE 'pg_toast%'
           AND schema_name NOT LIKE 'pg_temp%'
         ORDER BY schema_name`
      );
      return res.rows.map((r) => ({
        kind: "schema" as const,
        name: r.schema_name,
        parent: null
      }));
    }
    if (kind === "tables") {
      const schema = parent ?? connection.scope?.schema ?? connection.config.schema ?? "public";
      const res = await connection.client.query<TableRow>(
        `SELECT table_name, table_type FROM information_schema.tables
         WHERE table_schema = $1 AND table_type IN ('BASE TABLE', 'VIEW')
         ORDER BY table_name`,
        [schema]
      );
      return res.rows.map((r) => ({
        kind: "table" as const,
        name: r.table_name,
        parent: schema
      }));
    }
    throw new AdapterError("invalid_config", `Unsupported object kind for postgresql: ${kind}`);
  }

  async extractSchema(connection: PostgresConnection): Promise<SchemaTable[]> {
    const schema = connection.scope?.schema ?? connection.config.schema ?? "public";
    const pool = connection.client;

    const [tablesRes, columnsRes, pkRes, fkRes, indexRes, estRes] = await Promise.all([
      pool.query<TableRow>(
        `SELECT table_name, table_type FROM information_schema.tables
         WHERE table_schema = $1 AND table_type IN ('BASE TABLE', 'VIEW')`,
        [schema]
      ),
      pool.query<ColumnRow>(
        `SELECT table_name, column_name, data_type, is_nullable, ordinal_position
         FROM information_schema.columns
         WHERE table_schema = $1
         ORDER BY table_name, ordinal_position`,
        [schema]
      ),
      pool.query<PrimaryKeyRow>(
        `SELECT kcu.table_name, kcu.column_name
         FROM information_schema.table_constraints tc
         JOIN information_schema.key_column_usage kcu
           ON tc.constraint_name = kcu.constraint_name
          AND tc.table_schema = kcu.table_schema
         WHERE tc.constraint_type = 'PRIMARY KEY' AND tc.table_schema = $1`,
        [schema]
      ),
      pool.query<ForeignKeyRow>(
        `SELECT kcu.table_name, kcu.column_name,
                ccu.table_name AS foreign_table_name,
                ccu.column_name AS foreign_column_name
         FROM information_schema.table_constraints tc
         JOIN information_schema.key_column_usage kcu
           ON tc.constraint_name = kcu.constraint_name
          AND tc.table_schema = kcu.table_schema
         JOIN information_schema.constraint_column_usage ccu
           ON tc.constraint_name = ccu.constraint_name
          AND tc.table_schema = ccu.table_schema
         WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = $1`,
        [schema]
      ),
      pool.query<IndexRow>(`SELECT tablename, indexname FROM pg_indexes WHERE schemaname = $1`, [
        schema
      ]),
      pool
        .query<EstimateRow>(
          `SELECT c.relname, s.n_live_tup
         FROM pg_stat_user_tables s
         JOIN pg_class c ON c.relname = s.relname
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = $1`,
          [schema]
        )
        .catch(() => ({ rows: [] as EstimateRow[] }))
    ]);

    const pkByTable = groupBy(pkRes.rows, (r) => r.table_name);
    const fkByTable = groupBy(fkRes.rows, (r) => r.table_name);
    const idxByTable = groupBy(indexRes.rows, (r) => r.tablename);
    const estByTable = new Map(estRes.rows.map((r) => [r.relname, toNumber(r.n_live_tup)]));
    const colsByTable = groupBy(columnsRes.rows, (r) => r.table_name);

    return tablesRes.rows.map((t) => {
      const cols = colsByTable.get(t.table_name) ?? [];
      const sensitiveNames = new Set(detectSensitiveColumns(cols.map((c) => c.column_name)));
      const pkCols = new Set((pkByTable.get(t.table_name) ?? []).map((r) => r.column_name));

      const columns: SchemaColumn[] = cols.map((c) => ({
        name: c.column_name,
        type: c.data_type,
        nullable: c.is_nullable === "YES",
        primaryKey: pkCols.has(c.column_name),
        sensitive: sensitiveNames.has(c.column_name)
      }));

      const foreignKeys: ForeignKey[] = (fkByTable.get(t.table_name) ?? []).map((fk) => ({
        column: fk.column_name,
        referencesTable: fk.foreign_table_name,
        referencesColumn: fk.foreign_column_name
      }));

      const isView = t.table_type === "VIEW";
      return {
        name: t.table_name,
        columns,
        foreignKeys,
        indexes: (idxByTable.get(t.table_name) ?? []).map((i) => i.indexname),
        approxRowCount: isView ? null : (estByTable.get(t.table_name) ?? null),
        isView
      };
    });
  }

  async executeReadOnly(
    connection: PostgresConnection,
    query: string,
    options: ExecuteReadOnlyOptions
  ): Promise<ExecuteReadOnlyResult> {
    assertSingleStatement(query);
    const start = performance.now();
    const client: PoolClient = await connection.client.connect();
    try {
      await client.query("BEGIN TRANSACTION READ ONLY");
      await client.query(`SET LOCAL statement_timeout = ${Math.floor(options.timeoutMs)}`);
      try {
        const res = await client.query<QueryResultRow & Record<string, unknown>>(query);
        const declared = res.fields.map((f) => ({
          name: f.name,
          type: pgTypeName(f.dataTypeID)
        }));
        const { columns, rows } = rowsToColumnsAndCells(
          res.rows as unknown as Array<Record<string, unknown>>,
          declared
        );
        const limited = rows.slice(0, options.maxRows);
        const capped = enforceResultByteCap(
          {
            columns,
            rows: limited,
            truncated: rows.length > options.maxRows
          },
          options.maxResultBytes
        );
        return {
          ...capped,
          executionTimeMs: Math.round(performance.now() - start)
        };
      } finally {
        await client.query("ROLLBACK").catch(() => undefined);
      }
    } catch (err) {
      throw mapQueryError(err, options.timeoutMs);
    } finally {
      client.release();
    }
  }

  private async createReadyPool(config: PostgresConnectionConfig, max: number): Promise<Pool> {
    const ssl = pgSslOption(config.ssl);
    const base: ConstructorParameters<typeof Pool>[0] = {
      host: config.host,
      port: config.port,
      database: config.database,
      user: config.user,
      password: config.password,
      max,
      connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
      idleTimeoutMillis: 30_000,
      allowExitOnIdle: true,
      ssl
    };

    let pool = new Pool(base);
    guardPoolErrors(pool, "postgresql");
    try {
      await pool.query("SELECT 1");
      return pool;
    } catch (err) {
      await pool.end().catch(() => undefined);
      if (config.ssl === "prefer" && isSslUnsupportedError(err)) {
        pool = new Pool({ ...base, ssl: false });
        guardPoolErrors(pool, "postgresql");
        try {
          await pool.query("SELECT 1");
          return pool;
        } catch (err2) {
          await pool.end().catch(() => undefined);
          throw mapConnectError(err2);
        }
      }
      throw mapConnectError(err);
    }
  }
}

function pgSslOption(mode: SslMode): false | { rejectUnauthorized: boolean } {
  switch (mode) {
    case "disable":
      return false;
    case "require":
      return { rejectUnauthorized: true };
    case "no-verify":
      return { rejectUnauthorized: false };
    case "prefer":
    default:
      return { rejectUnauthorized: true };
  }
}

function isSslUnsupportedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /does not support SSL|server does not support ssl|no pg_hba\.conf entry.*no encryption/i.test(
    msg
  );
}

function connectionLabel(config: PostgresConnectionConfig): string {
  const schema = config.schema ? `/${config.schema}` : "";
  return `${config.database}${schema}@${config.host}:${config.port}`;
}

function mapConnectError(err: unknown): AdapterError {
  const code = driverErrorCode(err);
  const msg = err instanceof Error ? err.message : String(err);
  if (code === "28P01" || /password authentication failed|no pg_hba/i.test(msg)) {
    return new AdapterError(
      "authentication_failed",
      "Authentication failed for the PostgreSQL server.",
      code
    );
  }
  if (/timeout|timed out|ECONNREFUSED|ENOTFOUND|EHOSTUNREACH/i.test(msg) || code === "ETIMEDOUT") {
    return new AdapterError("connection_failed", "Could not reach the PostgreSQL server.", code);
  }
  return new AdapterError("connection_failed", "The PostgreSQL connection failed.", code);
}

function mapQueryError(err: unknown, timeoutMs: number): AdapterError {
  const code = driverErrorCode(err);
  const msg = err instanceof Error ? err.message : String(err);
  if (/canceling statement due to statement timeout|statement timeout/i.test(msg)) {
    return new AdapterError(
      "timeout",
      `The query exceeded the ${timeoutMs}ms execution limit.`,
      code
    );
  }
  return new AdapterError("query_failed", "The query could not be executed.", code);
}

const PG_TYPE_NAMES: Record<number, string> = {
  16: "boolean",
  20: "bigint",
  21: "smallint",
  23: "integer",
  25: "text",
  700: "real",
  701: "double precision",
  1042: "char",
  1043: "character varying",
  1082: "date",
  1114: "timestamp without time zone",
  1184: "timestamp with time zone",
  1083: "time without time zone",
  1266: "time with time zone",
  114: "json",
  3802: "jsonb",
  1700: "numeric",
  2950: "uuid",
  17: "bytea"
};

function pgTypeName(dataTypeId: number): string {
  return PG_TYPE_NAMES[dataTypeId] ?? "text";
}

function groupBy<T>(rows: T[], key: (r: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const k = key(row);
    const list = map.get(k);
    if (list) list.push(row);
    else map.set(k, [row]);
  }
  return map;
}

function toNumber(v: string | number | null): number | null {
  if (v === null) return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}
