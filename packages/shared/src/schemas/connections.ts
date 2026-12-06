import { z } from "zod";

import type {
  MongoConnectionConfig,
  MysqlConnectionConfig,
  OracleConnectionConfig,
  PostgresConnectionConfig,
  RemoteConnectionConfig,
  SqlServerConnectionConfig
} from "../types/connections.js";

const HOST_MAX = 255;
const PASSWORD_MAX = 1024;

const sslField = z.enum(["disable", "prefer", "no-verify", "require"]).default("prefer");

export const postgresConnectionConfigSchema = z.object({
  dialect: z.literal("postgresql"),
  host: z.string().min(1).max(HOST_MAX),
  port: z.number().int().min(1).max(65535).default(5432),
  database: z.string().min(1).max(128),
  user: z.string().min(1).max(128),
  password: z.string().max(PASSWORD_MAX),
  schema: z.string().min(1).max(128).optional(),
  ssl: sslField
}) satisfies z.ZodType<PostgresConnectionConfig, z.ZodTypeDef, unknown>;

export const mysqlConnectionConfigSchema = z.object({
  dialect: z.literal("mysql"),
  host: z.string().min(1).max(HOST_MAX),
  port: z.number().int().min(1).max(65535).default(3306),
  database: z.string().min(1).max(128),
  user: z.string().min(1).max(128),
  password: z.string().max(PASSWORD_MAX),
  ssl: sslField
}) satisfies z.ZodType<MysqlConnectionConfig, z.ZodTypeDef, unknown>;

const oracleConnectionConfigObjectSchema = z.object({
  dialect: z.literal("oracle"),
  host: z.string().min(1).max(HOST_MAX),
  port: z.number().int().min(1).max(65535).default(1521),
  serviceName: z.string().min(1).max(128).optional(),
  sid: z.string().min(1).max(128).optional(),
  connectString: z.string().min(1).max(2000).optional(),
  user: z.string().min(1).max(128),
  password: z.string().max(PASSWORD_MAX)
});

export const oracleConnectionConfigSchema = oracleConnectionConfigObjectSchema.refine(
  (c) => c.connectString !== undefined || (c.serviceName !== undefined) !== (c.sid !== undefined),
  { message: "Provide exactly one of serviceName or sid (or a full connectString)." }
) satisfies z.ZodType<OracleConnectionConfig, z.ZodTypeDef, unknown>;

export const sqlServerConnectionConfigSchema = z.object({
  dialect: z.literal("mssql"),
  server: z.string().min(1).max(HOST_MAX),
  port: z.number().int().min(1).max(65535).default(1433),
  database: z.string().min(1).max(128),
  user: z.string().min(1).max(128),
  password: z.string().max(PASSWORD_MAX),
  schema: z.string().min(1).max(128).optional(),
  encrypt: z.boolean().default(true),
  trustServerCertificate: z.boolean().default(false)
}) satisfies z.ZodType<SqlServerConnectionConfig, z.ZodTypeDef, unknown>;

export const mongoConnectionConfigSchema = z.object({
  dialect: z.literal("mongodb"),
  uri: z
    .string()
    .min(1)
    .max(4000)
    .refine((u) => u.startsWith("mongodb://") || u.startsWith("mongodb+srv://"), {
      message: "uri must start with mongodb:// or mongodb+srv://"
    }),
  database: z.string().min(1).max(128).optional(),
  tls: z.boolean().default(true)
}) satisfies z.ZodType<MongoConnectionConfig, z.ZodTypeDef, unknown>;

function oracleTargetCheck(
  cfg: { connectString?: string; serviceName?: string; sid?: string },
  ctx: z.RefinementCtx
): void {
  const valid =
    cfg.connectString !== undefined || (cfg.serviceName !== undefined) !== (cfg.sid !== undefined);
  if (!valid) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Provide exactly one of serviceName or sid (or a full connectString)."
    });
  }
}

export const remoteConnectionConfigSchema = z
  .discriminatedUnion("dialect", [
    postgresConnectionConfigSchema,
    mysqlConnectionConfigSchema,
    oracleConnectionConfigObjectSchema,
    sqlServerConnectionConfigSchema,
    mongoConnectionConfigSchema
  ])
  .superRefine((cfg, ctx) => {
    if (cfg.dialect === "oracle") oracleTargetCheck(cfg, ctx);
  }) satisfies z.ZodType<RemoteConnectionConfig, z.ZodTypeDef, unknown>;

export type RemoteConnectionConfigInput = z.input<typeof remoteConnectionConfigSchema>;
export type RemoteConnectionConfigParsed = z.output<typeof remoteConnectionConfigSchema>;

export const testConnectionRequestSchema = z.object({
  config: remoteConnectionConfigSchema
});

export const createConnectionRequestSchema = z.object({
  sessionId: z.string().uuid(),
  config: remoteConnectionConfigSchema
});

export const listConnectionObjectsQuerySchema = z.object({
  kind: z.enum(["databases", "schemas", "tables", "collections"]).default("schemas"),
  parent: z.string().min(1).max(256).optional()
});

export const activateConnectionSchemaRequestSchema = z.object({
  sessionId: z.string().uuid(),
  schema: z.string().min(1).max(128).optional(),
  collection: z.string().min(1).max(256).optional(),
  database: z.string().min(1).max(128).optional()
});
