# QueryPilot — TODO / Feature Checklist

Legend: `[ ]` not started · `[~]` in progress · `[x]` done

This file is updated after every phase. Phase 1 (planning) is complete as of
this commit; nothing below Phase 1 has been implemented yet.

---

## Phase 1 — Planning

- [x] Inspect repository (empty workspace confirmed, greenfield build)
- [x] Architecture document (`docs/ARCHITECTURE.md`)
- [x] Architecture diagram (included in ARCHITECTURE.md §3)
- [x] Database schema design (metadata store — see ARCHITECTURE.md + expand in Phase 2 migrations)
- [x] API contract (`docs/API_CONTRACT.md`)
- [x] Threat model (`docs/THREAT_MODEL.md`)
- [x] Feature checklist (this file)
- [x] TEST_PLAN.md
- [x] Initial file tree (`docs/FILE_TREE.md`)

## Phase 2 — Foundation

- [x] Scaffold monorepo (`/apps`, `/packages`, `/tests`, `/docs`, `/infra`, `/sample-data`)
- [x] Configure TypeScript project references across apps/packages (verified: `tsc --noEmit` passes in every app/package)
- [x] Configure ESLint + Prettier (flat config at root; verified: `pnpm lint` and `pnpm format:check` both clean)
- [x] Configure environment variables (`infra/.env.example` + Zod-validated loader in `apps/api/src/env.ts`)
- [x] Configure Docker (Dockerfiles for web/api/sql-engine + `docker-compose.yml` + `docker-compose.prod.yml` + reverse-proxy example; YAML schema-validated)
- [x] Add health/readiness endpoints (`/api/health`, `/api/ready` in apps/api; `/health` in apps/sql-engine)
- [x] Add initial test runner setup (Vitest at root for TS — verified passing; Pytest for sql-engine — verified passing; `ruff check` clean)

> Note: this sandbox has no Docker daemon, so `docker compose up --build`
> itself could not be executed here. The Dockerfiles and compose YAML were
> reviewed manually and the YAML was schema-validated; a full
> `docker compose up --build` run is scheduled as the first verification
> step of Phase 7, and should also be spot-checked early in Phase 3 once
> real routes exist to smoke-test.

## Phase 3 — Backend

- [ ] Sessions (create/get/delete, temp workspace lifecycle)
- [ ] Schema parsing (DDL text, manual entry)
- [ ] SQLite upload handling (isolated temp workspace, read-only open)
- [ ] CSV import → temp SQLite, type inference, normalization, approval flow
- [ ] JSON import → temp SQLite (only when safely tabular)
- [ ] Schema-only mode enforcement (no row access path exists in this mode)
- [ ] Schema retrieval/trimming for large schemas (keyword/FTS-based)
- [ ] Sensitive-column detector
- [ ] LLM provider abstraction (interface + Mock provider first)
- [ ] Anthropic adapter
- [ ] OpenAI-compatible adapter
- [ ] Ollama (local) adapter
- [ ] Structured response contract + JSON repair step
- [ ] Semantic intermediate representation builder
- [ ] Prompt construction (schema slice + IR + safety constraints)
- [ ] sql-engine service (SQLGlot: parse/validate/format) — SQLite, PostgreSQL first
- [ ] sql-engine: MySQL, Oracle dialect support (generation-only)
- [ ] MSSQL dialect config (generation-only)
- [ ] MongoDB query/pipeline generator + custom read-only validator
- [ ] Query validation pipeline (AST allow-list, identifier authorization, statement-count check)
- [x] Safe execution service — SQLite adapter + live remote adapters (PostgreSQL, MySQL, Oracle, SQL Server read-only transactions; MongoDB find/aggregate) behind a session-scoped connection manager (`apps/api/src/connections`)
- [ ] Row limit / timeout / result-size enforcement
- [ ] Rate limiting middleware
- [ ] Cancellation support for in-flight executions
- [ ] Result formatting + chart-suggestion logic
- [ ] Follow-up query endpoint (IR-seeded full regeneration)
- [ ] History endpoints (opt-in persistence only)
- [ ] Settings endpoints (privacy + app)
- [ ] Audit logging (safe fields only)
- [ ] CSV export endpoint

## Phase 4 — Frontend

- [ ] App shell / routing / theme (light+dark)
- [ ] Landing page
- [ ] Workspace layout
- [ ] Mode selector (Generator / Schema-Only / Private Execution)
- [ ] Dialect selector
- [ ] Input/output language selectors
- [ ] Upload panel (SQLite/CSV/SQL file, drag-drop, progress, errors)
- [ ] Schema editor (manual entry + DDL paste)
- [ ] Schema explorer (tables/columns/keys/indexes browser)
- [ ] NL query editor
- [ ] Generate button + loading state
- [ ] Clarification dialog
- [ ] Query result panel (generated + formatted query, explanation, tables/columns used, assumptions)
- [ ] Monaco-based SQL editor (syntax highlighting, edit mode, live validate)
- [ ] Safety validation indicator (clear pass/fail + reasons)
- [ ] Execution confirmation dialog (Private Execution Mode only)
- [ ] Result table (pagination, column types, row count, execution time, truncation notice)
- [ ] Chart panel (Plotly: bar/line/pie, table-only fallback)
- [ ] Copy/download query, export CSV, download chart PNG
- [ ] Query history panel
- [ ] Privacy settings panel (visible, always-current state of what's sent where)
- [ ] Application settings panel (theme, default dialect, provider config visibility)
- [ ] Error and empty states (per §17 error cases)
- [ ] Toast notifications
- [ ] Accessibility pass (keyboard nav, ARIA labels) — tracked again in Phase 6

## Phase 5 — Multilingual

- [ ] English, Hindi, Marathi UI label sets
- [ ] Input-language detection/selection wired to prompt construction
- [ ] Output-language-aware explanation generation
- [ ] Multilingual evaluation dataset entries (English/Hindi/Marathi, ≥30 total across dataset)
- [ ] Multilingual test cases (unit + eval harness)

## Phase 6 — Hardening

- [ ] Full security control pass (Threat Model T1–T19 mitigations implemented + tested)
- [ ] Rate limiting tuned per endpoint
- [ ] File limits enforced end-to-end (size, row count, file count, MIME/magic-byte)
- [ ] Session deletion fully purges temp workspace + opt-in history
- [ ] Audit events for all generate/validate/execute/reject actions
- [ ] Accessibility audit (axe or equivalent) + fixes
- [ ] Error handling audit against §17 case list
- [ ] Security test suite (SQL injection, prompt injection, malicious files, path traversal, unauthorized access, multi-statement, destructive SQL, credential exposure, oversized uploads, excessive result sets)

## Phase 7 — Verification

- [ ] Format check (Prettier/Black)
- [ ] Lint check (ESLint/Ruff)
- [ ] Type check (tsc --noEmit, mypy for sql-engine)
- [ ] Unit tests green
- [ ] Integration tests green
- [ ] E2E tests green (Playwright)
- [ ] All services build
- [ ] `docker compose up --build` verified clean
- [ ] Manual verification of all critical workflows (spec §25 success criteria)

## Phase 8 — Documentation

- [ ] README.md (setup, quickstart, docker commands)
- [ ] Architecture doc finalized/cross-linked
- [ ] API docs (OpenAPI served + human doc)
- [ ] Threat model finalized/cross-linked
- [ ] Privacy documentation (user-facing)
- [ ] Deployment instructions (local, docker, production template)
- [ ] Troubleshooting guide
- [ ] Demo/screenshot instructions

---

## Explicitly deferred / stubbed for v1 (tracked, not hidden)

- [x] ~~Live execution against MySQL / Oracle / SQL Server / MongoDB~~ — implemented via session-scoped remote adapters; live integration verified against Dockerized test services where available (Oracle covered by mocked/contract tests + optional real-instance suite)
- [x] ~~Schema-optional, database-independent query generation~~ — implemented: `schemaId` optional on generate/validate; schema-free IR inference with marked identifiers + unverified warnings; dialect selector ungated; schema persists across dialect switches and disconnects; syntax-only vs schema-verified validation distinguished via `schemaContext`/`identifierScope`; MongoDB find/aggregate generation without a collection schema
- [ ] Full SSO/OAuth (guest sessions + optional basic account auth only)
- [ ] Vector-embedding-based schema retrieval (keyword/FTS-based retrieval first; interface allows later swap)

---

## Phase 9–14 — not tracked here

This checklist was not maintained during Phases 9–14. For current-state
coverage see `docs/TEST_PLAN.md`, `docs/ARCHITECTURE.md`, and the per-phase
reports under `docs/`.

## Phase 15 — Execution evaluation hardening

- [x] Multi-dialect execution eval harness (sqlite / postgres / mysql / mongodb)
- [x] 152-case eval dataset across 58 categories, seeded fixtures per dialect
- [x] Deterministic ordering fixes (NULL-placement keys, PK tiebreaks)
- [x] Exec accuracy: 424/424 (100%) across sqlite/pg/mysql/mongo
- [x] Structural eval: 72/72 (100%)
- [x] `docs/PHASE_15_EXEC_EVAL.md` report

## Phase 16 — Cross-dialect compatibility

- [x] `DIALECT_CAPABILITIES` matrix + helpers in `packages/shared`
- [x] Oracle `MINUS`, MySQL INTERSECT/EXCEPT version notes, set-op tail stripping
- [x] Per-dialect emission tests (21) + result-normalizer tests (23)
- [x] `docs/DIALECT_COMPATIBILITY.md`

## Phase 17 — Advanced query support

- [x] CTEs (top-N-per-group, above/below group-average, first/last-per-group)
- [x] Window functions extended (NTILE, FIRST/LAST_VALUE, PERCENT_RANK, CUME_DIST, LAG/LEAD offset, sliding frames)
- [x] Analytical expressions (%-of-total, diff-from-previous, running share)
- [x] Mongo degradation (warns + strips unsupported IR fields)
- [x] 17 feature tests; 320/320 unit, 424/424 exec, 72/72 structural

## Phase 18 — Security / privacy / performance audit

- [x] `docs/SECURITY_AUDIT.md` + `docs/THREAT_MODEL.md` verification
- [x] Identifier/literal escaping hardening in SQL emission + prompt sanitization
- [x] `sql-guard.ts` (read-only enforcement) + transport security tests
- [x] Dependency upgrades → 0 critical/high audit findings remaining
- [x] Configurable `TRUST_PROXY`, explicit `API_BODY_LIMIT_BYTES`, connection-race fix

## Phase 19 — Production readiness

- [x] Async `MetadataStore` interface + `PostgresMetadataStore` + SQL migrations
- [x] Account auth (register/login/logout/me, scrypt, signed cookie, session `userId`)
- [x] `METADATA_STORE` env selection; migrations ship in Docker image (`copy-migrations` build step)
- [x] Prod compose overlay verified end-to-end (build, boot, migrate, auth, persistence)
- [x] `/health` + `/ready` (store-aware dependency checks)
- [x] Docs: `ENVIRONMENT.md`, `DEPLOYMENT.md`, `SECURITY.md`, `CONTRIBUTING.md`; README/API_CONTRACT/ARCHITECTURE/TEST_PLAN updated
- [x] CI pipeline `.github/workflows/ci.yml` (checks, python, integration, docker, security, migrations)
- [x] Production acceptance suite: 16 tests covering the 20-step checklist
- [x] Final regression: 347/347 unit, 54/54 integration, lint/typecheck/format clean
