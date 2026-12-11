# Environment Variables — QueryPilot

All API configuration is validated at startup by a Zod schema
(`apps/api/src/env.ts`). An invalid or missing required value fails fast
with a descriptive error before the server binds its port.

The annotated template lives at [`infra/.env.example`](../infra/.env.example).
Copy it to `.env` (repo root) for local dev or `infra/.env` for Compose.
**Never commit a filled-in `.env`.**

---

## General

| Variable               | Default                 | Description                                                                                                         |
| ---------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`             | `development`           | `development` · `test` · `production`. In production the API refuses to boot with the dev `SESSION_SIGNING_SECRET`. |
| `LOG_LEVEL`            | `info`                  | Pino log level (`trace`…`fatal`). Secrets are redacted from logs.                                                   |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:5173` | Comma-separated browser origins allowed to call the API (credentials enabled).                                      |
| `API_PORT`             | `4000`                  | Port the Fastify API listens on.                                                                                    |
| `API_HOST`             | `0.0.0.0`               | Bind address.                                                                                                       |
| `API_BODY_LIMIT_BYTES` | `1048576`               | Max HTTP request body size (1 MiB). Larger uploads go through the multipart path, which has its own limits.         |

## Sessions & auth

| Variable                     | Default                              | Description                                                                                                                          |
| ---------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| `SESSION_SIGNING_SECRET`     | `dev-only-insecure-secret-change-me` | Signs the auth cookie. **Must** be a real random secret (`openssl rand -hex 32`) in production — the API refuses to start otherwise. |
| `SESSION_COOKIE_NAME`        | `qp_session`                         | Reserved session-cookie name (currently unused — sessions are UUID-addressed).                                                       |
| `SESSION_TTL_HOURS`          | `12`                                 | Session + auth-cookie lifetime.                                                                                                      |
| `AUTH_ACCOUNTS_ENABLED`      | `false`                              | Exposes `POST /api/auth/register                                                                                                     | login | logout`+`GET /api/auth/me`. Guest sessions always work. |
| `AUTH_COOKIE_NAME`           | `qp_auth`                            | Name of the signed auth cookie set at login.                                                                                         |
| `AUTH_RATE_LIMIT_PER_MINUTE` | `10`                                 | Per-IP rate limit on register/login (brute-force guard).                                                                             |

## Persistence (metadata store)

| Variable         | Default                                                        | Description                                                                                                                                                                           |
| ---------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `METADATA_STORE` | `memory`                                                       | `memory` — sessions/schema/history in-process, lost on restart (dev default). `postgres` — durable store backed by `DATABASE_URL`; **runs pending migrations automatically at boot**. |
| `DATABASE_URL`   | `postgresql://querypilot:querypilot@localhost:5432/querypilot` | Postgres connection string for the metadata store. Required when `METADATA_STORE=postgres`.                                                                                           |

Metadata tables (created by `apps/api/src/db/migrations/`): `users`,
`sessions`, `schema_snapshots` (approved + pending), `generated_queries`,
`sensitive_approvals`, `query_history`, `schema_migrations`. Row data and
uploaded file contents are **never** stored here.

Manual migration run (same migrations the server applies at boot):

```bash
pnpm --filter @querypilot/api migrate   # uses DATABASE_URL from env/.env
```

## Internal services

| Variable         | Default                 | Description                                                                                         |
| ---------------- | ----------------------- | --------------------------------------------------------------------------------------------------- |
| `SQL_ENGINE_URL` | `http://localhost:4100` | Internal Python sql-engine (SQLGlot validation/format/DDL parse). Never exposed publicly in Docker. |

## Uploads & workspace

| Variable                       | Default                      | Description                                            |
| ------------------------------ | ---------------------------- | ------------------------------------------------------ |
| `UPLOAD_MAX_FILE_SIZE_MB`      | `25`                         | Per-file upload cap.                                   |
| `UPLOAD_MAX_ROWS`              | `200000`                     | Row cap for CSV/JSON imports (truncates with warning). |
| `UPLOAD_MAX_FILES_PER_SESSION` | `5`                          | Concurrent uploaded files per session.                 |
| `WORKSPACE_TTL_HOURS`          | `6`                          | Ephemeral per-session workspace lifetime.              |
| `WORKSPACE_ROOT`               | `/tmp/querypilot-workspaces` | Workspace directory (`C:\tmp\...` on Windows).         |

## Query guardrails

| Variable                 | Default   | Description                           |
| ------------------------ | --------- | ------------------------------------- |
| `QUERY_MAX_ROW_LIMIT`    | `1000`    | Injected row cap on executed queries. |
| `QUERY_TIMEOUT_MS`       | `10000`   | Execution timeout.                    |
| `QUERY_RESULT_MAX_BYTES` | `5000000` | Result payload cap (~5 MB).           |

## Rate limits (per minute)

| Variable                         | Default |
| -------------------------------- | ------- |
| `RATE_LIMIT_GENERATE_PER_MINUTE` | `20`    |
| `RATE_LIMIT_EXECUTE_PER_MINUTE`  | `20`    |
| `RATE_LIMIT_UPLOAD_PER_MINUTE`   | `30`    |

Session-aware keys are used where a `sessionId` is present; otherwise per-IP.

## Live remote database connections

| Variable                             | Default | Description                                             |
| ------------------------------------ | ------- | ------------------------------------------------------- |
| `MAX_CONCURRENT_DB_CONNECTIONS`      | `20`    | Cap on simultaneous remote connections per API process. |
| `DB_CONNECTION_IDLE_TIMEOUT_MINUTES` | `30`    | Idle remote connections are reaped after this.          |

## Proxy trust

| Variable      | Default                                                                  | Description                                                                                                                                                                |
| ------------- | ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TRUST_PROXY` | `loopback,linklocal,uniquelocal,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16` | Which proxies' `X-Forwarded-For` is trusted for client-IP/rate-limit purposes. Comma-separated IPs/CIDRs, or `true` to trust all (only behind a controlled reverse proxy). |

## LLM providers

| Variable                                             | Default                                         | Description                                            |
| ---------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------ |
| `LLM_PROVIDER`                                       | `mock`                                          | `mock` · `anthropic` · `openai_compatible` · `ollama`. |
| `ANTHROPIC_API_KEY` / `ANTHROPIC_MODEL`              | — / `claude-sonnet-4-6`                         | Anthropic provider.                                    |
| `OPENAI_COMPATIBLE_API_KEY` / `_BASE_URL` / `_MODEL` | — / `https://api.openai.com/v1` / `gpt-4o-mini` | OpenAI-compatible endpoint (OpenAI, Azure, vLLM, …).   |
| `OLLAMA_BASE_URL` / `OLLAMA_MODEL`                   | `http://localhost:11434` / `llama3.1`           | Fully local model — zero data egress.                  |

## Privacy defaults (per new session)

| Variable                         | Default | Description                                         |
| -------------------------------- | ------- | --------------------------------------------------- |
| `DEFAULT_CLOUD_AI_ENABLED`       | `true`  | Whether cloud LLM providers may be used.            |
| `DEFAULT_SAVE_QUERY_HISTORY`     | `false` | Opt-in query history.                               |
| `DEFAULT_SAVE_UPLOADED_DATABASE` | `false` | Reserved — uploaded DBs are always ephemeral today. |
| `DEFAULT_ALLOW_TELEMETRY`        | `false` | Opt-in telemetry.                                   |

## sql-engine service

| Variable          | Default   | Description           |
| ----------------- | --------- | --------------------- |
| `SQL_ENGINE_PORT` | `4100`    | Uvicorn port.         |
| `SQL_ENGINE_HOST` | `0.0.0.0` | Uvicorn bind address. |

## Frontend (build-time)

| Variable            | Default                     | Description                                                                                                |
| ------------------- | --------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `VITE_API_BASE_URL` | `http://localhost:4000/api` | API base the SPA calls. In Docker the web image is built with `/api` and nginx proxies to the api service. |

## Eval harness (development only)

`QP_EVAL_*` variables point the execution-eval runner at seeded databases
(see `packages/query-engine/eval/execution/seed-dialects.ts`):
`QP_EVAL_SQLITE_PATH`, `QP_EVAL_PG_*`, `QP_EVAL_MYSQL_*`,
`QP_EVAL_MSSQL_*`, `QP_EVAL_ORACLE_*`, `QP_EVAL_MONGO_URI`,
`QP_EVAL_MONGO_DB`. Unset → the corresponding dialect is skipped and
reported as unavailable (never counted as passed).
