# Text-To-SQL

**Privacy-first, multilingual natural-language-to-database-query assistant.**

Ask questions about your data in plain English, Hindi, or Marathi — get a validated,
dialect-correct SQL query back. Generating a query never requires connecting to a
database, and executing one is strictly opt-in, read-only, and sandboxed.

---

## Features

- **Three working modes**
  - **Query Generator** — pick a dialect, describe your schema, get SQL. No data needed.
    Schema is optional: with no schema or connection, queries are generated from
    inferred identifiers and clearly marked as unverified.
  - **Schema-Only** — structured schema (DDL paste, manual entry, or upload) → query only.
    The system never sees a single row. The schema persists across dialect
    switches and database disconnects.
  - **Private Execution** — optionally upload a SQLite file / CSV / JSON, generate,
    validate, and execute read-only queries against an isolated per-session copy.
    A live database connection is only required for introspection and execution —
    never for generation.

- **Live remote databases** — connect directly to **PostgreSQL, MySQL, Oracle,
  SQL Server, or MongoDB** from the workspace, introspect the authorized schema,
  generate a dialect-correct (or Mongo find/aggregate) query, review validation,
  and execute explicitly-approved read-only queries. Connections are
  session-scoped, idle-reaped, and never persisted — credentials live only in
  memory for the life of the session.

- **Multilingual** — UI and natural-language input in **English, Hindi, and Marathi**;
  input language and explanation language are independent of the target dialect.

- **Dialect support**

  | Dialect    | Query generation | Validation                       | Execution                           |
  | ---------- | ---------------- | -------------------------------- | ----------------------------------- |
  | SQLite     | ✅               | ✅                               | ✅ (read-only, uploaded file)       |
  | PostgreSQL | ✅               | ✅                               | ✅ (live connection, read-only txn) |
  | MySQL      | ✅               | ✅                               | ✅ (live connection, read-only txn) |
  | Oracle     | ✅               | ✅                               | ✅ (live connection, read-only txn) |
  | SQL Server | ✅               | ✅                               | ✅ (live connection, read-only txn) |
  | MongoDB    | ✅               | ✅ (strict allow-list validator) | ✅ (find / aggregate)               |

- **Privacy by design**
  - Row data is **never sent to the LLM** — only a trimmed schema slice.
  - Sensitive columns (passwords, tokens, salaries, IDs, …) are detected and
    excluded from model context by default.
  - Uploaded files live in ephemeral per-session workspaces, auto-deleted after a
    TTL (`WORKSPACE_TTL_HOURS`) or on session deletion.
  - Query history and telemetry are **opt-in**, off by default.
  - Works fully offline with a local model (Ollama) or the built-in mock provider.

- **Safety pipeline** — every generated query passes an AST-level allow-list
  (SELECT-only, single statement, known identifiers, injected row limit) in an
  isolated Python service before it's shown, and is re-validated server-side at
  execution time. The LLM never has execution capability.

- **Swappable LLM providers** — `mock` (default, deterministic, no API key),
  `anthropic`, `openai_compatible` (OpenAI / Azure / any compatible endpoint),
  `ollama` (fully local).

---

## Architecture

```
 Browser (React SPA) ──HTTPS/JSON──▶ apps/api (Fastify, Node/TS)
                                        │            │
                          internal RPC │            │ read-only adapters
                                        ▼            ▼
                              apps/sql-engine   packages/database-adapters
                              (Python/FastAPI,  (SQLite executor, remote
                               SQLGlot)          PG/MySQL/Oracle/MSSQL
                                                adapters, Mongo validator
                                                + find/aggregate executor)
                                        │
                                        ▼
                              LLM provider adapters
                              (Anthropic / OpenAI-compat / Ollama / Mock)

 Postgres — application metadata only (sessions, schema snapshots,
            opt-in history, settings). Never stores user data or rows.
```

pnpm monorepo:

```
apps/
  web/           React 18 + Vite + Tailwind SPA (port 5173)
  api/           Fastify REST API — sessions, schema, query orchestration (port 4000)
  sql-engine/    Python FastAPI + SQLGlot — internal parse/validate/format (port 4100)
packages/
  shared/              Domain types + Zod API contracts shared by web & api
  query-engine/        LLM provider adapters, prompt builder, semantic IR, schema retriever
  security/            Filename/mime sanitizers, sensitive-column detector, rate limiter
  database-adapters/   SQLite executor, remote DB adapters (PG/MySQL/Oracle/MSSQL/Mongo),
                       shared result normalizer, SSRF host guard, adapter registry
  ui/                  Shared UI primitives
tests/           Vitest unit + integration suites, Playwright e2e (scaffolded), eval harness
infra/           Dockerfiles, docker-compose (dev + prod overlay), nginx example, .env.example
docs/            ARCHITECTURE · THREAT_MODEL · API_CONTRACT · TEST_PLAN · TODO · audits
sample-data/     demo.sqlite (departments/employees/orders) + generator script
```

See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the full design and
[`docs/THREAT_MODEL.md`](docs/THREAT_MODEL.md) for the security model.

---

## Quick start — Docker (recommended)

Requires Docker Desktop. Everything (web, api, sql-engine, Postgres) runs in containers.

```bash
# 1. Create the env file (required by docker compose)
cp infra/.env.example .env        # Windows: copy infra\.env.example .env

# 2. Build and start all services
docker compose up --build
```

| Service    | URL                          |
| ---------- | ---------------------------- |
| Web app    | http://localhost:8080        |
| API        | http://localhost:4000        |
| Postgres   | localhost:5432 (dev only)    |
| sql-engine | internal only (no host port) |

Verify: `curl http://localhost:4000/health` → `{"status":"alive",...}`.

Stop with `Ctrl+C` or `docker compose down` (`-v` also wipes the DB volume).

### Production deployment

Apply the production overlay (requires `SESSION_SIGNING_SECRET` and
`POSTGRES_PASSWORD` in `.env` — see `infra/.env.example` comments):

```bash
docker compose -f infra/docker-compose.yml -f infra/docker-compose.prod.yml up -d --build
```

The overlay enables `NODE_ENV=production`, `METADATA_STORE=postgres`
(auto-migrates at boot), auth accounts, hardened `TRUST_PROXY`/CORS, and
unpublishes Postgres. Full runbook — backups, restore, rollback, DR notes —
in [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

### Optional: live database test services

To exercise the remote adapters against real engines, start the throwaway
test databases (dev-only credentials, no host ports — reachable from the api
container by service name):

```bash
docker compose --profile testdb up -d
```

This starts `test-mysql` (MySQL 8, `appdb`/`root`), `test-mongo` (MongoDB 7,
no auth), `test-mssql` (SQL Server 2022, `sa`), and `test-oracle`
(Oracle 23c Free, `text-to-sql` app user). Seed data and connection examples
are in `docs/TEST_PLAN.md`. Stop them with
`docker compose --profile testdb stop test-mysql test-mongo test-mssql test-oracle`.

---

## Local development

### Prerequisites

- **Node.js ≥ 22.5** (developed on 24)
- **pnpm ≥ 9** — `corepack enable && corepack prepare pnpm@latest --activate`
- **Python ≥ 3.11** — for `apps/sql-engine` only
- Postgres is **optional for development** — the API defaults to an
  in-memory metadata store (`METADATA_STORE=memory`); sessions/accounts
  don't survive restarts. For durable state set `METADATA_STORE=postgres`
  (migrations run automatically at boot) — see
  [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

### Setup

```bash
pnpm install
pnpm build        # required — packages/* compile to dist/ before apps can run
pnpm dev          # starts web (:5173) and api (:4000) in parallel
```

In a **second terminal**, start the SQL engine:

```bash
cd apps/sql-engine
python -m venv .venv
# Windows:  .venv\Scripts\activate
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --host 127.0.0.1 --port 4100
```

Open **http://localhost:5173**. The web app calls the API at
`http://localhost:4000/api` by default (override with `VITE_API_BASE_URL`).

> `WORKSPACE_ROOT` defaults to `/tmp/text-to-sql-workspaces`. On Windows this
> becomes `C:\tmp\text-to-sql-workspaces` — set `WORKSPACE_ROOT` in `.env` to
> change it.

### Configuration

All API config is validated at startup via Zod (`apps/api/src/env.ts`) — a bad
or missing value fails fast. See [`infra/.env.example`](infra/.env.example) for
the full annotated list. Key variables:

| Variable                                             | Default                                                           | Purpose                                                   |
| ---------------------------------------------------- | ----------------------------------------------------------------- | --------------------------------------------------------- |
| `LLM_PROVIDER`                                       | `mock`                                                            | `mock` · `anthropic` · `openai_compatible` · `ollama`     |
| `ANTHROPIC_API_KEY` / `ANTHROPIC_MODEL`              | — / `claude-sonnet-4-6`                                           | Anthropic provider                                        |
| `OPENAI_COMPATIBLE_API_KEY` / `_BASE_URL` / `_MODEL` | — / `https://api.openai.com/v1` / `gpt-4o-mini`                   | OpenAI-compatible provider                                |
| `OLLAMA_BASE_URL` / `OLLAMA_MODEL`                   | `http://localhost:11434` / `llama3.1`                             | Local model, zero data egress                             |
| `DATABASE_URL`                                       | `postgresql://text_to_sql:text_to_sql@localhost:5432/text-to-sql` | App metadata DB (used when `METADATA_STORE=postgres`)     |
| `METADATA_STORE`                                     | `memory`                                                          | `memory` · `postgres` — durable sessions/accounts/history |
| `AUTH_ACCOUNTS_ENABLED`                              | `false`                                                           | Enables `/api/auth/*` register/login/logout/me            |
| `TRUST_PROXY`                                        | private ranges                                                    | Proxy IPs/CIDRs trusted for `X-Forwarded-For`             |
| `API_BODY_LIMIT_BYTES`                               | `1048576`                                                         | Max request body size                                     |
| `SQL_ENGINE_URL`                                     | `http://localhost:4100`                                           | Internal sql-engine URL                                   |
| `SESSION_SIGNING_SECRET`                             | dev placeholder                                                   | **Must** be set for `NODE_ENV=production`                 |
| `CORS_ALLOWED_ORIGINS`                               | `http://localhost:5173`                                           | Comma-separated allowed origins                           |
| `QUERY_MAX_ROW_LIMIT` / `QUERY_TIMEOUT_MS`           | `1000` / `10000`                                                  | Execution guardrails                                      |
| `RATE_LIMIT_*_PER_MINUTE`                            | `20`/`20`/`30`                                                    | generate / execute / upload limits                        |
| `MAX_CONCURRENT_DB_CONNECTIONS`                      | `20`                                                              | Cap on live remote connections per API process            |
| `DB_CONNECTION_IDLE_TIMEOUT_MINUTES`                 | `30`                                                              | Idle remote connections are closed after this             |

With `LLM_PROVIDER=mock` (the default) the app works end-to-end with **no API
keys** — the mock deterministically answers a defined set of question patterns
in English/Hindi/Marathi. For real generation, set a provider key or run Ollama.

---

## Using the app

1. Open the app → **Start a session** (guest sessions work out of the box;
   account registration is behind `AUTH_ACCOUNTS_ENABLED`).
2. Pick a **mode** and a **dialect**, and optionally upload data or paste DDL.
3. Ask a question — e.g. _"Show the top 10 employees by salary"_ or the Hindi
   equivalent.
4. Review the generated query + explanation + safety report. **Nothing executes
   until you explicitly confirm** in Private Execution mode.
5. Results render as a paginated table with an automatic chart suggestion
   (bar / line / pie) when the shape fits.

Try it with the bundled demo data: `sample-data/demo.sqlite`
(regenerate anytime with `node sample-data/generate-demo-db.mjs`).

---

## API overview

Base URL `http://localhost:4000`. Full contract in
[`docs/API_CONTRACT.md`](docs/API_CONTRACT.md).

| Method         | Endpoint                                           | Purpose                                           |
| -------------- | -------------------------------------------------- | ------------------------------------------------- |
| `GET`          | `/health`, `/ready`                                | Liveness / readiness (dependency checks)          |
| `POST`         | `/api/auth/register` · `/login` · `/logout`        | Optional accounts (flag: `AUTH_ACCOUNTS_ENABLED`) |
| `GET`          | `/api/auth/me`                                     | Current account from signed `qp_auth` cookie      |
| `POST`         | `/api/sessions` · `GET`/`DELETE /api/sessions/:id` | Session lifecycle + workspace cleanup             |
| `POST`         | `/api/schema/parse`                                | Schema from DDL text or manual table entry        |
| `POST`         | `/api/schema/upload`                               | Upload SQLite / CSV / JSON (magic-byte detected)  |
| `POST`         | `/api/schema/:schemaId/approve`                    | Commit a pending CSV/JSON import                  |
| `GET`          | `/api/schema/:sessionId`                           | Fetch active schema snapshot                      |
| `POST`         | `/api/query/generate`                              | NL question → validated query + explanation       |
| `POST`         | `/api/query/validate`                              | Validate an edited query string                   |
| `POST`         | `/api/query/execute`                               | Execute (requires `confirm: true`, read-only)     |
| `POST`         | `/api/query/follow-up`                             | Context-aware follow-up question                  |
| `POST`         | `/api/connections/test`                            | Test remote DB credentials (no session needed)    |
| `POST`         | `/api/connections`                                 | Open a session-scoped remote connection           |
| `GET`/`DELETE` | `/api/connections/:sessionId`                      | Connection status / disconnect                    |
| `GET`          | `/api/connections/:sessionId/objects`              | Browse schemas/tables/collections                 |
| `POST`         | `/api/connections/:sessionId/schema`               | Introspect live DB → schema snapshot              |
| `GET`/`POST`   | `/api/history` · `DELETE /api/history/:id`         | Opt-in query history                              |
| `GET`/`PATCH`  | `/api/settings`                                    | Per-session privacy + app settings                |

The `sql-engine` exposes only internal endpoints (`/internal/sql/validate`,
`/internal/sql/format`, `/internal/sql/parse-ddl`, `/health`) and is never
published to the host in the Docker setup.

---

## Development scripts

```bash
pnpm dev            # web + api dev servers (watch mode)
pnpm build          # build all apps & packages
pnpm typecheck      # tsc --noEmit across workspace
pnpm lint           # ESLint
pnpm format         # Prettier write (format:check to verify)
pnpm test:unit      # Vitest unit tests
pnpm test:integration  # Vitest integration tests (needs built packages)
pnpm test:e2e       # Playwright (suite scaffolded)
pnpm test:all       # format + lint + typecheck + all tests
pnpm eval:run       # NL→SQL evaluation harness (tests/eval)
```

Python service tests (from `apps/sql-engine`):

```bash
pip install -r requirements-dev.txt
pytest
```

---

## Project status

Query generation + validation ships for all six dialects, and live read-only
execution works for **SQLite uploads** and **remote connections** to PostgreSQL,
MySQL, Oracle, SQL Server, and MongoDB (session-scoped, idle-reaped, credentials
held in memory only). Durable metadata persistence (Postgres) and optional
account auth are implemented and verified against a production container build.
See [`docs/TODO.md`](docs/TODO.md) for the phased roadmap and
[`docs/FULL_PROJECT_AUDIT.md`](docs/FULL_PROJECT_AUDIT.md) for the project audit.

---

## Documentation

- [Architecture](docs/ARCHITECTURE.md) — system design, data flows, tech decisions
- [API contract](docs/API_CONTRACT.md) — request/response schemas
- [Threat model](docs/THREAT_MODEL.md) — security controls T1–T19
- [Security guide](docs/SECURITY.md) — operational security reference
- [Deployment](docs/DEPLOYMENT.md) — production runbook, backups, rollback
- [Environment](docs/ENVIRONMENT.md) — full env-var reference
- [Contributing](docs/CONTRIBUTING.md) — setup, checks, conventions
- [Dialect compatibility](docs/DIALECT_COMPATIBILITY.md) · [Security audit](docs/SECURITY_AUDIT.md)
- [Test plan](docs/TEST_PLAN.md) · [TODO](docs/TODO.md)
- [Full project audit](docs/FULL_PROJECT_AUDIT.md) · [Bug tracker](docs/BUG_TRACKER.md)

## License

Private project — all rights reserved.
