import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  LOG_LEVEL: z.string().default("info"),

  API_PORT: z.coerce.number().int().positive().default(4000),
  API_HOST: z.string().default("0.0.0.0"),

  CORS_ALLOWED_ORIGINS: z
    .string()
    .default("http://localhost:5173")
    .transform((val) => val.split(",").map((s) => s.trim())),

  SESSION_SIGNING_SECRET: z
    .string()
    .min(16, "SESSION_SIGNING_SECRET must be at least 16 characters")
    .default("dev-only-insecure-secret-change-me"),
  SESSION_COOKIE_NAME: z.string().default("qp_session"),
  SESSION_TTL_HOURS: z.coerce.number().positive().default(12),

  AUTH_ACCOUNTS_ENABLED: z.coerce.boolean().default(false),
  AUTH_COOKIE_NAME: z.string().default("qp_auth"),
  AUTH_RATE_LIMIT_PER_MINUTE: z.coerce.number().positive().default(10),

  METADATA_STORE: z.enum(["memory", "postgres"]).default("memory"),

  SQL_ENGINE_URL: z.string().url().default("http://localhost:4100"),

  DATABASE_URL: z
    .string()
    .default("postgresql://text_to_sql:text_to_sql@localhost:5432/text_to_sql"),

  API_BODY_LIMIT_BYTES: z.coerce.number().int().positive().default(1_048_576),

  UPLOAD_MAX_FILE_SIZE_MB: z.coerce.number().positive().default(25),
  UPLOAD_MAX_ROWS: z.coerce.number().positive().default(200_000),
  UPLOAD_MAX_FILES_PER_SESSION: z.coerce.number().positive().default(5),
  WORKSPACE_TTL_HOURS: z.coerce.number().positive().default(6),
  WORKSPACE_ROOT: z.string().default("/tmp/text-to-sql-workspaces"),

  QUERY_MAX_ROW_LIMIT: z.coerce.number().positive().default(1000),
  QUERY_TIMEOUT_MS: z.coerce.number().positive().default(10_000),
  QUERY_RESULT_MAX_BYTES: z.coerce.number().positive().default(5_000_000),

  MAX_CONCURRENT_DB_CONNECTIONS: z.coerce.number().int().positive().default(20),
  DB_CONNECTION_IDLE_TIMEOUT_MINUTES: z.coerce.number().positive().default(30),

  RATE_LIMIT_GENERATE_PER_MINUTE: z.coerce.number().positive().default(20),
  RATE_LIMIT_EXECUTE_PER_MINUTE: z.coerce.number().positive().default(20),
  RATE_LIMIT_UPLOAD_PER_MINUTE: z.coerce.number().positive().default(30),

  TRUST_PROXY: z
    .string()
    .default("loopback,linklocal,uniquelocal,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16")
    .transform((val) =>
      val
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    ),

  LLM_PROVIDER: z.enum(["anthropic", "openai_compatible", "ollama", "mock"]).default("mock"),
  ANTHROPIC_API_KEY: z.string().optional(),
  ANTHROPIC_MODEL: z.string().default("claude-sonnet-4-6"),
  OPENAI_COMPATIBLE_API_KEY: z.string().optional(),
  OPENAI_COMPATIBLE_BASE_URL: z.string().url().default("https://api.openai.com/v1"),
  OPENAI_COMPATIBLE_MODEL: z.string().default("gpt-4o-mini"),
  OLLAMA_BASE_URL: z.string().url().default("http://localhost:11434"),
  OLLAMA_MODEL: z.string().default("llama3.1"),

  DEFAULT_CLOUD_AI_ENABLED: z.coerce.boolean().default(true),
  DEFAULT_SAVE_QUERY_HISTORY: z.coerce.boolean().default(false),
  DEFAULT_SAVE_UPLOADED_DATABASE: z.coerce.boolean().default(false),
  DEFAULT_ALLOW_TELEMETRY: z.coerce.boolean().default(false)
});

export type Env = z.infer<typeof envSchema>;

let cachedEnv: Env | undefined;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  if (cachedEnv) return cachedEnv;
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `  - ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  if (
    result.data.NODE_ENV === "production" &&
    result.data.SESSION_SIGNING_SECRET.startsWith("dev-only")
  ) {
    throw new Error(
      "SESSION_SIGNING_SECRET must be set to a real secret in production (see infra/.env.example)."
    );
  }
  cachedEnv = result.data;
  return cachedEnv;
}

export function __resetEnvCacheForTests(): void {
  cachedEnv = undefined;
}
