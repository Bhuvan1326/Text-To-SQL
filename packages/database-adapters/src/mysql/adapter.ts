import { detectSensitiveColumns } from "@text-to-sql/security";
import type {
  ForeignKey,
  MysqlConnectionConfig,
  RemoteDialectId,
  SchemaColumn,
  SchemaObjectInfo,
  SchemaTable,
  SslMode
} from "@text-to-sql/shared";
import type { Pool, PoolConnection, RowDataPacket } from "mysql2/promise";
import mysql from "mysql2/promise";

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

const POOL_CONNECTION_LIMIT = 4;
const CONNECT_TIMEOUT_MS = 8_000;

export interface MysqlConnection extends RemoteConnection {
  client: Pool;
  config: MysqlConnectionConfig;
}

type ColumnRow = RowDataPacket & {
  TABLE_NAME: string;
  COLUMN_NAME: string;
  DATA_TYPE: string;
  IS_NULLABLE: string;
  ORDINAL_POSITION: number;
  COLUMN_KEY: string;
};
type TableRow = RowDataPacket & {
  TABLE_NAME: string;
  TABLE_TYPE: string;
  TABLE_ROWS: number | string | null;
};
type ForeignKeyRow = RowDataPacket & {
  TABLE_NAME: string;
  COLUMN_NAME: string;
  REFERENCED_TABLE_NAME: string;
  REFERENCED_COLUMN_NAME: string;
};
type IndexRow = RowDataPacket & {
  TABLE_NAME: string;
  INDEX_NAME: string;
};
type SchemaRow = RowDataPacket & { SCHEMA_NAME: string };

export class MysqlAdapter implements RemoteDatabaseAdapter<MysqlConnectionConfig, MysqlConnection> {
  readonly dialect: RemoteDialectId = "mysql";

  async testConnection(config: MysqlConnectionConfig): Promise<void> {
    assertHostAllowed(config.host);
    const pool = await this.createReadyPool(config, 1);
    try {
      const conn = await pool.getConnection();
      conn.release();
    } finally {
      await pool.end().catch(() => undefined);
    }
  }

  async connect(config: MysqlConnectionConfig): Promise<MysqlConnection> {
    assertHostAllowed(config.host);
    const pool = await this.createReadyPool(config, POOL_CONNECTION_LIMIT);
    return {
      client: pool,
      config,
      dialect: "mysql",
      label: `${config.database}@${config.host}:${config.port}`,
      connectedAt: new Date().toISOString(),
      lastUsedAt: new Date().toISOString()
    };
  }

  async disconnect(connection: MysqlConnection): Promise<void> {
    await connection.client.end().catch(() => undefined);
  }

  touch(connection: MysqlConnection): void {
    connection.lastUsedAt = new Date().toISOString();
  }

  async listObjects(
    connection: MysqlConnection,
    kind: "databases" | "schemas" | "tables" | "collections",
    parent?: string
  ): Promise<SchemaObjectInfo[]> {
    if (kind === "databases" || kind === "schemas") {
      const [rows] = await connection.client.query<SchemaRow[]>(
        "SELECT SCHEMA_NAME FROM information_schema.SCHEMATA " +
          "WHERE SCHEMA_NAME NOT IN ('information_schema','mysql','performance_schema','sys') " +
          "ORDER BY SCHEMA_NAME"
      );
      return rows.map((r) => ({ kind: "schema" as const, name: r.SCHEMA_NAME, parent: null }));
    }
    if (kind === "tables") {
      const schema = parent ?? connection.scope?.database ?? connection.config.database;
      const [rows] = await connection.client.query<TableRow[]>(
        "SELECT TABLE_NAME, TABLE_TYPE, TABLE_ROWS FROM information_schema.TABLES " +
          "WHERE TABLE_SCHEMA = ? AND TABLE_TYPE IN ('BASE TABLE','VIEW') ORDER BY TABLE_NAME",
        [schema]
      );
      return rows.map((r) => ({
        kind: "table" as const,
        name: r.TABLE_NAME,
        parent: schema
      }));
    }
    throw new AdapterError("invalid_config", `Unsupported object kind for mysql: ${kind}`);
  }

  async extractSchema(connection: MysqlConnection): Promise<SchemaTable[]> {
    const schema = connection.scope?.database ?? connection.config.database;
    const [tables] = await connection.client.query<TableRow[]>(
      "SELECT TABLE_NAME, TABLE_TYPE, TABLE_ROWS FROM information_schema.TABLES " +
        "WHERE TABLE_SCHEMA = ? AND TABLE_TYPE IN ('BASE TABLE','VIEW')",
      [schema]
    );
    const [columns] = await connection.client.query<ColumnRow[]>(
      "SELECT TABLE_NAME, COLUMN_NAME, DATA_TYPE, IS_NULLABLE, ORDINAL_POSITION, COLUMN_KEY " +
        "FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? " +
        "ORDER BY TABLE_NAME, ORDINAL_POSITION",
      [schema]
    );
    const [fks] = await connection.client.query<ForeignKeyRow[]>(
      "SELECT TABLE_NAME, COLUMN_NAME, REFERENCED_TABLE_NAME, REFERENCED_COLUMN_NAME " +
        "FROM information_schema.KEY_COLUMN_USAGE " +
        "WHERE TABLE_SCHEMA = ? AND REFERENCED_TABLE_NAME IS NOT NULL",
      [schema]
    );
    const [indexes] = await connection.client.query<IndexRow[]>(
      "SELECT DISTINCT TABLE_NAME, INDEX_NAME FROM information_schema.STATISTICS " +
        "WHERE TABLE_SCHEMA = ? AND INDEX_NAME IS NOT NULL",
      [schema]
    );

    const colsByTable = groupBy(columns, (r) => r.TABLE_NAME);
    const fkByTable = groupBy(fks, (r) => r.TABLE_NAME);
    const idxByTable = groupBy(indexes, (r) => r.TABLE_NAME);

    return tables.map((t) => {
      const cols = colsByTable.get(t.TABLE_NAME) ?? [];
      const sensitiveNames = new Set(detectSensitiveColumns(cols.map((c) => c.COLUMN_NAME)));
      const isView = t.TABLE_TYPE === "VIEW";

      const schemaCols: SchemaColumn[] = cols.map((c) => ({
        name: c.COLUMN_NAME,
        type: c.DATA_TYPE,
        nullable: c.IS_NULLABLE === "YES",
        primaryKey: c.COLUMN_KEY === "PRI",
        sensitive: sensitiveNames.has(c.COLUMN_NAME)
      }));

      const foreignKeys: ForeignKey[] = (fkByTable.get(t.TABLE_NAME) ?? []).map((fk) => ({
        column: fk.COLUMN_NAME,
        referencesTable: fk.REFERENCED_TABLE_NAME,
        referencesColumn: fk.REFERENCED_COLUMN_NAME
      }));

      return {
        name: t.TABLE_NAME,
        columns: schemaCols,
        foreignKeys,
        indexes: [...new Set((idxByTable.get(t.TABLE_NAME) ?? []).map((i) => i.INDEX_NAME))],
        approxRowCount: isView ? null : toNumberOrNull(t.TABLE_ROWS),
        isView
      };
    });
  }

  async executeReadOnly(
    connection: MysqlConnection,
    query: string,
    options: ExecuteReadOnlyOptions
  ): Promise<ExecuteReadOnlyResult> {
    assertSingleStatement(query);
    const start = performance.now();
    const conn: PoolConnection = await connection.client.getConnection();
    const timeout = setTimeout(() => {
      try {
        conn.destroy();
      } catch {}
    }, options.timeoutMs + 2_000);

    try {
      await conn
        .query("SET SESSION MAX_EXECUTION_TIME = ?", [Math.floor(options.timeoutMs)])
        .catch(() => undefined);

      await conn.query("START TRANSACTION READ ONLY");
      let records: RowDataPacket[];
      let fields: { name: string; type: number }[] = [];
      try {
        const [rows, fieldList] = (await conn.query({
          sql: query,
          timeout: Math.floor(options.timeoutMs)
        })) as [RowDataPacket[], { name: string; type: number }[]];
        records = rows;
        fields = fieldList ?? [];
      } finally {
        await conn.query("ROLLBACK").catch(() => undefined);
      }

      const declared = fields.map((f) => ({ name: f.name, type: mysqlTypeName(f.type) }));
      const { columns, rows } = rowsToColumnsAndCells(
        records as unknown as Array<Record<string, unknown>>,
        declared.length > 0 ? declared : undefined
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
      return { ...capped, executionTimeMs: Math.round(performance.now() - start) };
    } catch (err) {
      throw mapQueryError(err, options.timeoutMs);
    } finally {
      clearTimeout(timeout);
      conn.release();
    }
  }

  private async createReadyPool(config: MysqlConnectionConfig, connectionLimit: number) {
    const ssl = mysqlSslOption(config.ssl);
    const base = {
      host: config.host,
      port: config.port,
      database: config.database,
      user: config.user,
      password: config.password,
      connectionLimit,
      connectTimeout: CONNECT_TIMEOUT_MS,
      multipleStatements: false,
      decimalNumbers: false,
      supportBigNumbers: true,
      bigNumberStrings: true,
      charset: "utf8mb4" as const,
      ...(ssl !== undefined ? { ssl } : { allowPublicKeyRetrieval: true })
    };

    let pool: Pool | undefined;
    try {
      pool = mysql.createPool(base);
      guardPoolErrors(pool, "mysql");
      await pool.query("SELECT 1");
      return pool;
    } catch (err) {
      await pool?.end().catch(() => undefined);
      if (config.ssl === "prefer" && isSslFallbackError(err)) {
        const pool2 = mysql.createPool({ ...base, ssl: undefined, allowPublicKeyRetrieval: true });
        guardPoolErrors(pool2, "mysql");
        try {
          await pool2.query("SELECT 1");
          return pool2;
        } catch (err2) {
          await pool2.end().catch(() => undefined);
          throw mapConnectError(err2);
        }
      }
      throw mapConnectError(err);
    }
  }
}

function mysqlSslOption(mode: SslMode): { rejectUnauthorized: boolean } | undefined {
  switch (mode) {
    case "disable":
      return undefined;
    case "require":
      return { rejectUnauthorized: true };
    case "no-verify":
    case "prefer":
    default:
      return { rejectUnauthorized: false };
  }
}

function isSslFallbackError(err: unknown): boolean {
  const code = driverErrorCode(err);
  if (code === "ER_ACCESS_DENIED_ERROR" || code === "ER_DBACCESS_DENIED_ERROR") return false;
  const msg = err instanceof Error ? err.message : String(err);
  return /ssl|tls|handshake|certificate|packet sequence/i.test(msg);
}

const MYSQL_TYPE_NAMES: Record<number, string> = {
  1: "tinyint",
  2: "smallint",
  3: "int",
  4: "float",
  5: "double",
  7: "timestamp",
  8: "bigint",
  9: "int",
  10: "date",
  11: "time",
  12: "datetime",
  13: "year",
  16: "bit",
  245: "json",
  246: "decimal",
  249: "enum",
  250: "set",
  251: "tinyblob",
  252: "mediumblob",
  253: "varchar",
  254: "char",
  255: "tinytext"
};

function mysqlTypeName(type: number): string {
  return MYSQL_TYPE_NAMES[type] ?? "text";
}

function mapConnectError(err: unknown): AdapterError {
  const code = driverErrorCode(err);
  const msg = err instanceof Error ? err.message : String(err);
  if (code === "ER_ACCESS_DENIED_ERROR" || /access denied/i.test(msg)) {
    return new AdapterError(
      "authentication_failed",
      "Authentication failed for the MySQL server.",
      code
    );
  }
  if (/timeout|timed out|ECONNREFUSED|ENOTFOUND|EHOSTUNREACH|PROTOCOL_CONNECTION_LOST/i.test(msg)) {
    return new AdapterError("connection_failed", "Could not reach the MySQL server.", code);
  }
  return new AdapterError("connection_failed", "The MySQL connection failed.", code);
}

function mapQueryError(err: unknown, timeoutMs: number): AdapterError {
  const code = driverErrorCode(err);
  const msg = err instanceof Error ? err.message : String(err);
  if (/timeout|MAX_EXECUTION_TIME|3024|1969/i.test(msg) || code === "ER_QUERY_TIMEOUT") {
    return new AdapterError(
      "timeout",
      `The query exceeded the ${timeoutMs}ms execution limit.`,
      code
    );
  }
  return new AdapterError("query_failed", "The query could not be executed.", code);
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

function toNumberOrNull(v: number | string | null): number | null {
  if (v === null) return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}
