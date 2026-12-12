import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { DatabaseSync as DatabaseSyncType } from "node:sqlite";
import { fileURLToPath } from "node:url";

import { getRemoteAdapter } from "@querypilot/database-adapters";
import type {
  RemoteConnection,
  RemoteConnectionConfig,
  RemoteDialectId
} from "@querypilot/database-adapters";
import type { DialectId } from "@querypilot/shared";

import { EVAL_SCHEMAS } from "../schemas.js";

import { SEED_SCHEMAS } from "./seed-data.js";

const nodeRequire = createRequire(import.meta.url);
const { DatabaseSync } = nodeRequire("node:sqlite") as {
  DatabaseSync: typeof DatabaseSyncType;
};

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const EVAL_DB_DIR = path.resolve(__dirname, "../../../../.tmp-eval-db");

export const SQLITE_EVAL_PATH = path.join(EVAL_DB_DIR, "querypilot-eval.sqlite");

export interface ExecDialectConfig {
  dialect: DialectId;
  config?: RemoteConnectionConfig;
  sqlitePath?: string;
  label: string;
}

export function defaultExecConfigs(): ExecDialectConfig[] {
  const env = process.env;
  return [
    {
      dialect: "sqlite",
      sqlitePath: env.QP_EVAL_SQLITE_PATH ?? SQLITE_EVAL_PATH,
      label: "SQLite (file)"
    },
    {
      dialect: "postgresql",
      label: "PostgreSQL 16",
      config: {
        dialect: "postgresql",
        host: env.QP_EVAL_PG_HOST ?? "127.0.0.1",
        port: Number(env.QP_EVAL_PG_PORT ?? 15432),
        database: env.QP_EVAL_PG_DB ?? "querypilot",
        user: env.QP_EVAL_PG_USER ?? "querypilot",
        password: env.QP_EVAL_PG_PASSWORD ?? "querypilot",
        ssl: "disable"
      }
    },
    {
      dialect: "mysql",
      label: "MySQL 8",
      config: {
        dialect: "mysql",
        host: env.QP_EVAL_MYSQL_HOST ?? "127.0.0.1",
        port: Number(env.QP_EVAL_MYSQL_PORT ?? 13306),
        database: env.QP_EVAL_MYSQL_DB ?? "appdb",
        user: env.QP_EVAL_MYSQL_USER ?? "root",
        password: env.QP_EVAL_MYSQL_PASSWORD ?? "root",
        ssl: "disable"
      }
    },
    {
      dialect: "mssql",
      label: "SQL Server 2022",
      config: {
        dialect: "mssql",
        server: env.QP_EVAL_MSSQL_HOST ?? "127.0.0.1",
        port: Number(env.QP_EVAL_MSSQL_PORT ?? 11433),
        database: env.QP_EVAL_MSSQL_DB ?? "master",
        user: env.QP_EVAL_MSSQL_USER ?? "sa",
        password: env.QP_EVAL_MSSQL_PASSWORD ?? "Str0ng!Passw0rd",
        encrypt: false,
        trustServerCertificate: true
      }
    },
    {
      dialect: "oracle",
      label: "Oracle 23c (FREEPDB1)",
      config: {
        dialect: "oracle",
        host: env.QP_EVAL_ORACLE_HOST ?? "127.0.0.1",
        port: Number(env.QP_EVAL_ORACLE_PORT ?? 11521),
        serviceName: env.QP_EVAL_ORACLE_SERVICE ?? "FREEPDB1",
        user: env.QP_EVAL_ORACLE_USER ?? "querypilot",
        password: env.QP_EVAL_ORACLE_PASSWORD ?? "querypilot"
      }
    },
    {
      dialect: "mongodb",
      label: "MongoDB 7",
      config: {
        dialect: "mongodb",
        uri: env.QP_EVAL_MONGO_URI ?? "mongodb://127.0.0.1:27017",
        database: env.QP_EVAL_MONGO_DB ?? "querypilot_eval",
        tls: false
      }
    }
  ];
}

function sqlType(dialect: DialectId, schemaType: string): string {
  const t = schemaType.toUpperCase();
  if (dialect === "sqlite") {
    if (t === "INTEGER") return "INTEGER";
    if (t === "NUMERIC") return "NUMERIC";
    return "TEXT";
  }
  if (dialect === "postgresql") {
    if (t === "INTEGER") return "INTEGER";
    if (t === "NUMERIC") return "NUMERIC(12,2)";
    if (t === "DATE") return "DATE";
    return "TEXT";
  }
  if (dialect === "mysql") {
    if (t === "INTEGER") return "INT";
    if (t === "NUMERIC") return "DECIMAL(12,2)";
    if (t === "DATE") return "DATE";
    return "VARCHAR(255)";
  }
  if (dialect === "mssql") {
    if (t === "INTEGER") return "INT";
    if (t === "NUMERIC") return "DECIMAL(12,2)";
    if (t === "DATE") return "DATE";
    return "NVARCHAR(255)";
  }
  if (dialect === "oracle") {
    if (t === "INTEGER") return "NUMBER(10)";
    if (t === "NUMERIC") return "NUMBER(12,2)";
    if (t === "DATE") return "DATE";
    return "VARCHAR2(255)";
  }
  return "TEXT";
}

function ident(name: string): string {
  return name;
}

function sqlLiteral(dialect: DialectId, value: unknown, isDate: boolean): string {
  if (value === null || value === undefined) return "NULL";
  if (isDate) {
    const d = String(value);
    if (dialect === "oracle") return `DATE '${d}'`;
    return `'${d}'`;
  }
  if (typeof value === "number") return String(value);
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "boolean") return value ? "1" : "0";
  const escaped = String(value).replace(/'/g, "''");
  // T-SQL treats '...' literals as VARCHAR in the connection code page —
  // non-ASCII text (CJK, Cyrillic) degrades to '?'. N'...' forces NVARCHAR.
  if (dialect === "mssql") return `N'${escaped}'`;
  return `'${escaped}'`;
}

export function buildSeedStatements(
  dialect: DialectId,
  schemaKey: string
): { ddl: string[]; dml: string[] } {
  const schemaTables = EVAL_SCHEMAS[schemaKey];
  const seed = SEED_SCHEMAS[schemaKey];
  if (!schemaTables || !seed) throw new Error(`Unknown eval schema '${schemaKey}'`);

  const typeByTable = new Map(schemaTables.map((t) => [t.name, t]));
  const ddl: string[] = [];
  const dml: string[] = [];

  for (const table of seed.tables) {
    const meta = typeByTable.get(table.name);
    if (!meta) throw new Error(`Seed table '${table.name}' missing from eval schema`);
    const colDefs = meta.columns.map((c) => {
      const type = sqlType(dialect, c.type);
      const pk = c.primaryKey ? " PRIMARY KEY" : "";
      return `${ident(c.name)} ${type}${pk}`;
    });
    ddl.push(`CREATE TABLE ${ident(table.name)} (${colDefs.join(", ")})`);

    for (const row of table.rows) {
      const cols = table.columns.map((c) => ident(c));
      const vals = table.columns.map((c) => {
        const metaCol = meta.columns.find((mc) => mc.name === c);
        return sqlLiteral(dialect, row[c], metaCol?.type.toUpperCase() === "DATE");
      });
      dml.push(
        // eslint-disable-next-line no-restricted-syntax -- eval seeder DDL/DML, not user query building
        `INSERT INTO ${ident(table.name)} (${cols.join(", ")}) VALUES (${vals.join(", ")})`
      );
    }
  }
  return { ddl, dml };
}

export function buildDropStatements(dialect: DialectId, schemaKey: string): string[] {
  const seed = SEED_SCHEMAS[schemaKey];
  return (
    [...seed.tables]
      .reverse()
      // eslint-disable-next-line no-restricted-syntax -- eval seeder DDL/DML, not user query building
      .map((t) => `DROP TABLE IF EXISTS ${ident(t.name)}`)
  );
}

async function execOnClient(dialect: RemoteDialectId, client: unknown, sql: string): Promise<void> {
  if (dialect === "postgresql" || dialect === "mysql") {
    await (client as { query: (q: string) => Promise<unknown> }).query(sql);
  } else if (dialect === "mssql") {
    await (client as { request: () => { query: (q: string) => Promise<unknown> } })
      .request()
      .query(sql);
  } else if (dialect === "oracle") {
    const conn = await (
      client as {
        getConnection: () => Promise<{
          execute: (q: string) => Promise<unknown>;
          commit: () => Promise<void>;
          close: () => Promise<void>;
        }>;
      }
    ).getConnection();
    try {
      await conn.execute(sql);
      await conn.commit();
    } finally {
      await conn.close();
    }
  } else {
    throw new Error(`execOnClient not supported for '${dialect}'`);
  }
}

async function seedSqlDialect(
  dialect: "postgresql" | "mysql" | "mssql" | "oracle",
  connection: RemoteConnection,
  schemaKey: string
): Promise<void> {
  const { ddl, dml } = buildSeedStatements(dialect, schemaKey);

  if (dialect === "oracle") {
    const pool = connection.client as {
      getConnection: () => Promise<{
        execute: (q: string) => Promise<unknown>;
        commit: () => Promise<void>;
        close: () => Promise<void>;
      }>;
    };
    const conn = await pool.getConnection();
    try {
      for (const t of [...SEED_SCHEMAS[schemaKey].tables].reverse()) {
        try {
          // eslint-disable-next-line no-restricted-syntax -- eval seeder DDL/DML, not user query building
          await conn.execute(`DROP TABLE ${ident(t.name)}`);
        } catch {}
      }
      for (const s of [...ddl, ...dml]) {
        await conn.execute(s);
      }
      await conn.commit();
    } finally {
      await conn.close();
    }
    return;
  }

  const client = connection.client;
  for (const s of buildDropStatements(dialect, schemaKey)) {
    await execOnClient(dialect, client, s);
  }
  for (const s of ddl) await execOnClient(dialect, client, s);
  for (const s of dml) await execOnClient(dialect, client, s);
}

async function seedSqlite(dbPath: string, schemaKey: string): Promise<void> {
  mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  try {
    const { ddl, dml } = buildSeedStatements("sqlite", schemaKey);
    for (const s of buildDropStatements("sqlite", schemaKey)) db.exec(s);
    for (const s of ddl) db.exec(s);
    for (const s of dml) db.exec(s);
  } finally {
    db.close();
  }
}

interface MongoCollectionLike {
  deleteMany(filter: Record<string, unknown>): Promise<unknown>;
  insertMany(docs: Array<Record<string, unknown>>): Promise<unknown>;
}
interface MongoDbLike {
  collection(name: string): MongoCollectionLike;
}
interface MongoClientLike {
  db(name: string): MongoDbLike;
}

async function seedMongo(connection: RemoteConnection, schemaKey: string): Promise<void> {
  const client = connection.client as MongoClientLike;
  const connAny = connection as unknown as {
    databaseName?: string;
    config?: { database?: string };
  };
  const dbName = connAny.databaseName ?? connAny.config?.database ?? "querypilot_eval";
  const db = client.db(dbName);
  const seed = SEED_SCHEMAS[schemaKey];
  for (const table of seed.tables) {
    const col = db.collection(table.name);
    await col.deleteMany({});
    if (table.rows.length > 0) {
      await col.insertMany(
        table.rows.map((r, i) => ({
          _id: `seed_${table.name}_${String(i).padStart(4, "0")}`,
          ...r
        }))
      );
    }
  }
}

export async function seedDialect(config: ExecDialectConfig): Promise<void> {
  for (const schemaKey of Object.keys(SEED_SCHEMAS)) {
    if (config.dialect === "sqlite") {
      await seedSqlite(config.sqlitePath!, schemaKey);
    } else if (config.dialect === "mongodb") {
      const adapter = getRemoteAdapter("mongodb");
      const conn = await adapter.connect(config.config as never);
      try {
        await seedMongo(conn, schemaKey);
      } finally {
        await adapter.disconnect(conn);
      }
    } else {
      const remoteDialect = config.dialect as RemoteDialectId;
      const adapter = getRemoteAdapter(remoteDialect);
      const conn = await adapter.connect(config.config as never);
      try {
        await seedSqlDialect(
          remoteDialect as "postgresql" | "mysql" | "mssql" | "oracle",
          conn,
          schemaKey
        );
      } finally {
        await adapter.disconnect(conn);
      }
    }
  }
}

export async function probeDialect(config: ExecDialectConfig, timeoutMs = 4000): Promise<boolean> {
  try {
    if (config.dialect === "sqlite") {
      mkdirSync(path.dirname(config.sqlitePath!), { recursive: true });
      const db = new DatabaseSync(config.sqlitePath!);
      db.close();
      return true;
    }
    const adapter = getRemoteAdapter(config.dialect as RemoteDialectId);
    const conn = await Promise.race([
      adapter.connect(config.config as never),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout")), timeoutMs))
    ]);
    await adapter.disconnect(conn);
    return true;
  } catch {
    return false;
  }
}
