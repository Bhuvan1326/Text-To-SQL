import { detectSensitiveColumns } from "@text-to-sql/security";
import type {
  MongoConnectionConfig,
  MongoQuerySpec,
  RemoteDialectId,
  SchemaColumn,
  SchemaObjectInfo,
  SchemaTable
} from "@text-to-sql/shared";
import { MongoClient, MongoServerError, ObjectId } from "mongodb";
import type { Document, Sort } from "mongodb";

import type {
  ExecuteReadOnlyOptions,
  ExecuteReadOnlyResult,
  RemoteConnection,
  RemoteDatabaseAdapter
} from "../adapter-interface.js";
import { AdapterError, driverErrorCode } from "../shared/errors.js";
import { isBlockedHost, mongoUriHost } from "../shared/host-guard.js";
import { guardPoolErrors } from "../shared/pool-guard.js";
import {
  enforceResultByteCap,
  mongoDocumentsToColumnsAndCells
} from "../shared/result-normalizer.js";

import { validateMongoQuery } from "./readonly-validator.js";

const SERVER_SELECTION_TIMEOUT_MS = 8_000;
const SCHEMA_SAMPLE_SIZE = 100;
const MAX_COLLECTIONS_FOR_SCHEMA = 100;
const SYSTEM_DATABASES = new Set(["admin", "local", "config"]);

export interface MongoConnection extends RemoteConnection {
  client: MongoClient;
  config: MongoConnectionConfig;
  databaseName: string;
}

export class MongoAdapter implements RemoteDatabaseAdapter<MongoConnectionConfig, MongoConnection> {
  readonly dialect: RemoteDialectId = "mongodb";

  async testConnection(config: MongoConnectionConfig): Promise<void> {
    const { client, databaseName } = await this.openClient(config);
    try {
      await client.db(databaseName).command({ ping: 1 });
    } finally {
      await client.close().catch(() => undefined);
    }
  }

  async connect(config: MongoConnectionConfig): Promise<MongoConnection> {
    const { client, databaseName } = await this.openClient(config);
    const label = mongoLabel(config, databaseName);
    return {
      client,
      config,
      databaseName,
      dialect: "mongodb",
      label,
      connectedAt: new Date().toISOString(),
      lastUsedAt: new Date().toISOString()
    };
  }

  async disconnect(connection: MongoConnection): Promise<void> {
    await connection.client.close().catch(() => undefined);
  }

  touch(connection: MongoConnection): void {
    connection.lastUsedAt = new Date().toISOString();
  }

  async listObjects(
    connection: MongoConnection,
    kind: "databases" | "schemas" | "tables" | "collections",
    parent?: string
  ): Promise<SchemaObjectInfo[]> {
    if (kind === "databases" || kind === "schemas") {
      const admin = connection.client.db().admin();
      const { databases } = await admin.listDatabases();
      return databases
        .filter((d) => !SYSTEM_DATABASES.has(d.name))
        .map((d) => ({ kind: "database" as const, name: d.name, parent: null }));
    }
    if (kind === "tables" || kind === "collections") {
      const dbName = parent ?? connection.databaseName;
      const collections = await connection.client.db(dbName).listCollections().toArray();
      return collections.map((c) => ({
        kind: "collection" as const,
        name: c.name,
        parent: dbName
      }));
    }
    throw new AdapterError("invalid_config", `Unsupported object kind for mongodb: ${kind}`);
  }

  async extractSchema(connection: MongoConnection): Promise<SchemaTable[]> {
    const db = connection.client.db(connection.databaseName);
    const collections = await db.listCollections({}, { nameOnly: true }).toArray();
    const targets = collections.slice(0, MAX_COLLECTIONS_FOR_SCHEMA);

    const tables: SchemaTable[] = [];
    for (const col of targets) {
      const collection = db.collection(col.name);
      const [sample, approxRowCount] = await Promise.all([
        collection
          .find({}, { projection: { _id: 0 } })
          .limit(SCHEMA_SAMPLE_SIZE)
          .toArray(),
        collection.estimatedDocumentCount().catch(() => null)
      ]);
      tables.push(buildSchemaTable(col.name, sample as Document[], approxRowCount));
    }
    return tables;
  }

  async executeReadOnly(
    connection: MongoConnection,
    query: string,
    options: ExecuteReadOnlyOptions
  ): Promise<ExecuteReadOnlyResult> {
    const start = performance.now();

    let spec: MongoQuerySpec;
    try {
      spec = JSON.parse(query) as MongoQuerySpec;
    } catch {
      throw new AdapterError("invalid_query", "The MongoDB query is not valid JSON.");
    }
    const validation = validateMongoQuery(spec);
    if (!validation.validated) {
      throw new AdapterError(
        "invalid_query",
        `MongoDB query rejected: ${validation.issues[0] ?? "validation failed"}`
      );
    }

    const db = connection.client.db(connection.databaseName);
    const collection = db.collection(spec.collection);

    let documents: Document[];
    let truncated = false;

    if (spec.operation === "find") {
      const cursor = collection.find(spec.filter ?? {}, {
        projection: spec.projection,
        sort: spec.sort as Sort | undefined,
        maxTimeMS: options.timeoutMs,
        batchSize: Math.min(options.maxRows + 1, 1000)
      });
      if (typeof spec.skip === "number" && spec.skip > 0) cursor.skip(spec.skip);
      const userLimit = typeof spec.limit === "number" ? spec.limit : undefined;
      const fetchN =
        userLimit !== undefined && userLimit <= options.maxRows ? userLimit : options.maxRows + 1;
      const fetched = await cursor.limit(fetchN).toArray();
      truncated = fetched.length > options.maxRows;
      documents = fetched.slice(0, options.maxRows);
    } else {
      const cursor = collection.aggregate(spec.pipeline, {
        allowDiskUse: false,
        maxTimeMS: options.timeoutMs,
        batchSize: Math.min(options.maxRows + 1, 1000)
      });
      const fetched = await cursor.toArray();
      truncated = fetched.length > options.maxRows;
      documents = fetched.slice(0, options.maxRows);
    }

    const { columns, rows } = mongoDocumentsToColumnsAndCells(
      documents as Array<Record<string, unknown>>
    );
    const capped = enforceResultByteCap({ columns, rows, truncated }, options.maxResultBytes);
    return { ...capped, executionTimeMs: Math.round(performance.now() - start) };
  }

  private async openClient(config: MongoConnectionConfig): Promise<{
    client: MongoClient;
    databaseName: string;
  }> {
    const databaseName = resolveDatabaseName(config);
    if (!databaseName) {
      throw new AdapterError(
        "invalid_config",
        "A MongoDB database name is required (set 'database' or include one in the URI path)."
      );
    }

    assertMongoUriAllowed(config.uri);

    const client = new MongoClient(config.uri, {
      serverSelectionTimeoutMS: SERVER_SELECTION_TIMEOUT_MS,
      appName: "text-to-sql",
      ...(config.tls ? { tls: true } : {})
    });
    guardPoolErrors(client, "mongodb");
    try {
      await client.connect();
      await client.db(databaseName).command({ ping: 1 });
      return { client, databaseName };
    } catch (err) {
      await client.close().catch(() => undefined);
      throw mapConnectError(err);
    }
  }
}

function resolveDatabaseName(config: MongoConnectionConfig): string | null {
  if (config.database && config.database.trim().length > 0) return config.database.trim();
  try {
    const url = new URL(config.uri);
    const db = url.pathname.replace(/^\/+/, "");
    return db.length > 0 ? decodeURIComponent(db) : null;
  } catch {
    return null;
  }
}

function assertMongoUriAllowed(uri: string): void {
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    throw new AdapterError("invalid_config", "The MongoDB URI is not a valid URL.");
  }
  if (url.protocol !== "mongodb:" && url.protocol !== "mongodb+srv:") {
    throw new AdapterError(
      "invalid_config",
      "MongoDB URI must start with mongodb:// or mongodb+srv://."
    );
  }
  const host = mongoUriHost(uri);
  if (host && isBlockedHost(host)) {
    throw new AdapterError(
      "blocked_destination",
      "The requested MongoDB host is not an allowed destination."
    );
  }
}

function mongoLabel(config: MongoConnectionConfig, databaseName: string): string {
  try {
    const url = new URL(config.uri);
    return `${url.protocol}//${url.host}/${databaseName}`;
  } catch {
    return `mongodb@${databaseName}`;
  }
}

function bsonTypeName(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (value instanceof ObjectId) return "objectId";
  if (value instanceof Date) return "date";
  if (typeof value === "boolean") return "bool";
  if (typeof value === "number") return Number.isInteger(value) ? "int" : "double";
  if (typeof value === "bigint") return "long";
  if (typeof value === "string") return "string";
  if (Buffer.isBuffer(value)) return "binary";
  if (Array.isArray(value)) return "array";
  const bsontype = (value as { _bsontype?: string })._bsontype;
  if (bsontype === "Decimal128") return "decimal";
  if (bsontype === "Long") return "long";
  if (bsontype === "Binary") return "binary";
  if (bsontype === "ObjectId") return "objectId";
  if (bsontype === "DBRef") return "dbref";
  if (bsontype === "Timestamp") return "timestamp";
  if (bsontype === "MinKey" || bsontype === "MaxKey") return "object";
  if (typeof value === "object") return "object";
  return "unknown";
}

function buildSchemaTable(
  name: string,
  sample: Document[],
  approxRowCount: number | null
): SchemaTable {
  const fieldTypes = new Map<string, Set<string>>();
  for (const doc of sample) {
    for (const [key, value] of Object.entries(doc)) {
      let set = fieldTypes.get(key);
      if (!set) {
        set = new Set();
        fieldTypes.set(key, set);
      }
      set.add(bsonTypeName(value));
    }
  }

  const sensitiveNames = new Set(detectSensitiveColumns([...fieldTypes.keys()]));

  const columns: SchemaColumn[] = [...fieldTypes.entries()].map(([field, types]) => ({
    name: field,
    type: types.size === 1 ? [...types][0]! : [...types].join("|"),
    nullable: true,
    primaryKey: field === "_id",
    sensitive: sensitiveNames.has(field)
  }));

  return {
    name,
    columns,
    foreignKeys: [],
    indexes: [],
    approxRowCount,
    isView: false
  };
}

function mapConnectError(err: unknown): AdapterError {
  const code = driverErrorCode(err);
  const msg = err instanceof Error ? err.message : String(err);
  if (
    err instanceof MongoServerError &&
    (err.code === 18 || err.code === 8000 || /auth/i.test(msg))
  ) {
    return new AdapterError(
      "authentication_failed",
      "Authentication failed for the MongoDB server.",
      String(err.code)
    );
  }
  if (/timeout|timed out|ENOTFOUND|ECONNREFUSED|EHOSTUNREACH|SSL|tls/i.test(msg)) {
    return new AdapterError("connection_failed", "Could not reach the MongoDB server.", code);
  }
  return new AdapterError("connection_failed", "The MongoDB connection failed.", code);
}
