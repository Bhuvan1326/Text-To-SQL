import { defineConfig, devices } from "@playwright/test";

/**
 * Phase 20 E2E suite — real browser tests against a real API + Vite dev
 * server (no mocked API). Four processes are booted per run:
 *
 *   api-e2e        :4101  mock LLM, Postgres metadata store (scratch DB),
 *                         auth enabled — the "production-like" target
 *   api-e2e-badllm :4102  openai_compatible provider pointed at a dead
 *                         endpoint → genuine PROVIDER_UNAVAILABLE
 *   web-e2e        :5173  Vite dev server → api-e2e
 *   web-e2e-badllm :5174  Vite dev server → api-e2e-badllm
 *
 * Requires: sql-engine on :4100 (docker), eval Postgres on :15432 with a
 * `querypilot_e2e` database, and `pnpm build` having been run (packages
 * compile to dist/). Override the target with PLAYWRIGHT_BASE_URL.
 */

const E2E_API_PORT = 4101;
const E2E_BADLLM_PORT = 4102;
const E2E_WEB_PORT = 5173;
const E2E_BADLLM_WEB_PORT = 5174;

const baseEnv = {
  NODE_ENV: "test",
  LOG_LEVEL: "warn",
  LLM_PROVIDER: "mock",
  SQL_ENGINE_URL: "http://localhost:4100",
  METADATA_STORE: "postgres",
  DATABASE_URL:
    process.env.E2E_DATABASE_URL ??
    "postgresql://querypilot:querypilot@localhost:15432/querypilot_e2e",
  AUTH_ACCOUNTS_ENABLED: "true",
  SESSION_TTL_HOURS: "12",
  WORKSPACE_ROOT: "C:/tmp/querypilot-e2e-workspaces",
  CORS_ALLOWED_ORIGINS: `http://localhost:${E2E_WEB_PORT},http://localhost:${E2E_BADLLM_WEB_PORT}`,
  RATE_LIMIT_GENERATE_PER_MINUTE: "1000",
  RATE_LIMIT_EXECUTE_PER_MINUTE: "1000",
  RATE_LIMIT_UPLOAD_PER_MINUTE: "1000",
  UPLOAD_MAX_FILE_SIZE_MB: "25",
  QUERY_MAX_ROW_LIMIT: "1000",
  QUERY_TIMEOUT_MS: "10000"
};

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? `http://localhost:${E2E_WEB_PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure"
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: "pnpm --filter @querypilot/api exec tsx src/server.ts",
      url: `http://localhost:${E2E_API_PORT}/health`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: { ...baseEnv, API_PORT: String(E2E_API_PORT), API_HOST: "127.0.0.1" }
    },
    {
      command: "pnpm --filter @querypilot/api exec tsx src/server.ts",
      url: `http://localhost:${E2E_BADLLM_PORT}/health`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        ...baseEnv,
        API_PORT: String(E2E_BADLLM_PORT),
        API_HOST: "127.0.0.1",
        LLM_PROVIDER: "openai_compatible",
        OPENAI_COMPATIBLE_BASE_URL: "http://127.0.0.1:9/v1",
        OPENAI_COMPATIBLE_API_KEY: "e2e-dummy-key",
        OPENAI_COMPATIBLE_MODEL: "e2e-model",
        METADATA_STORE: "memory",
        DATABASE_URL: "postgresql://unused:unused@localhost:1/unused"
      }
    },
    {
      command: `pnpm --filter @querypilot/web exec vite --port ${E2E_WEB_PORT} --strictPort`,
      url: `http://localhost:${E2E_WEB_PORT}`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: { ...baseEnv, VITE_API_BASE_URL: `http://localhost:${E2E_API_PORT}/api` }
    },
    {
      command: `pnpm --filter @querypilot/web exec vite --port ${E2E_BADLLM_WEB_PORT} --strictPort`,
      url: `http://localhost:${E2E_BADLLM_WEB_PORT}`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        ...baseEnv,
        VITE_API_BASE_URL: `http://localhost:${E2E_BADLLM_PORT}/api`
      }
    }
  ]
});
