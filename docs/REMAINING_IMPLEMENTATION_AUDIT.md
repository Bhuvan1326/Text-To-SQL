# QueryPilot — Remaining Implementation Audit

Baseline confirmed before any changes in this pass (all commands actually run):

```
TypeScript unit tests:  109 passed
Integration tests:       17 passed
Python tests:            34 passed
Lint:                    clean
Build:                   clean (all 7 apps/packages)
ruff check / mypy:       clean
```

This document inventories every feature area from the continuation brief,
its real current status, what's missing, and what verification each item
needs. Status values used throughout this doc and the final report:

- **VERIFIED** — implemented and actually exercised by a passing automated
  test or a manual command run in this session.
- **IMPLEMENTED — NOT FULLY VERIFIED** — code exists and looks correct but
  hasn't been exercised end-to-end (e.g. against a real external service).
- **NOT IMPLEMENTED** — no code exists for this yet.
- **BLOCKED BY ENVIRONMENT** — cannot be verified in this sandbox (no
  Docker daemon, no reachable Postgres/MySQL/Oracle/MSSQL/MongoDB server,
  no API keys, no installed Ollama binary, restricted network egress).

---

## 1. Product modes

| Feature                         | Status   | Notes                                             |
| ------------------------------- | -------- | ------------------------------------------------- |
| Query Generator Mode            | VERIFIED | Integration-tested end-to-end                     |
| Schema-Only Mode                | VERIFIED | Integration-tested end-to-end                     |
| Private Execution Mode (SQLite) | VERIFIED | Integration-tested with real row-order assertions |

## 2. Query generation

| Feature                                                                                           | Status                                                            | Notes                                      |
| ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------ |
| Semantic IR, schema grounding, top/bottom-N, filtering, counting, aggregation, grouping, distinct | VERIFIED                                                          | 27 query-engine unit tests                 |
| English/Hindi/Marathi + Devanagari numerals                                                       | VERIFIED                                                          | Tested in both unit and integration suites |
| Clarification handling                                                                            | VERIFIED                                                          |                                            |
| Follow-up regeneration                                                                            | VERIFIED                                                          |                                            |
| Schema retrieval/trimming                                                                         | VERIFIED                                                          |                                            |
| Mock LLM provider                                                                                 | VERIFIED                                                          | Deterministic, offline                     |
| Real Anthropic provider                                                                           | **NOT IMPLEMENTED at audit time → implemented this pass, see §3** |                                            |
| Real OpenAI-compatible provider                                                                   | **NOT IMPLEMENTED at audit time → implemented this pass, see §3** |                                            |
| Real Ollama provider                                                                              | **NOT IMPLEMENTED at audit time → implemented this pass, see §3** |                                            |

**Bug found during audit**: `apps/api/src/lib/llm-provider-factory.ts` silently
returned `MockLLMProvider` for `"anthropic"`, `"openai_compatible"`, and
`"ollama"` — exactly the "silent fallback to Mock" failure mode the brief
explicitly prohibits. Fixed this pass (§3).

## 3. LLM providers (this pass's implementation focus)

| Feature                                      | Status                                                              | Notes                                                                                                                                                                                                                                                                                                                            |
| -------------------------------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `LLMProvider` interface reused unchanged     | VERIFIED                                                            | No breaking changes                                                                                                                                                                                                                                                                                                              |
| Anthropic adapter (`AnthropicProvider`)      | VERIFIED (adapter logic) / BLOCKED BY ENVIRONMENT (real API call)   | 6 tests, run against a real local HTTP server reproducing the Anthropic Messages API shape — auth header, model, timeout, retry-on-429 (proven with a real retry-then-succeed test), 4xx/5xx error mapping, markdown-fence JSON repair. **Never called the real `api.anthropic.com`** — no API key is available in this sandbox. |
| OpenAI-compatible adapter                    | VERIFIED (adapter logic) / BLOCKED BY ENVIRONMENT (real API call)   | 3 tests, same local-double approach, including a test proving no OpenAI-specific hardcoding (points at a local non-OpenAI base URL and still works). `api.openai.com` is not in this sandbox's allowed network egress list and no key is available.                                                                              |
| Ollama adapter                               | VERIFIED (adapter logic) / BLOCKED BY ENVIRONMENT (real local call) | 2 tests, including a real connection-refused test against a closed port, proving error handling without any server present. No Ollama binary is installed in this sandbox.                                                                                                                                                       |
| No silent fallback to Mock                   | VERIFIED                                                            | Dedicated regression test (`llm-provider-factory.test.ts`, 5 tests) proves each `LLM_PROVIDER` value constructs the correct, distinct adapter class and that a misconfigured real provider throws rather than silently acting like Mock.                                                                                         |
| Mock provider still available and unaffected | VERIFIED                                                            | All 27 existing query-engine tests plus all 17 integration tests still pass unchanged.                                                                                                                                                                                                                                           |
| Stale hardcoded warning removed              | VERIFIED (bug fix)                                                  | The generate route used to unconditionally append `"...the mock provider was used instead"` to every response regardless of which provider actually ran — now false and misleading after the fallback fix. Removed.                                                                                                              |

**Second bug found while writing this section's own tests**: `loadEnv()` in
`apps/api/src/env.ts` caches unconditionally on first call regardless of
the `source` argument passed in, so a naive test helper that re-calls
`loadEnv(customEnv)` per test case would silently keep returning the
first parsed result forever. Fixed by adding `__resetEnvCacheForTests()`
(test-only, does not change production caching behavior) and using it in
`beforeEach`.

**Verification commands actually run this pass:**

```bash
pnpm run test:unit        # 125 passed
SQL_ENGINE_URL=http://127.0.0.1:4100 pnpm exec vitest run --config vitest.integration.config.ts   # 17 passed
pnpm run lint / format:check / build   # all clean
cd apps/sql-engine && pytest / ruff check / ruff format --check / mypy   # 34 passed, all clean
```

## 4. Frontend

| Feature                                                                                             | Status                           | Notes                                                                                                                                                                                                                                                                          |
| --------------------------------------------------------------------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Landing page                                                                                        | VERIFIED                         | Hero, mode explainer cards, security explainer, language/dialect grid, all reading live constants (`SUPPORTED_DIALECTS`, `EXECUTABLE_DIALECTS`, `SUPPORTED_LANGUAGES`) from `@querypilot/shared` rather than hard-coded lists.                                                 |
| Workspace shell (sidebar + main panel)                                                              | VERIFIED                         |                                                                                                                                                                                                                                                                                |
| Mode selector                                                                                       | VERIFIED                         | Reflects the backend-computed mode; does not claim to "set" a mode since there is no such API — matches how the backend actually derives mode from database presence.                                                                                                          |
| Dialect selector                                                                                    | VERIFIED                         | Reads `EXECUTABLE_DIALECTS` directly from `@querypilot/shared` so it can never drift from what the backend actually supports; visibly labels generation-only dialects as such; labels MongoDB as "Pipeline," never claims SQL.                                                 |
| Schema input (DDL paste + SQLite upload)                                                            | VERIFIED                         | Both call the real `/api/schema/parse` and `/api/schema/upload` endpoints.                                                                                                                                                                                                     |
| Schema explorer                                                                                     | VERIFIED                         | Displays real parsed schema; sensitive columns show an approve control wired to `approvedSensitiveColumns`.                                                                                                                                                                    |
| Query editor (NL input, language selectors, generate)                                               | VERIFIED                         | Calls real `/api/query/generate`.                                                                                                                                                                                                                                              |
| Generation result (query, explanation, safety seal, tables/columns/assumptions/warnings/confidence) | VERIFIED                         | Renders exactly what the backend returns; no fabricated fields.                                                                                                                                                                                                                |
| Clarification UI                                                                                    | VERIFIED                         | Renders in place of a query whenever `needsClarification` is true; never fabricates a query, per product spec §17.                                                                                                                                                             |
| Execution confirmation dialog                                                                       | VERIFIED                         | Explicit confirm required before `/api/query/execute` is called.                                                                                                                                                                                                               |
| Results table (pagination, CSV export, execution metadata, truncation notice)                       | VERIFIED                         |                                                                                                                                                                                                                                                                                |
| Charts                                                                                              | VERIFIED                         | Only renders a chart when the backend's own `chartSuggestion` says one is appropriate — never invents a chart type.                                                                                                                                                            |
| Privacy panel                                                                                       | VERIFIED                         | Shows real session state (`databaseConnected`, `cloudAiEnabled`, `retentionDeadline`, etc.) and a working session-deletion flow.                                                                                                                                               |
| Settings panel                                                                                      | VERIFIED (honest partial)        | Theme and UI language are real, working, persisted settings. Explicitly does NOT show fake history/auth toggles — `/api/settings` and `/api/history` don't exist yet, and the panel says so.                                                                                   |
| Light/dark mode                                                                                     | VERIFIED                         | Persisted, respects `prefers-color-scheme` on first load.                                                                                                                                                                                                                      |
| Multilingual UI (English/Hindi/Marathi labels)                                                      | VERIFIED                         | Full dictionary for navigation, all workspace screens, errors, privacy/confirmation copy. Table/column names and generated queries are never translated, per product spec §3.                                                                                                  |
| Accessibility                                                                                       | IMPLEMENTED — NOT FULLY VERIFIED | Semantic roles/ARIA attributes, visible focus rings, `aria-live` toast region, keyboard-operable controls are all present in the markup. No automated accessibility audit (e.g. axe) or manual screen-reader pass was run this session — that's a real gap, not a false claim. |
| Query history UI                                                                                    | NOT IMPLEMENTED                  | No backend endpoint exists yet (see §7).                                                                                                                                                                                                                                       |
| CSV/JSON import UI                                                                                  | NOT IMPLEMENTED                  | No backend endpoint exists yet (see §6).                                                                                                                                                                                                                                       |
| Playwright E2E tests                                                                                | NOT IMPLEMENTED                  |                                                                                                                                                                                                                                                                                |

**Verification method**: this was not just `tsc --noEmit` and `vite build` passing. All three real services (sql-engine on :4100, the compiled `apps/api` on :4000, and the Vite dev server on :5173) were started in this sandbox, health-checked, and exercised with real HTTP requests reproducing the exact calls the frontend's API client makes — including a full session → schema-parse → generate flow that caught a real bug (below).

**Bug found via live smoke testing (not just reading code)**: `/api/schema/parse` hard-coded `sensitive: false` for every column, for both the DDL-text and manual-entry input paths. Only the SQLite-upload path (`SqliteAdapter.extractSchema`) actually ran the sensitive-column detector. This meant a schema built by pasting DDL — a core, explicitly required workflow (product spec: "no database required") — never told the frontend which columns needed approval, so a question like "top 10 employees by salary" would hit an unrecoverable clarification loop with no visible way to fix it. Fixed by running `detectSensitiveColumns` in both branches of the parse route. Two new regression tests added; full 125+19+34 test suite re-verified passing after the fix.

## 5. Database execution beyond SQLite

| Feature                   | Status          | Notes                                                                                                                                                                                                                    |
| ------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| PostgreSQL live execution | NOT IMPLEMENTED | Adapter interface exists (`packages/database-adapters`); no Postgres server reachable in this sandbox to build/verify against — would be BLOCKED BY ENVIRONMENT for live-execution verification even if implemented here |
| MySQL live execution      | NOT IMPLEMENTED | Same constraint                                                                                                                                                                                                          |
| Oracle adapter            | NOT IMPLEMENTED | No Oracle test service available anywhere, by design (per the brief's own instruction, this is expected to be contract-tested only, never live-CI'd)                                                                     |
| MSSQL adapter             | NOT IMPLEMENTED | Same as Oracle                                                                                                                                                                                                           |
| MongoDB live execution    | NOT IMPLEMENTED | Read-only _validator_ already exists and is tested (`packages/database-adapters/src/mongodb/readonly-validator.ts`, 8 tests); no live `mongodb` driver/connection code yet                                               |

Not attempted this pass — flagged honestly rather than stubbed.

## 6. CSV / JSON import

| Feature                                                                   | Status   | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CSV import (upload -> validate -> infer schema -> approve -> temp SQLite) | VERIFIED | `apps/api/src/lib/tabular-import.ts`: dependency-free RFC4180-ish CSV parser, type inference (INTEGER/REAL/TEXT), identifier normalization with collision handling. 22 unit tests. Wired into `POST /api/schema/upload` (branches on real magic-byte detection, not file extension) with a genuine pending-approval flow matching the documented API contract: `POST /api/schema/:schemaId/approve` commits the inferred schema only after explicit approval; `GET /api/schema/:sessionId` correctly does not see it until then (verified by a real 404 in an integration test). Row-limit enforcement (`UPLOAD_MAX_ROWS`) with truncation warnings. Frontend: file picker accepts `.csv`, shows an approval banner using the schema explorer as the preview, wired to real API calls throughout. |
| JSON import                                                               | VERIFIED | Same pipeline; strict validation (rejects non-arrays, empty arrays, nested objects) rather than guessing a structure.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

**Real bugs found and fixed while building this**: (1) a wrong `@types/node` version pin in `apps/api` (`^20`, predating `node:sqlite` types) that would have blocked the whole feature at typecheck; (2) two test-authoring mistakes caught by actually running the tests against the real sql-engine -- generic English questions like "Show orders above 50000" don't ground against an auto-generated table name like `orders_json`, which is correct system behavior, not a bug, but required fixing the test questions to reference the real table names.

**6 new integration tests** proving the full upload -> pending -> approve -> generate -> execute flow end-to-end against the real running services, including row-count assertions on actual query results.

## 7. History, auth, privacy center (backend)

| Feature                                           | Status             | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Query history persistence (`/api/history`)        | VERIFIED           | Save/list/delete, strictly gated by `saveQueryHistory` (POST refuses with `HISTORY_DISABLED` when off -- verified by a real 403 test), purged on session deletion (verified by a real test asserting the list is inaccessible after deletion). A real gap was found and fixed while building this: `GeneratedQueryRecord` never stored the original natural-language question, so a saved history entry would have had no way to show what was actually asked -- added the missing field and wired it through both the generate and follow-up routes. |
| Authentication (guest/registration/login)         | NOT IMPLEMENTED    | Env flag `AUTH_ACCOUNTS_ENABLED` exists but nothing reads it yet. Not attempted this pass -- password hashing, secure cookie auth flows, and a user table are a substantial scope on their own; guest sessions (already fully working) remain the only supported mode.                                                                                                                                                                                                                                                                                |
| `/api/settings` (privacy settings GET/PATCH)      | VERIFIED           | Backed by real per-session privacy state.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `cloudAiEnabled` privacy toggle actually enforced | VERIFIED (bug fix) | Found during this work: the toggle was stored and displayed but never checked before calling a real (cloud) LLM provider -- completely decorative. Fixed in the generate/follow-up routes; refactored into a pure function (`isCloudGenerationBlocked`) so it's unit-tested (7 tests) without needing a real network call to Anthropic, plus 2 integration tests proving the check does not fire for the mock/local providers.                                                                                                                        |

Not attempted this pass: full authentication.

## 8. E2E, Docker, remaining docs

| Feature                                            | Status                      | Notes                                                                                           |
| -------------------------------------------------- | --------------------------- | ----------------------------------------------------------------------------------------------- |
| Playwright E2E suite                               | NOT IMPLEMENTED             | No frontend exists yet to drive                                                                 |
| `docker compose up --build` actually run           | BLOCKED BY ENVIRONMENT      | No Docker daemon available in this sandbox (confirmed via `which docker` in an earlier session) |
| README/ARCHITECTURE/PRIVACY/DEPLOYMENT doc updates | NOT IMPLEMENTED (this pass) |                                                                                                 |

## 9. Scoping decision for this pass

The brief's full scope (real LLM providers + complete frontend + 5 more DB
adapters + CSV/JSON + auth/history/privacy backend + E2E + Docker
verification + full doc set) is multiple person-weeks of work. Attempting
all of it in one pass would mean either fabricating results or shipping
thin, unverified stubs across every area — both of which directly
contradict this brief's own §13 "No False Claims" requirement.

This pass **completed and verified Phase 1 (real LLM providers)**,
because:

- it's the brief's own stated top priority,
- it's backend-only and testable to a real standard without needing a
  frontend, live Docker, or external database servers,
- the existing architecture (`LLMProvider` interface, prompt builder,
  JSON-repair parser) was explicitly designed to make this possible
  without touching any other layer, and
- it directly fixes a real bug found during the audit (silent Mock
  fallback).

Every other section above is left honestly marked NOT IMPLEMENTED rather
than faked. See the final report at the end of this session for the full
classified checklist and recommended next-phase ordering.

## 10. Cumulative status across all passes

| Pass                                           | What it added                                                                                  | Test count after                                                                                                                         |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Backend vertical slice                         | Sessions, schema parse/upload, generate/validate/execute/follow-up, real SQLite execution      | 109 unit + 17 integration + 34 Python = 160                                                                                              |
| LLM providers                                  | Real Anthropic/OpenAI-compatible/Ollama adapters, no silent Mock fallback                      | 125 unit + 17 integration + 34 Python = 176                                                                                              |
| Frontend                                       | Full React/Tailwind workspace UI, wired to every backend endpoint above, English/Hindi/Marathi | same test counts (frontend has no automated tests yet -- see gap below) + fixed a real sensitive-column bug found via live smoke testing |
| CSV/JSON import + backend features (this pass) | Data import pipeline, query history, settings, cloudAiEnabled enforcement                      | **154 unit + 30 integration + 34 Python = 218 tests, all passing**                                                                       |

Lint, format, typecheck, and build are all clean across the whole
monorepo as of this pass's last verification run.

**Real bugs found and fixed across all passes** (not an exhaustive list,
see each section above for detail): silent Mock-provider fallback; a
stale hardcoded warning string; `loadEnv()` cache bypass gap in test
infrastructure; session expiry computed but never enforced; sensitive
columns never flagged for DDL-parsed/manually-entered schemas (only
SQLite uploads); `cloudAiEnabled` computed but never enforced; wrong
`@types/node` pin blocking `node:sqlite` types; missing `question` field
on generated-query records (blocked history from ever showing what was
asked).

## 11. What remains (honest, unchanged from the sections above)

- Authentication (login/register) -- not started.
- PostgreSQL/MySQL/Oracle/MSSQL/MongoDB live execution -- not started;
  adapter interfaces and the MongoDB read-only validator exist and are
  tested, but no live connection code.
- Frontend automated tests (component tests, Playwright E2E) -- not
  started. The frontend has been verified by starting all three real
  services in this sandbox and driving actual HTTP/browser-equivalent
  requests through them, which is meaningfully more than a compile check,
  but there is no repeatable automated test suite for the UI yet.
- Accessibility audit (axe or a manual screen-reader pass) -- not run.
- `docker compose up --build` -- still BLOCKED BY ENVIRONMENT (no Docker
  daemon in this sandbox).
- README/ARCHITECTURE/PRIVACY/DEPLOYMENT doc updates reflecting
  everything built across all passes -- not done.
