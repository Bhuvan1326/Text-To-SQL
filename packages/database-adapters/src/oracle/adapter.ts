import { detectSensitiveColumns } from "@querypilot/security";
import type {
  ForeignKey,
  OracleConnectionConfig,
  RemoteDialectId,
  SchemaColumn,
  SchemaObjectInfo,
  SchemaTable
} from "@querypilot/shared";
import oracledb from "oracledb";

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
const POOL_MIN = 0;
const CONNECT_TIMEOUT_MS = 10_000;
const EXECUTE_GRACE_MS = 5_000;

export interface OracleConnection extends RemoteConnection {
  client: oracledb.Pool;
  config: OracleConnectionConfig;
}

type TableRow = Record<string, unknown> & {
  TABLE_NAME: string;
  TABLE_TYPE: string;
  NUM_ROWS: number | null;
};
type ColumnRow = Record<string, unknown> & {
  TABLE_NAME: string;
  COLUMN_NAME: string;
  DATA_TYPE: string;
  NULLABLE: string;
  COLUMN_ID: number;
};
type ConstraintRow = Record<string, unknown> & {
  TABLE_NAME: string;
  COLUMN_NAME: string;
};
type ForeignKeyRow = Record<string, unknown> & {
  TABLE_NAME: string;
  COLUMN_NAME: string;
  REF_TABLE_NAME: string;
  REF_COLUMN_NAME: string;
};
type IndexRow = Record<string, unknown> & {
  TABLE_NAME: string;
  INDEX_NAME: string;
};

export class OracleAdapter implements RemoteDatabaseAdapter<
  OracleConnectionConfig,
  OracleConnection
> {
  readonly dialect: RemoteDialectId = "oracle";

  async testConnection(config: OracleConnectionConfig): Promise<void> {
    if (config.connectString) assertConnectStringAllowed(config.connectString);
    else if (config.host) assertHostAllowed(config.host);
    const pool = await this.createReadyPool(config, 1);
    try {
      const conn = await pool.getConnection();
      await conn.close();
    } finally {
      await pool.close(10).catch(() => undefined);
    }
  }

  async connect(config: OracleConnectionConfig): Promise<OracleConnection> {
    if (config.connectString) assertConnectStringAllowed(config.connectString);
    else if (config.host) assertHostAllowed(config.host);
    const pool = await this.createReadyPool(config, POOL_MAX);
    return {
      client: pool,
      config,
      dialect: "oracle",
      label: oracleLabel(config),
      connectedAt: new Date().toISOString(),
      lastUsedAt: new Date().toISOString()
    };
  }

  async disconnect(connection: OracleConnection): Promise<void> {
    await connection.client.close(10).catch(() => undefined);
  }

  touch(connection: OracleConnection): void {
    connection.lastUsedAt = new Date().toISOString();
  }

  async listObjects(
    connection: OracleConnection,
    kind: "databases" | "schemas" | "tables" | "collections",
    parent?: string
  ): Promise<SchemaObjectInfo[]> {
    void parent;
    if (kind === "schemas" || kind === "databases") {
      const conn = await connection.client.getConnection();
      try {
        const res = await conn.execute<{ USERNAME: string }>(
          `SELECT username AS USERNAME FROM all_users
           WHERE oracle_maintained = 'N' OR username = USER
           ORDER BY username`,
          [],
          { outFormat: oracledb.OUT_FORMAT_OBJECT }
        );
        return (res.rows ?? []).map((r) => ({
          kind: "schema" as const,
          name: r.USERNAME,
          parent: null
        }));
      } finally {
        await conn.close().catch(() => undefined);
      }
    }
    if (kind === "tables") {
      const conn = await connection.client.getConnection();
      try {
        const res = await conn.execute<TableRow>(
          `SELECT table_name AS TABLE_NAME, 'TABLE' AS TABLE_TYPE, NULL AS NUM_ROWS
           FROM all_tables WHERE owner = USER
           UNION ALL
           SELECT view_name, 'VIEW', NULL FROM all_views WHERE owner = USER
           ORDER BY TABLE_NAME`,
          [],
          { outFormat: oracledb.OUT_FORMAT_OBJECT }
        );
        return (res.rows ?? []).map((r) => ({
          kind: "table" as const,
          name: r.TABLE_NAME,
          parent: null
        }));
      } finally {
        await conn.close().catch(() => undefined);
      }
    }
    throw new AdapterError("invalid_config", `Unsupported object kind for oracle: ${kind}`);
  }

  async extractSchema(connection: OracleConnection): Promise<SchemaTable[]> {
    const conn = await connection.client.getConnection();
    try {
      const opts = { outFormat: oracledb.OUT_FORMAT_OBJECT };
      const [tables, columns, pks, fks, indexes] = await Promise.all([
        conn.execute<TableRow>(
          `SELECT t.table_name AS TABLE_NAME, 'TABLE' AS TABLE_TYPE, t.num_rows AS NUM_ROWS
           FROM all_tables t WHERE t.owner = USER
           UNION ALL
           SELECT v.view_name, 'VIEW', NULL FROM all_views v WHERE v.owner = USER`,
          [],
          opts
        ),
        conn.execute<ColumnRow>(
          `SELECT table_name AS TABLE_NAME, column_name AS COLUMN_NAME,
                  data_type AS DATA_TYPE, nullable AS NULLABLE, column_id AS COLUMN_ID
           FROM all_tab_columns WHERE owner = USER
           ORDER BY table_name, column_id`,
          [],
          opts
        ),
        conn.execute<ConstraintRow>(
          `SELECT c.table_name AS TABLE_NAME, cc.column_name AS COLUMN_NAME
           FROM all_constraints c
           JOIN all_cons_columns cc
             ON c.owner = cc.owner AND c.constraint_name = cc.constraint_name
           WHERE c.constraint_type = 'P' AND c.owner = USER`,
          [],
          opts
        ),
        conn.execute<ForeignKeyRow>(
          `SELECT c.table_name AS TABLE_NAME, cc.column_name AS COLUMN_NAME,
                  rc.table_name AS REF_TABLE_NAME, rcc.column_name AS REF_COLUMN_NAME
           FROM all_constraints c
           JOIN all_cons_columns cc
             ON c.owner = cc.owner AND c.constraint_name = cc.constraint_name
           JOIN all_constraints rc
             ON c.r_owner = rc.owner AND c.r_constraint_name = rc.constraint_name
           JOIN all_cons_columns rcc
             ON rc.owner = rcc.owner AND rc.constraint_name = rcc.constraint_name
            AND rcc.position = cc.position
           WHERE c.constraint_type = 'R' AND c.owner = USER`,
          [],
          opts
        ),
        conn.execute<IndexRow>(
          `SELECT table_name AS TABLE_NAME, index_name AS INDEX_NAME
           FROM all_indexes WHERE owner = USER`,
          [],
          opts
        )
      ]);

      const colsByTable = groupBy(columns.rows ?? [], (r) => r.TABLE_NAME);
      const pkByTable = groupBy(pks.rows ?? [], (r) => r.TABLE_NAME);
      const fkByTable = groupBy(fks.rows ?? [], (r) => r.TABLE_NAME);
      const idxByTable = groupBy(indexes.rows ?? [], (r) => r.TABLE_NAME);

      return (tables.rows ?? []).map((t) => {
        const cols = colsByTable.get(t.TABLE_NAME) ?? [];
        const sensitiveNames = new Set(detectSensitiveColumns(cols.map((c) => c.COLUMN_NAME)));
        const pkCols = new Set((pkByTable.get(t.TABLE_NAME) ?? []).map((r) => r.COLUMN_NAME));
        const isView = t.TABLE_TYPE === "VIEW";

        const schemaCols: SchemaColumn[] = cols.map((c) => ({
          name: c.COLUMN_NAME,
          type: c.DATA_TYPE,
          nullable: c.NULLABLE === "Y",
          primaryKey: pkCols.has(c.COLUMN_NAME),
          sensitive: sensitiveNames.has(c.COLUMN_NAME)
        }));

        const foreignKeys: ForeignKey[] = (fkByTable.get(t.TABLE_NAME) ?? []).map((fk) => ({
          column: fk.COLUMN_NAME,
          referencesTable: fk.REF_TABLE_NAME,
          referencesColumn: fk.REF_COLUMN_NAME
        }));

        return {
          name: t.TABLE_NAME,
          columns: schemaCols,
          foreignKeys,
          indexes: [...new Set((idxByTable.get(t.TABLE_NAME) ?? []).map((i) => i.INDEX_NAME))],
          approxRowCount: isView ? null : (t.NUM_ROWS ?? null),
          isView
        };
      });
    } finally {
      await conn.close().catch(() => undefined);
    }
  }

  async executeReadOnly(
    connection: OracleConnection,
    query: string,
    options: ExecuteReadOnlyOptions
  ): Promise<ExecuteReadOnlyResult> {
    assertSingleStatement(query);
    const start = performance.now();
    const conn = await connection.client.getConnection();
    const fetchLimit = options.maxRows + 1;
    let timedOut = false;
    try {
      await conn.execute("SET TRANSACTION READ ONLY", [], {
        autoCommit: false
      });

      const execPromise = conn.execute<Record<string, unknown>>(query, [], {
        outFormat: oracledb.OUT_FORMAT_OBJECT,
        autoCommit: false,
        maxRows: fetchLimit
      });
      execPromise.catch(() => undefined);

      const result = await withTimeout(execPromise, options.timeoutMs, EXECUTE_GRACE_MS, () => {
        timedOut = true;
      });

      await conn.rollback().catch(() => undefined);

      const records = (result.rows ?? []) as Array<Record<string, unknown>>;
      const declared = (result.metaData ?? []).map((m) => ({
        name: String(m.name),
        type: oracleTypeName(m)
      }));
      const { columns, rows } = rowsToColumnsAndCells(records, declared);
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
      if (timedOut) {
        await conn.close().catch(() => undefined);
        throw new AdapterError(
          "timeout",
          `The query exceeded the ${options.timeoutMs}ms execution limit.`,
          driverErrorCode(err)
        );
      }
      throw mapQueryError(err, options.timeoutMs);
    } finally {
      if (!timedOut) await conn.close().catch(() => undefined);
    }
  }

  private async createReadyPool(config: OracleConnectionConfig, poolMax: number) {
    const connectString = config.connectString ?? oracleConnectString(config);
    let pool: oracledb.Pool | null = null;
    try {
      pool = await oracledb.createPool({
        user: config.user,
        password: config.password,
        connectString,
        poolMin: POOL_MIN,
        poolMax,
        poolIncrement: 1,
        poolTimeout: CONNECT_TIMEOUT_MS,
        queueTimeout: CONNECT_TIMEOUT_MS
      });
      const conn = await pool.getConnection();
      try {
        await conn.execute("SELECT 1 FROM DUAL", [], {
          outFormat: oracledb.OUT_FORMAT_OBJECT
        });
      } finally {
        await conn.close().catch(() => undefined);
      }
      return pool;
    } catch (err) {
      if (pool) await pool.close(1).catch(() => undefined);
      throw mapConnectError(err);
    }
  }
}

function oracleConnectString(config: OracleConnectionConfig): string {
  const host = config.host;
  const port = config.port;
  const connectData = config.serviceName
    ? `(CONNECT_DATA=(SERVICE_NAME=${config.serviceName}))`
    : `(CONNECT_DATA=(SID=${config.sid ?? ""}))`;
  return `(DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=${host})(PORT=${port}))${connectData})`;
}

function oracleLabel(config: OracleConnectionConfig): string {
  if (config.connectString) {
    return `${config.user}@oracle (custom connect string)`;
  }
  const target = config.serviceName ?? config.sid ?? "?";
  return `${config.user}@${config.host}:${config.port}/${target}`;
}

function assertConnectStringAllowed(connectString: string): void {
  if (/[;]|--|\/\*|\*\/|\bUNION\b|\bSELECT\b/i.test(connectString)) {
    throw new AdapterError(
      "invalid_config",
      "The Oracle connect string contains disallowed characters."
    );
  }
}

function oracleTypeName(meta: { dbTypeName?: string; fetchType?: number }): string {
  const name = (meta as { dbTypeName?: string }).dbTypeName;
  return typeof name === "string" && name.length > 0 ? name : "VARCHAR2";
}

function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  graceMs: number,
  onTimeout: () => void
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      onTimeout();
      reject(new Error("oracle_execute_timeout"));
    }, timeoutMs + graceMs);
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
  if (/ORA-01017|ORA-01016|invalid username|authentication/i.test(msg)) {
    return new AdapterError(
      "authentication_failed",
      "Authentication failed for the Oracle database.",
      code
    );
  }
  if (/ORA-12154|ORA-12541|ORA-12545|TNS|timeout|timed out|ECONNREFUSED/i.test(msg)) {
    return new AdapterError("connection_failed", "Could not reach the Oracle database.", code);
  }
  return new AdapterError("connection_failed", "The Oracle connection failed.", code);
}

function mapQueryError(err: unknown, timeoutMs: number): AdapterError {
  const code = driverErrorCode(err);
  const msg = err instanceof Error ? err.message : String(err);
  if (/oracle_execute_timeout|statement timeout|timed out/i.test(msg)) {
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
