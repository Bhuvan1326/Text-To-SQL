# QueryPilot — Architecture Document

**Status:** Phase 1 planning artifact. No application code has been written yet.
**Repo state at inspection time:** Empty workspace, no existing code, no uploads. Building from scratch.

---

## 1. Product Summary

QueryPilot is a privacy-first, multilingual natural-language-to-database-query
assistant. Users can generate database queries from plain-language requests
(English, Hindi, Marathi) for SQL dialects (SQLite, PostgreSQL now; MySQL,
Oracle, SQL Server, MongoDB scaffolded) with or without ever connecting a real
database. Query _generation_ never requires data. Query _execution_ is
strictly opt-in, read-only, validated, and sandboxed.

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
| Local uploaded DB        | SQLite (isolated temp workspace per session)                                                                                            | Matches spec; SQLite is the only DB we execute directly against in-process (via a read-only connection); Postgres "connections" in Private Execution Mode use a user-supplied read-only credential.                                                                                                                                                                                                                                        |
| LLM provider layer       | Provider-agnostic interface (`packages/query-engine/llm`) with adapters: Anthropic, OpenAI-compatible, Ollama (local), Mock (tests/dev) | Spec requirement; keeps provider code isolated and swappable via config, no code changes.                                                                                                                                                                                                                                                                                                                                                  |
| Editor                   | Monaco Editor                                                                                                                           | Reliable, accessible, supports SQL syntax highlighting and read-only/editable modes.                                                                                                                                                                                                                                                                                                                                                       |
| Charts                   | Plotly.js (via `react-plotly.js`)                                                                                                       | Handles bar/line/pie with PNG export out of the box.                                                                                                                                                                                                                                                                                                                                                                                       |
| Testing                  | Vitest (unit/integration, TS), Pytest (sql-engine service), Playwright (E2E)                                                            | Matches spec; Vitest is faster than Jest and has native ESM/TS support.                                                                                                                                                                                                                                                                                                                                                                    |
| Containerization         | Docker + docker-compose                                                                                                                 | `web`, `api`, `sql-engine`, `postgres` services.                                                                                                                                                                                                                                                                                                                                                                                           |
| API docs                 | OpenAPI 3.1, generated from Fastify + Zod schemas via `@fastify/swagger`                                                                | Single source of truth for request/response typing shared with the frontend.                                                                                                                                                                                                                                                                                                                                                               |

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
                     │ (TS, in api)    │  │                 │ │  (adapter stubs)     │
                     └─────────────────┘  └─────────────────┘ │ MongoDB (query only) │
                                                                └──────────┬───────────┘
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

1. Browser → `POST /api/schema/upload` (or `/parse`) → API stores a **schema
   snapshot** (structure only) tied to the session; uploaded file goes to an
   isolated temp workspace, never the Postgres metadata DB.
2. Browser → `POST /api/query/generate` with NL question + session id.
3. API's **schema retrieval** step selects only the relevant tables/columns
   (embedding or keyword-based retrieval over the schema snapshot — no full
   schema dump for large schemas) and redacts sensitive columns.
4. API calls the **LLM adapter** with: minimal schema slice, NL question,
   dialect, output language. Receives structured JSON (query + explanation +
   assumptions + confidence + clarification flag).
5. API sends the raw SQL to **sql-engine** for AST parse + dialect
   validation + safety checks (SELECT-only, single statement, known
   identifiers only, row limit injected).
6. Validated, formatted query + explanation returned to browser. **Nothing
   executes yet.**
7. User reviews and clicks "Execute" → explicit confirmation dialog →
   `POST /api/query/execute`.
8. API re-validates (never trusts client-held query string), executes via the
   relevant read-only adapter against the isolated temp SQLite copy (or
   read-only Postgres connection), enforcing timeout/row-limit/rate-limit.
9. Results (rows + metadata, never raw file) returned, paginated; chart
   suggestion computed server-side; CSV export generated on demand.

---

## 4. Monorepo Layout (see also `FILE_TREE.md`)

```
/apps
  /web            React/TS/Tailwind SPA
  /api            Node/TS/Fastify REST API (orchestration, auth, sessions)
  /sql-engine     Python/FastAPI micro-service wrapping SQLGlot (internal only)
/packages
  /shared         Shared TS types, Zod schemas, i18n strings, structured-response contract
  /query-engine   LLM provider adapters, prompt builder, semantic IR builder, response repair
  /database-adapters   Per-dialect connectors (SQLite, PostgreSQL, MySQL*, Oracle*, MSSQL*, MongoDB)
  /security       SQL/Mongo validators (TS side), sensitive-column detector, rate limiter, sanitizers
  /ui             Shared React component library (design tokens, primitives)
/tests
  /unit
  /integration
  /e2e
/docs             This document, threat model, API contract, privacy doc, deployment guide
/infra            Dockerfiles, docker-compose, reverse-proxy example, migration scripts
/sample-data      Sample SQLite DB + seed SQL + evaluation dataset

  * = adapter interface + config present, execution support marked "not yet enabled" in UI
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
- **MongoDB scope for v1:** adapter + validator + prompt template exist and
  are tested against the evaluation dataset for query _generation_; live
  execution against a connected MongoDB instance is deferred and clearly
  marked as such in the UI (read-only find/aggregate execution is
  straightforward to add later using the same validate→execute pipeline, but
  is out of scope for the initial hardening pass so it isn't shipped
  half-tested).
- **MySQL/Oracle/MSSQL scope for v1:** adapter interfaces + dialect config +
  SQLGlot-based generation/validation are implemented and tested for
  generation; live execution adapters are stubbed with a clear
  `NotImplementedError`-style response and disabled in the UI until a
  connection driver and test matrix are added.
