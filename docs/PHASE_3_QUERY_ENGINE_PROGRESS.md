# Phase 3 — Query Engine & API Integration Progress

Status: in progress. This document is updated as work lands, per the
continuation instructions. Nothing below describes aspirational/未-built
code — every "done" item has a passing test backing it.

## 1. Existing components confirmed before starting this pass

- `packages/shared`: `SUPPORTED_DIALECTS`, `SUPPORTED_LANGUAGES`, `AppMode`,
  `SchemaSnapshot`/`SchemaTable`/`SchemaColumn`, `GeneratedQueryResult`,
  `SemanticIR`, `SafetyReport`, `ExecutionResult`, `PrivacySettings` types
  in `src/types/index.ts`; Zod request schemas in `src/schemas/api.ts`;
  `SENSITIVE_COLUMN_PATTERNS` in `src/sensitive-columns.ts`. **Reused
  as-is** — no new/duplicate types created for concepts already defined
  here. `SemanticIR`'s intent union and field names in `types/index.ts`
  are the ones `packages/query-engine` builds against (note: the intent
  union there uses `top_n`/`bottom_n`/etc. as flat variants rather than
  the spec's example `"intent": "ranking"` shape — kept as-is since it's
  already the established contract other packages import; the mock
  provider's _output JSON_ still matches the spec's structured-response
  shape via `GeneratedQueryResult`, which is what actually crosses the
  wire).
- `packages/security`: `detectSensitiveColumns`/`isSensitiveColumnName`,
  `RateLimiter`, filename sanitizer, MIME verifier. Reused for schema
  retrieval's sensitive-column exclusion.
- `packages/database-adapters`: `SqliteAdapter` (schema extraction +
  read-only execution over `node:sqlite`), `validateMongoQuery`,
  `DatabaseAdapter` interface. Reused for the execute route.
- `apps/sql-engine`: `/internal/sql/validate`, `/internal/sql/format`,
  `/internal/sql/parse-ddl` — the sole safety-validation authority. The
  API calls this service rather than re-implementing any SQL parsing.
- `apps/api`: Fastify app with `config`, `postgres`, `request-id`,
  `error-handler` plugins already wired in `server.ts`; `AppError` +
  `ErrorCode` table in `src/lib/errors.ts`; `ok`/`fail` envelope helpers
  in `src/lib/response.ts`; `/health`, `/ready` routes. Reused directly —
  new routes follow the same plugin/error/envelope conventions.

## 2. Planned files

### packages/query-engine

- `src/types.ts` — package-local types not already in `@querypilot/shared`
  (LLM provider request/response, schema-slice shape for prompts).
- `src/semantic-ir.ts` — re-exports `SemanticIR` from `@querypilot/shared`
  plus small helpers (intent labels, validation).
- `src/semantic-ir-builder.ts` — keyword/pattern-based NL → `SemanticIR`
  extraction for en/hi/mr, grounded against the provided schema (never
  invents identifiers absent from the schema).
- `src/schema-retriever.ts` — trims a full `SchemaTable[]` down to the
  tables/columns relevant to a question + IR, excludes sensitive columns
  by default, keeps FK edges needed for joins.
- `src/prompt-builder.ts` — builds the payload a real LLM adapter would
  send (schema slice + IR + question + dialect + constraints). Also used
  by the mock provider to decide what it "saw," for testability.
- `src/llm-provider.ts` — `LLMProvider` interface + `GenerationRequest`/
  `GenerationResponse` types every adapter (mock now; Anthropic/OpenAI/
  Ollama later) implements.
- `src/mock-llm-provider.ts` — deterministic provider implementing common
  intents against the sample schema shape, in en/hi/mr, for sqlite/
  postgresql, returns `needs_clarification` for ambiguous input.
- `src/query-generator.ts` — orchestrates IR builder → schema retriever →
  provider → structured `GeneratedQueryResult` (dialect/query-type
  metadata only; does NOT call the sql-engine itself — that's the API
  route's job, keeping this package HTTP/network-free and unit-testable).
- `src/index.ts` — public exports.

### apps/api

- `src/db/migrations/0001_init.sql` — sessions, schema_snapshots,
  generated_queries, executions, settings tables (metadata only; no raw
  uploaded data).
- `src/db/migrate.ts` — trivial forward-only migration runner (documented
  as a Phase-3 simplification vs. a full migration framework).
- `src/services/session-service.ts`, `schema-service.ts`,
  `generation-service.ts`, `execution-service.ts`.
- `src/workspace/workspace-manager.ts` — per-session temp directory
  lifecycle for uploaded/imported SQLite files.
- `src/routes/sessions.ts`, `schema.ts`, `query.ts`.
- `src/server.ts` — updated to register the new routes/plugins.

### sample-data

- `sample-data/generate-demo-db.ts` — deterministic script building
  `sample-data/demo.sqlite` (departments/employees/orders, fictional data).
- `sample-data/demo.sqlite` — generated output, committed so tests don't
  depend on regenerating it, but reproducible via the script.

### tests

- `packages/query-engine/src/*.test.ts` — unit tests per module.
- `tests/integration/query-workflow.test.ts` — the end-to-end Fastify
  `.inject()`-based integration tests (Node/Fastify equivalent of the
  FastAPI-TestClient pattern requested — this repo's API is Node, not
  Python, so the Python-specific tooling note doesn't apply here; the
  equivalent black-box, no-real-HTTP-server approach is Fastify's
  `app.inject()`, used throughout).

## 3. Key decisions

1. **Postgres migrations are a single hand-rolled SQL file + a minimal
   runner**, not a full framework (e.g. node-pg-migrate). Documented as a
   Phase-3 simplification; revisit if/when multiple migrations accumulate.
2. **Sessions require Postgres to be reachable.** In the sandbox (no
   Docker daemon, no local Postgres server available), integration tests
   that need a live database are written against `pg-mem` (in-memory
   Postgres-compatible engine) rather than skipped, so they still run in
   CI/this sandbox and still exercise the real SQL the service issues.
   This is called out explicitly wherever used.
3. **The query-engine package never calls the sql-engine HTTP service
   directly.** It returns a candidate query + metadata; the API route is
   responsible for calling `/internal/sql/validate` afterward. This keeps
   query-engine a pure, fast-to-unit-test package with the mock provider,
   and matches docs/ARCHITECTURE.md's data-flow (LLM adapter has no
   execution capability).
4. **CSV/JSON import, MySQL/Oracle/MSSQL live execution, auth, and history
   endpoints remain out of scope for this pass** (already flagged as
   deferred in `docs/TODO.md`) — this pass focuses on completing the
   Query Generator / Schema-Only / Private Execution (SQLite) vertical
   slice end-to-end, per the explicit Phase 3 continuation scope.

## 4. Verification commands

```bash
# TypeScript
pnpm run build
pnpm run lint
pnpm run format:check
pnpm --filter=@querypilot/query-engine typecheck
pnpm --filter=@querypilot/api typecheck
pnpm run test:unit
pnpm run test:integration

# Python (sql-engine — unchanged by this pass, re-verified for regressions)
cd apps/sql-engine && .venv/bin/python -m pytest -q
cd apps/sql-engine && .venv/bin/ruff check .
cd apps/sql-engine && .venv/bin/mypy app --ignore-missing-imports
```

## 5. Risks

- `node:sqlite` is an experimental Node API; behavior is pinned to Node
  22.5+ as already documented in `docs/TODO.md`/package.json engines.
- The mock provider's NL understanding is intentionally simple
  (keyword/pattern-based) — it is a deterministic test double, not a
  quality benchmark for a real LLM. This is explicit in its module
  docstring so it's never mistaken for production-quality generation.
- Postgres-backed session tests use `pg-mem` as a substitute for a real
  Postgres server in this sandbox; `pg-mem` does not implement 100% of
  Postgres SQL, so schema DDL for the metadata store is kept
  deliberately simple (no advanced types/extensions) to stay compatible
  with both real Postgres and `pg-mem`.

## 6. Progress log

- [x] Repository inspected; existing interfaces catalogued above.
- [x] `packages/query-engine` implemented (all planned modules) + unit tests.
- [x] `apps/api` sessions/schema/query routes implemented.
- [x] Sample database + generator script added.
- [x] Integration tests added proving the full workflow.
- [x] Full quality-check pass (lint/format/typecheck/build/tests, ruff/mypy).
- [ ] Documentation updated (README, ARCHITECTURE, THREAT_MODEL,
      API_CONTRACT, new PRIVACY.md) — deferred; this pass prioritized
      implementation + the bug audit below per explicit request.

## 7. Bugs found and fixed during this pass

| Severity                      | Bug                                                                                                                                                                                                                                     | Fix                                                                                                                                                                                                                                                                                                           |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Critical                      | `salary` (and other sensitive-pattern columns) were excluded from LLM context by default with **no API-level way to ever approve them** — the product's own canonical demo question ("top 10 employees by salary") could never succeed. | Added `approvedSensitiveColumns` to `generateQueryRequestSchema`/`followUpQueryRequestSchema` (packages/shared), wired through both routes in `apps/api/src/routes/query.ts`, added integration tests proving both the default-exclusion and approval-override paths.                                         |
| Medium                        | `session.expiresAt`/`retentionDeadline` was computed and shown to the user but **never checked by any route** — a session never actually expired.                                                                                       | Added `apps/api/src/lib/session-guard.ts` (`requireActiveSession`, `requireSchemaSnapshot`), used consistently by `sessions.ts`, `schema.ts`, and `query.ts` (replacing three separate ad-hoc/inconsistent inline checks). Added `apps/api/src/routes/session-expiry.test.ts` proving expiry is now enforced. |
| Low                           | `SessionRecord.workspaceDir` was set to a full file path instead of a directory, contradicting its own doc comment.                                                                                                                     | Fixed in `schema.ts` upload handler (`path.dirname(filePath)`).                                                                                                                                                                                                                                               |
| Low (investigated, not a bug) | Suspected `@fastify/multipart` field-ordering fragility (fields declared after the file part).                                                                                                                                          | Empirically tested directly against the installed version — fields are correctly visible regardless of order. Not a real issue.                                                                                                                                                                               |
| Low (accepted tradeoff)       | Session/schema IDs appear in URL paths, more log/proxy-exposure-prone than a header/cookie-only credential.                                                                                                                             | Left as-is: matches conventional REST addressing and the already-documented API_CONTRACT.md; a bigger auth-model change than appropriate to make unilaterally.                                                                                                                                                |
| Low (accepted)                | `GET /api/sessions/:id` for a session that never existed returns `401 SESSION_EXPIRED` rather than `404 NOT_FOUND`.                                                                                                                     | Left as-is — cosmetic error-code precision, not functional/security impact.                                                                                                                                                                                                                                   |
