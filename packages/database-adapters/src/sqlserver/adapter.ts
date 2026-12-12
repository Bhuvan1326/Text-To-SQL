import { detectSensitiveColumns } from "@text-to-sql/security";
import type {
  ForeignKey,
  RemoteDialectId,
  SchemaColumn,
  SchemaObjectInfo,
  SchemaTable,
  SqlServerConnectionConfig
} from "@text-to-sql/shared";
import sql from "mssql";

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

export interface SqlServerConnection extends RemoteConnection {
  client: sql.ConnectionPool;
  config: SqlServerConnectionConfig;
}

type ColumnRow = Record<string, unknown> & {
  TABLE_NAME: string;
  COLUMN_NAME: string;
  DATA_TYPE: string;
  IS_NULLABLE: string;
};
type TableRow = Record<string, unknown> & {
  TABLE_NAME: string;
  TABLE_TYPE: string;
};
type ForeignKeyRow = Record<string, unknown> & {
  TABLE_NAME: string;
  COLUMN_NAME: string;
  REFERENCED_TABLE_NAME: string;
  REFERENCED_COLUMN_NAME: string;
};
type IndexRow = Record<string, unknown> & {
  TABLE_NAME: string;
  INDEX_NAME: string;
};
type SchemaRow = Record<string, unknown> & { SCHEMA_NAME: string };
type RowCountRow = Record<string, unknown> & {
  TABLE_NAME: string;
  ROW_COUNTS: number | string | null;
};

export class SqlServerAdapter implements RemoteDatabaseAdapter<
  SqlServerConnectionConfig,
  SqlServerConnection
> {
  readonly dialect: RemoteDialectId = "mssql";

  async testConnection(config: SqlServerConnectionConfig): Promise<void> {
    assertHostAllowed(config.server);
    const pool = new sql.ConnectionPool(this.poolConfig(config, 1, CONNECT_TIMEOUT_MS));
    guardPoolErrors(pool, "mssql");
    try {
      await pool.connect();
      await pool.request().query("SELECT 1");
    } catch (err) {
      throw mapConnectError(err);
    } finally {
      await pool.close().catch(() => undefined);
    }
  }

  async connect(config: SqlServerConnectionConfig): Promise<SqlServerConnection> {
    assertHostAllowed(config.server);
    const pool = new sql.ConnectionPool(this.poolConfig(config, POOL_MAX, CONNECT_TIMEOUT_MS));
    guardPoolErrors(pool, "mssql");
    try {
      await pool.connect();
    } catch (err) {
      await pool.close().catch(() => undefined);
      throw mapConnectError(err);
    }
    return {
      client: pool,
      config,
      dialect: "mssql",
      label: `${config.database}@${config.server}:${config.port}`,
      connectedAt: new Date().toISOString(),
      lastUsedAt: new Date().toISOString()
    };
  }

  async disconnect(connection: SqlServerConnection): Promise<void> {
    await connection.client.close().catch(() => undefined);
  }

  touch(connection: SqlServerConnection): void {
    connection.lastUsedAt = new Date().toISOString();
  }

  /* eslint-disable no-restricted-syntax --
   * Introspection queries below are static catalog SQL with exactly one
   * interpolated value: the schema name, escaped via mssqlStringLiteral
   * (single quotes doubled). No user query text ever reaches these
   * templates — they are not the execution path. */
  async listObjects(
    connection: SqlServerConnection,
    kind: "databases" | "schemas" | "tables" | "collections",
    parent?: string
  ): Promise<SchemaObjectInfo[]> {
    if (kind === "databases") {
      const res = await connection.client
        .request()
        .query<{ name: string }>(
          "SELECT name FROM sys.databases WHERE database_id > 4 AND state_desc = 'ONLINE' ORDER BY name"
        );
      return res.recordset.map((r) => ({ kind: "database" as const, name: r.name, parent: null }));
    }
    if (kind === "schemas") {
      const res = await connection.client
        .request()
        .query<SchemaRow>(
          "SELECT name AS SCHEMA_NAME FROM sys.schemas WHERE name NOT IN ('sys','INFORMATION_SCHEMA','guest','db_owner','db_accessadmin','db_securityadmin','db_ddladmin','db_backupoperator','db_datareader','db_datawriter','db_denydatareader','db_denydatawriter') ORDER BY name"
        );
      return res.recordset.map((r) => ({
        kind: "schema" as const,
        name: r.SCHEMA_NAME,
        parent: null
      }));
    }
    if (kind === "tables") {
      const schema = mssqlIdent(
        parent ?? connection.scope?.schema ?? connection.config.schema ?? "dbo"
      );
      const res = await connection.client.request().query<TableRow>(
        `SELECT t.name AS TABLE_NAME, ty.name AS TABLE_TYPE
         FROM sys.tables t JOIN sys.schemas s ON t.schema_id = s.schema_id
         JOIN sys.types ty ON t.object_id = ty.user_type_id AND ty.name IN ('TABLE','VIEW')
         WHERE s.name = ${schema} ORDER BY t.name`
      );
      const views = await connection.client.request().query<TableRow>(
        `SELECT v.name AS TABLE_NAME, 'VIEW' AS TABLE_TYPE
         FROM sys.views v JOIN sys.schemas s ON v.schema_id = s.schema_id
         WHERE s.name = ${schema} ORDER BY v.name`
      );
      const merged = new Map<string, string>();
      for (const r of res.recordset) merged.set(r.TABLE_NAME, "TABLE");
      for (const r of views.recordset) merged.set(r.TABLE_NAME, "VIEW");
      return [...merged.entries()].map(([name]) => ({
        kind: "table" as const,
        name,
        parent: parent ?? connection.scope?.schema ?? connection.config.schema ?? "dbo"
      }));
    }
    throw new AdapterError("invalid_config", `Unsupported object kind for mssql: ${kind}`);
  }

  async extractSchema(connection: SqlServerConnection): Promise<SchemaTable[]> {
    const schema = connection.scope?.schema ?? connection.config.schema ?? "dbo";
    const schemaLit = mssqlStringLiteral(schema);

    const [tables, columns, pks, fks, indexes, counts] = await Promise.all([
      connection.client.request().query<TableRow>(
        `SELECT t.name AS TABLE_NAME,
                CASE WHEN t.is_ms_shipped = 1 THEN 'SYSTEM' ELSE 'USER' END AS TABLE_TYPE
         FROM sys.tables t JOIN sys.schemas s ON t.schema_id = s.schema_id
         WHERE s.name = ${schemaLit} AND t.is_ms_shipped = 0`
      ),
      connection.client.request().query<ColumnRow>(
        `SELECT t.name AS TABLE_NAME, c.name AS COLUMN_NAME, ty.name AS DATA_TYPE,
                CASE WHEN c.is_nullable = 1 THEN 'YES' ELSE 'NO' END AS IS_NULLABLE
         FROM sys.columns c
         JOIN sys.tables t ON c.object_id = t.object_id
         JOIN sys.schemas s ON t.schema_id = s.schema_id
         JOIN sys.types ty ON c.user_type_id = ty.user_type_id
         WHERE s.name = ${schemaLit}
         ORDER BY t.name, c.column_id`
      ),
      connection.client
        .request()
        .query<Record<string, unknown> & { TABLE_NAME: string; COLUMN_NAME: string }>(
          `SELECT t.name AS TABLE_NAME, c.name AS COLUMN_NAME
         FROM sys.indexes i
         JOIN sys.index_columns ic ON i.object_id = ic.object_id AND i.index_id = ic.index_id
         JOIN sys.columns c ON ic.object_id = c.object_id AND ic.column_id = c.column_id
         JOIN sys.tables t ON i.object_id = t.object_id
         JOIN sys.schemas s ON t.schema_id = s.schema_id
         WHERE i.is_primary_key = 1 AND s.name = ${schemaLit}`
        ),
      connection.client.request().query<ForeignKeyRow>(
        `SELECT tp.name AS TABLE_NAME, cp.name AS COLUMN_NAME,
                tr.name AS REFERENCED_TABLE_NAME, cr.name AS REFERENCED_COLUMN_NAME
         FROM sys.foreign_keys fk
         JOIN sys.foreign_key_columns fkc ON fk.object_id = fkc.constraint_object_id
         JOIN sys.tables tp ON fkc.parent_object_id = tp.object_id
         JOIN sys.schemas sp ON tp.schema_id = sp.schema_id
         JOIN sys.columns cp ON fkc.parent_object_id = cp.object_id AND fkc.parent_column_id = cp.column_id
         JOIN sys.tables tr ON fkc.referenced_object_id = tr.object_id
         JOIN sys.columns cr ON fkc.referenced_object_id = cr.object_id AND fkc.referenced_column_id = cr.column_id
         WHERE sp.name = ${schemaLit}`
      ),
      connection.client.request().query<IndexRow>(
        `SELECT DISTINCT t.name AS TABLE_NAME, i.name AS INDEX_NAME
         FROM sys.indexes i
         JOIN sys.tables t ON i.object_id = t.object_id
         JOIN sys.schemas s ON t.schema_id = s.schema_id
         WHERE s.name = ${schemaLit} AND i.name IS NOT NULL AND i.is_primary_key = 0`
      ),
      connection.client.request().query<RowCountRow>(
        `SELECT t.name AS TABLE_NAME, SUM(p.rows) AS ROW_COUNTS
         FROM sys.tables t
         JOIN sys.schemas s ON t.schema_id = s.schema_id
         JOIN sys.partitions p ON t.object_id = p.object_id AND p.index_id IN (0,1)
         WHERE s.name = ${schemaLit}
         GROUP BY t.name`
      )
    ]);

    const viewsRes = await connection.client.request().query<TableRow>(
      `SELECT v.name AS TABLE_NAME, 'VIEW' AS TABLE_TYPE
       FROM sys.views v JOIN sys.schemas s ON v.schema_id = s.schema_id
       WHERE s.name = ${schemaLit}`
    );

    const allTables = [...tables.recordset, ...viewsRes.recordset];
    const colsByTable = groupBy(columns.recordset, (r) => r.TABLE_NAME);
    const pkByTable = groupBy(pks.recordset, (r) => r.TABLE_NAME);
    const fkByTable = groupBy(fks.recordset, (r) => r.TABLE_NAME);
    const idxByTable = groupBy(indexes.recordset, (r) => r.TABLE_NAME);
    const cntByTable = new Map(
      counts.recordset.map((r) => [
        r.TABLE_NAME,
        r.ROW_COUNTS === null ? null : Number(r.ROW_COUNTS)
      ])
    );

    return allTables.map((t) => {
      const cols = colsByTable.get(t.TABLE_NAME) ?? [];
      const sensitiveNames = new Set(detectSensitiveColumns(cols.map((c) => c.COLUMN_NAME)));
      const pkCols = new Set((pkByTable.get(t.TABLE_NAME) ?? []).map((r) => r.COLUMN_NAME));
      const isView = t.TABLE_TYPE === "VIEW";

      const schemaCols: SchemaColumn[] = cols.map((c) => ({
        name: c.COLUMN_NAME,
        type: c.DATA_TYPE,
        nullable: c.IS_NULLABLE === "YES",
        primaryKey: pkCols.has(c.COLUMN_NAME),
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
        approxRowCount: isView ? null : (cntByTable.get(t.TABLE_NAME) ?? null),
        isView
      };
    });
  }

  /* eslint-enable no-restricted-syntax */
  async executeReadOnly(
    connection: SqlServerConnection,
    query: string,
    options: ExecuteReadOnlyOptions
  ): Promise<ExecuteReadOnlyResult> {
    assertSingleStatement(query);
    const start = performance.now();
    const tx = new sql.Transaction(connection.client);
    let timedOut = false;
    try {
      await tx.begin();
      const request = new sql.Request(tx);
      (request as unknown as { timeout: number }).timeout = options.timeoutMs;
      const queryPromise = request.query(query);
      queryPromise.catch(() => undefined);
      const result = await withTimeout(queryPromise, options.timeoutMs, () => {
        timedOut = true;
      });
      await tx.rollback().catch(() => undefined);

      const records = (result.recordset ?? []) as Array<Record<string, unknown>>;
      const declared =
        result.recordset && records.length > 0
          ? Object.keys(records[0]!).map((name) => ({ name, type: inferTdsType(records, name) }))
          : undefined;
      const utcRecords = records.map((r) => {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(r)) {
          out[k] = v instanceof Date ? mssqlTemporalString(v) : v;
        }
        return out;
      });
      const { columns, rows } = rowsToColumnsAndCells(utcRecords, declared);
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
      await tx.rollback().catch(() => undefined);
      if (timedOut) {
        throw new AdapterError(
          "timeout",
          `The query exceeded the ${options.timeoutMs}ms execution limit.`,
          driverErrorCode(err)
        );
      }
      throw mapQueryError(err, options.timeoutMs);
    }
  }

  private poolConfig(
    config: SqlServerConnectionConfig,
    poolMax: number,
    requestTimeout: number
  ): sql.config {
    return {
      server: config.server,
      port: config.port,
      database: config.database,
      user: config.user,
      password: config.password,
      pool: { max: poolMax, min: 0, idleTimeoutMillis: 30_000 },
      options: {
        encrypt: config.encrypt,
        trustServerCertificate: config.trustServerCertificate,
        connectTimeout: CONNECT_TIMEOUT_MS,
        requestTimeout,
        rowCollectionOnRequestCompletion: true
      },
      connectionTimeout: CONNECT_TIMEOUT_MS
    };
  }
}

function mssqlStringLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function mssqlIdent(value: string): string {
  return `[${value.replace(/]/g, "]]")}]`;
}

function mssqlTemporalString(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  const date = `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
  const hasTime =
    d.getUTCHours() !== 0 ||
    d.getUTCMinutes() !== 0 ||
    d.getUTCSeconds() !== 0 ||
    d.getUTCMilliseconds() !== 0;
  if (!hasTime) return date;
  const time = `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
  return d.getUTCMilliseconds() === 0
    ? `${date}T${time}`
    : `${date}T${time}.${String(d.getUTCMilliseconds()).padStart(3, "0")}`;
}

function inferTdsType(records: Array<Record<string, unknown>>, name: string): string {
  for (const r of records) {
    const v = r[name];
    if (v === null || v === undefined) continue;
    if (v instanceof Date) return "datetime";
    if (typeof v === "number") return Number.isInteger(v) ? "int" : "float";
    if (typeof v === "boolean") return "bit";
    if (Buffer.isBuffer(v)) return "varbinary";
    return "nvarchar";
  }
  return "nvarchar";
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, onTimeout: () => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      onTimeout();
      reject(new Error("mssql_execute_timeout"));
    }, timeoutMs);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      }
    );
  });
}

function mapConnectError(err: unknown): AdapterError {
  const code = driverErrorCode(err);
  const msg = err instanceof Error ? err.message : String(err);
  if (/login failed|authentication|18456/i.test(msg)) {
    return new AdapterError(
      "authentication_failed",
      "Authentication failed for the SQL Server.",
      code
    );
  }
  if (/timeout|timed out|ECONNREFUSED|ENOTFOUND|EHOSTUNREACH/i.test(msg)) {
    return new AdapterError("connection_failed", "Could not reach the SQL Server.", code);
  }
  if (/certificate|encrypt|SSL|TLS/i.test(msg)) {
    return new AdapterError(
      "connection_failed",
      "The SQL Server rejected the encrypted connection. Check encrypt/trustServerCertificate settings.",
      code
    );
  }
  return new AdapterError("connection_failed", "The SQL Server connection failed.", code);
}

function mapQueryError(err: unknown, timeoutMs: number): AdapterError {
  const code = driverErrorCode(err);
  const msg = err instanceof Error ? err.message : String(err);
  if (/timeout|timed out|request timed out/i.test(msg)) {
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
