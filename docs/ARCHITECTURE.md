# QueryPilot — Architecture Document

**Status:** Living document. Remote database connectivity (PostgreSQL, MySQL,
Oracle, SQL Server, MongoDB) is implemented — see §3b/§4 notes and
`docs/API_CONTRACT.md` §3b.

---

## 1. Product Summary

QueryPilot is a privacy-first, multilingual natural-language-to-database-query
assistant. Users can generate database queries from plain-language requests
(English, Hindi, Marathi) for SQL dialects (SQLite, PostgreSQL, MySQL, Oracle,
SQL Server) and MongoDB (find/aggregate) with or without ever connecting a
real database. Query _generation_ never requires data. Query _execution_ is
strictly opt-in, read-only, validated, and sandboxed — against uploaded SQLite
files or session-scoped live remote connections.

Three modes:

- **Query Generator** — dialect + optional freeform schema text → query only, never executes.
- **Schema-Only** — structured schema (DDL / manual entry) → query only, never executes, never sees rows.
- **Private Execution** — optional DB upload/connection → generate + validate + execute read-only, with explicit confirmation.

---

## 2. Technology Decisions

| Concern                  | Choice                                                                                                                                  | Rationale                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Frontend                 | React + TypeScript + Tailwind CSS + Vite                                                                                                | Fast dev loop, wide ecosystem, matches spec requirement.                                                                                                                                                                                                                                                                                                                                                                                   |
| Backend                  | Node.js + TypeScript (Fastify)                                                                                                          | Keeps one language across the stack (spec's default preference); Fastify gives schema-validated routes, good perf, OpenAPI plugin support.                                                                                                                                                                                                                                                                                                 |
| SQL parsing/validation   | SQLGlot, run as an isolated Python microservice (`apps/sql-engine`) invoked over an internal HTTP/RPC boundary                          | SQLGlot is Python-only and is the best-in-class multi-dialect SQL AST/validation library. Rather than shelling out from Node per-request (fragile, hard to sandbox), we run it as its own small FastAPI service with no DB or network access beyond loopback. This is the one deliberate exception to "TypeScript everywhere," and it is fully isolated behind a typed internal API (`packages/query-engine` defines the shared contract). |
| MongoDB query validation | Custom TypeScript validator (`packages/database-adapters/mongodb`)                                                                      | SQLGlot does not model Mongo's query/aggregation language; we do not force it through a SQL AST.                                                                                                                                                                                                                                                                                                                                           |
| App metadata DB          | PostgreSQL                                                                                                                              | Sessions, history, settings, audit events — never raw uploaded data.                                                                                                                                                                                                                                                                                                                                                                       |
| Local uploaded DB        | SQLite (isolated temp workspace per session)                                                                                            | Matches spec; SQLite executes via a read-only in-process connection.                                                                                                                                                                                                                                                                                                                                                                       |
| Remote DB connectivity   | Session-scoped adapter connections (`apps/api/src/connections`) over `pg`, `mysql2`, `mssql`, `oracledb` (thin), `mongodb` drivers      | One `RemoteDatabaseAdapter` interface per dialect; pooled where the driver supports it; idle reaping + max-concurrency caps; credentials held in memory only, never persisted or logged.                                                                                                                                                                                                                                                   |
| LLM provider layer       | Provider-agnostic interface (`packages/query-engine/llm`) with adapters: Anthropic, OpenAI-compatible, Ollama (local), Mock (tests/dev) | Spec requirement; keeps provider code isolated and swappable via config, no code changes.                                                                                                                                                                                                                                                                                                                                                  |
| Editor                   | Monaco Editor                                                                                                                           | Reliable, accessible, supports SQL syntax highlighting and read-only/editable modes.                                                                                                                                                                                                                                                                                                                                                       |
| Charts                   | Plotly.js (via `react-plotly.js`)                                                                                                       | Handles bar/line/pie with PNG export out of the box.                                                                                                                                                                                                                                                                                                                                                                                       |
| Testing                  | Vitest (unit/integration, TS), Pytest (sql-engine service), Playwright (E2E)                                                            | Matches spec; Vitest is faster than Jest and has native ESM/TS support.                                                                                                                                                                                                                                                                                                                                                                    |
| Containerization         | Docker + docker-compose                                                                                                                 | `web`, `api`, `sql-engine`, `postgres` services.                                                                                                                                                                                                                                                                                                                                                                                           |
| API docs                 | Zod-validated contracts in `packages/shared/schemas`; OpenAPI generation not yet implemented (reserved)                                 | Single source of truth for request/response typing shared with the frontend.                                                                                                                                                                                                                                                                                                                                                               |

**Why Python for one micro-service, documented explicitly (per spec §22):**
SQLGlot has no maintained TypeScript equivalent with comparable dialect
coverage and AST-level validation. Isolating it behind a narrow, versioned
internal API (`/internal/sql/parse`, `/internal/sql/validate`,
`/internal/sql/format`) keeps the boundary small, testable, and replaceable —
if a TS-native SQL AST library later reaches parity, only this one service
needs to change.

---

## 3. High-Level Architecture Diagram

```
                                   ┌─────────────────────────────┐
                                   │          Browser            │
                                   │  React + TS + Tailwind SPA  │
                                   │  Monaco · Plotly · i18n     │
                                   └──────────────┬───────────────┘
                                                   │ HTTPS (REST + JSON)
                                                   ▼
                          ┌───────────────────────────────────────────┐
                          │            apps/api (Node/Fastify)         │
                          │  ─────────────────────────────────────────│
                          │  Sessions · Schema service · History        │
                          │  Privacy settings · Rate limiting · AuthN   │
                          │  Orchestrates: Schema→LLM→Validate→Execute  │
                          └───────┬───────────────┬───────────────┬────┘
                                  │               │               │
                 (internal RPC)  │               │               │ (adapter calls,
                                  ▼               ▼               ▼  read-only creds)
                     ┌────────────────┐  ┌────────────────┐ ┌─────────────────────┐
                     │ apps/sql-engine │  │  LLM Provider   │ │ packages/database-  │
                     │ (Python/FastAPI)│  │  Adapters       │ │ adapters             │
                     │ SQLGlot parse/  │  │  Anthropic /    │ │ SQLite (upload)      │
                     │ validate/format │  │  OpenAI-compat/ │ │ PostgreSQL (connect) │
                     │ Mongo validator │  │  Ollama / Mock  │ │ MySQL/Oracle/MSSQL   │
                     │ (TS, in api)    │  │                 │ │ MongoDB find/agg     │
                     └─────────────────┘  └─────────────────┘ └──────────┬───────────┘
                                                                           │
                                                       isolated temp workspace per session
                                                       (uploaded SQLite / CSV→SQLite import)
                                                       or read-only remote connection
                                                                           ▼
                                                                ┌──────────────────┐
                                                                │  User's Data      │
                                                                │  (never persisted │
                                                                │  by QueryPilot)   │
                                                                └──────────────────┘

  ┌────────────────────┐
  │ PostgreSQL          │  ← application metadata ONLY:
  │ (app metadata store)│    sessions, schema snapshots (structure, not rows),
  │                      │    query history (opt-in), settings, audit events
  └────────────────────┘
```

### Data-flow for a typical request (Private Execution Mode)

Target dialect, schema context, and execution connection are three
independent concepts. Dialect selection never requires a connection; schema
provision (DDL paste, manual entry, file upload, or live introspection) is
optional and persists across dialect switches and disconnects; a connection
is only needed for live introspection or execution.

1. Browser → `POST /api/schema/upload` (or `/parse`) → API stores a **schema
   snapshot** (structure only) tied to the session; uploaded file goes to an
   isolated temp workspace, never the Postgres metadata DB. The snapshot's
   `sourceType` records its origin (`ddl_text`, `manual`, `sqlite_upload`,
   `csv_import`, `json_import`, `remote_connection`); no schema at all is the
   implicit `NONE` case.
2. Browser → `POST /api/query/generate` with NL question + session id.
   `schemaId` is optional: when absent the engine runs schema-free
   generation — a dedicated IR pass infers likely table/column identifiers
   from the question, emits a generic dialect-correct template, marks every
   inferred identifier, and attaches explicit "unverified" warnings. With a
   schema, API's **schema retrieval** step selects only the relevant
   tables/columns and redacts sensitive columns.
3. API calls the **LLM adapter** with: minimal schema slice (empty for
   schema-free), NL question, dialect, output language, plus a compact
   detected-plan summary and any correction context from a prior failed
   attempt. Receives structured JSON (query + explanation + assumptions +
   confidence + clarification flag).
4. API sends the raw SQL to **sql-engine** for AST parse + dialect
   validation + safety checks (SELECT-only, single statement, known
   identifiers only when a schema snapshot exists, row limit injected).
   Schema-free queries get syntax/read-only validation only
   (`identifierScope: "syntax_only"`) — never identifier authorization.
5. **Semantic validation** (`packages/query-engine/semantic-validator.ts`)
   compares the generated SQL against the enriched `SemanticIR` plan —
   joins, GROUP BY/HAVING, ORDER BY direction, LIMIT/OFFSET, DISTINCT,
   windows, subqueries, CASE, set operations, aggregates — and reports
   missing/changed requirements. On failure the generator performs **one
   bounded regeneration** with the issue list fed back to the provider;
   a still-failing query is returned with `semanticValidation.passed:
false` and `executionEligible: false` (the execute route rejects it
   server-side). `complexity` and `confidence` are deterministic
   functions of the plan and validation outcome.
6. Validated, formatted query + explanation returned to browser. **Nothing
   executes yet.**
7. User reviews and clicks "Execute" → explicit confirmation dialog →
   `POST /api/query/execute`.
8. API re-validates (never trusts client-held query string), rejects queries
   flagged `executionEligible: false`, executes via the relevant read-only
   adapter — the isolated temp SQLite copy for uploads, or the session's
   live remote connection (read-only transaction / allow-listed Mongo
   operation) — enforcing timeout/row-limit/response-size/rate-limit.
9. Results (rows + metadata, never raw file) returned, paginated; chart
   suggestion computed server-side; CSV export generated on demand.

---

## 4. Monorepo Layout (see also `FILE_TREE.md`)

```
/apps
  /web            React/TS/Tailwind SPA
  /api            Node/TS/Fastify REST API (orchestration, auth, sessions,
                  connection manager for live remote DBs)
  /sql-engine     Python/FastAPI micro-service wrapping SQLGlot (internal only)
/packages
  /shared         Shared TS types, Zod schemas, i18n strings, structured-response contract
  /query-engine   LLM provider adapters, prompt builder, semantic IR builder, response repair
  /database-adapters   Per-dialect connectors — SQLite executor + remote
                       adapters (PostgreSQL, MySQL, Oracle, SQL Server,
                       MongoDB find/aggregate) + shared result normalizer,
                       SSRF host guard, and adapter registry
  /security       SQL/Mongo validators (TS side), sensitive-column detector, rate limiter, sanitizers
  /ui             Shared React component library (design tokens, primitives)
/tests
  /integration       Cross-service flows + production acceptance (built
                     server + real sql-engine; remote DBs optional)
  /unit              (empty — unit tests are co-located as *.test.ts next to source)
  /e2e              Playwright browser suite (populated in Phase 20)
  /eval             (empty — the eval harness lives in
                     packages/query-engine/eval/)
/docs             This document, threat model, API contract, deployment,
                  security, environment, contributing, audits
/infra            Dockerfiles, docker-compose (dev + prod overlay),
                  reverse-proxy example, .env.example
/sample-data      Sample SQLite DB + seed SQL + evaluation dataset
```

---

## 5. Key Design Principles Baked Into the Architecture

1. **Generation and execution are architecturally separate.** The LLM
   adapter never has execution capability. Only the API's execution
   endpoint, after independent validation, can talk to a real (or uploaded)
   database, and only through a read-only adapter path.
2. **Least data exposure to the model.** Schema retrieval trims to relevant
   tables/columns; sensitive columns (password, token, ssn, aadhaar, pan,
   salary, etc.) are excluded from LLM context by default and flagged in the
   UI. Row data is never sent to the model.
3. **Everything the model returns is untrusted input.** All generated
   queries pass through the sql-engine (or Mongo validator) AST-level
   allow-list before being shown as "validated," and are re-validated again
   server-side at execution time (never trust a query string round-tripped
   through the browser).
4. **No mandatory data.** Query Generator and Schema-Only modes are fully
   functional with zero file upload / zero DB connection.
5. **Ephemeral by default.** Uploaded files live in a per-session temp
   workspace, auto-deleted after a configurable TTL and on explicit session
   deletion; nothing is written to the Postgres metadata store except
   schema _structure_ and (opt-in) history.
6. **Dialect ≠ language.** The NL input language and the output-explanation
   language are independent of the target DB dialect; table/column names are
   never translated.
7. **Swappable persistence.** `MetadataStore` is an async interface with two
   implementations: `InMemoryMetadataStore` (dev default,
   `METADATA_STORE=memory`) and `PostgresMetadataStore`
   (`METADATA_STORE=postgres`, backed by `DATABASE_URL`; schema managed by
   versioned SQL migrations applied at boot). All call sites `await` the
   interface so either backend is transparent.
8. **Optional accounts, capability sessions.** Auth (`AUTH_ACCOUNTS_ENABLED`)
   adds register/login/logout/me with scrypt-hashed passwords and a signed
   httpOnly `qp_auth` cookie. Sessions remain UUID-addressed capability
   objects; the cookie only stamps `session.userId` at creation — it does
   not gate access to session resources.

---

## 6. Open Design Questions Resolved for Phase 1 (documented, not asked back)

- **Auth:** Guest sessions by default (signed, short-lived session tokens in
  an httpOnly cookie); optional account registration behind a feature flag
  so local-only deployments can disable it entirely, per spec §16.
- **Schema retrieval mechanism:** Start with a deterministic keyword/FTS-style
  match over table & column names + descriptions (Postgres `tsvector` or
  in-memory scoring for SQLite-backed sessions) rather than a vector DB
  dependency, to keep the stack lean; interface is designed so an embedding-based
  retriever can be swapped in later without changing callers.
- **MongoDB:** full pipeline shipped — strict allow-list validator (stages +
  query operators, dangerous-operator deny scan), `find()` and aggregation
  execution through the official driver, normalized document results, and a
  dedicated generation path producing `MongoFindSpec`/pipeline JSON (labeled
  "MongoDB Find Query" / "MongoDB Aggregation Pipeline" in the UI — never
  presented as SQL).
- **MySQL/Oracle/MSSQL:** live execution adapters implemented on `mysql2`,
  `oracledb` (thin mode), and `mssql` — pooled connections, read-only
  transaction enforcement, statement timeouts, row/byte caps, and sanitized
  error mapping. Live integration against real instances is covered by
  optional Docker-based integration tests; unit/contract coverage runs fully
  mocked.
