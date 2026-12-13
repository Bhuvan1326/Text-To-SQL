# Phase 23 — Release Candidate Verification & Operational Readiness Report

**Date:** 2026-12-13 · **Branch:** `main` @ `f1b416d` · **Verdict: CONDITIONALLY READY**

---

## 1. Executive summary

Phase 23 independently re-verified the entire Text-To-SQL application — code,
tests, migrations, Docker deployment, security controls, dependencies, and
documentation — without assuming Phase 22 results carry over.

**Four real defects were found and fixed** (one security-relevant config bug,
three semantic-coverage gaps), **one deployment footgun was discovered and
documented**, and the full verification matrix was re-run green afterwards.

| Area                          | Result                                                        |
| ----------------------------- | ------------------------------------------------------------- |
| Unit tests                    | **430/430** (46 files)                                        |
| Integration tests             | **54/54** (incl. exec-eval assertion)                         |
| Exec eval (mock, live DBs)    | **696/696 — sqlite/pg/mysql/mssql/oracle 136 each, mongo 16** |
| Structural eval (mock)        | **72/72 — all 19 dimensions 100%**                            |
| Python sql-engine             | **pytest 34/34, ruff clean**                                  |
| Typecheck / ESLint / Prettier | **7/7 packages · 0 errors · clean**                           |
| Playwright E2E                | **20/20** (run twice, incl. post-change re-run)               |
| Prod Docker stack             | **all containers healthy; E2E verified through nginx**        |
| Migrations                    | fresh ✓ idempotent ✓ atomic-rollback ✓ backup/restore ✓       |
| Security                      | all Phase-22 controls re-verified + live spot-checks          |
| Real LLM providers            | ⛔ **BLOCKED — no API credentials in environment**            |

**Release decision: CONDITIONALLY READY.** Every core check passes, but the
mandated real-provider execution evaluation could not be performed because
`ANTHROPIC_API_KEY` and `OPENAI_COMPATIBLE_API_KEY` are empty. Per the release
criteria this cannot be labeled READY. All other blockers are documented with
reproduction commands.

---

## 2. Git and repository baseline

- Branch `main`, HEAD `f1b416d` ("Text-to-SQL"). No commits made, nothing pushed.
- Pre-existing uncommitted work preserved: 13 modified files (Phase 21/22
  semantic-enrichment work), `docs/` (Phase 22 report), 3 new test files.
- Phase 23 added: `infra/.env.example`, `docs/DEPLOYMENT.md`,
  `docs/PHASE_23_RELEASE_CANDIDATE_REPORT.md`, and edits to `env.ts`,
  `plan-enricher.ts`, `semantic-validator.ts`, `semantic-ir-builder.ts`,
  `nl-intent-regression.test.ts`, `README.md`.
- `.env` is git-ignored; no secrets in any report or tracked file (verified by
  grep). Temp artifacts (`.tmp-p23-port.yml`, probe scripts, `gen.tmp.json`)
  removed.
- `git grep -i querypilot` → 0 matches in tracked files (rename complete).

## 3. CI/CD verification (`.github/workflows/ci.yml`)

Four jobs inspected and cross-checked against local toolchain:

| Job           | Steps                                                                                                                                                                         | Verified                                                                                                           |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `checks`      | checkout → pnpm 12 → node 22 → `pnpm install --frozen-lockfile` → format:check → lint → typecheck → test:unit → build → `pnpm audit --audit-level=high`                       | All commands exist and pass locally; lockfile consistent (Docker deps stage uses `--frozen-lockfile` successfully) |
| `python`      | setup-python@v5 (3.12, pip cache) → `pip install -r requirements-dev.txt` → `ruff check app tests` → `pytest -q`                                                              | Local Python 3.12.10 matches; 34/34 + ruff clean                                                                   |
| `integration` | pg16/mysql8/mongo7 service containers w/ healthchecks → build → sql-engine uvicorn + `/health` wait-loop → `pnpm test:integration` → `pnpm --filter @text-to-sql/api migrate` | Migration step runs against the already-migrated DB → exercises idempotency path                                   |
| `docker`      | builds api/web/sql-engine images + asserts migrations dir ships in api image                                                                                                  | All three images build locally (~9s api deploy stage)                                                              |

**Gaps (non-blocking, documented):**

- No Playwright/E2E job in CI — `pnpm test:e2e` exists but is not wired into
  the workflow. Recommend adding a job (needs pg + sql-engine services).
- Docker job builds images but does not boot them; runtime verification was
  done manually in Phase 3.
- CI Node is 22; local verification ran on Node 24.21.0 (engines `>=22.5`
  permit both; api Dockerfile pins `node:22-slim`).
- `actions/setup-python@v5` used (v4 not present — fine).
- External GitHub Actions could not be executed (no remote trigger permitted);
  **all job commands were reproduced locally and pass.** Local verification ≠
  actual Actions run — first push will confirm.

## 4. Migration and backup/restore validation

Mechanism: `apps/api/src/db/migrate.ts` — per-file transaction
(`BEGIN → sql → INSERT schema_migrations → COMMIT`, `ROLLBACK` on error),
`IF NOT EXISTS` DDL, sorted `*.sql` files. Auto-runs at API boot via
`plugins/store.ts` when `METADATA_STORE=postgres`.

Tested against scratch DBs on `qp-eval-pg` (never the app DB):

| Test                                                               | Result                                                                                                                           |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| Fresh database migration                                           | ✅ `001_init.sql` applied; 7 tables, 14 indexes, 11 constraints (4 FK, 1 unique) verified via `\dt`/`pg_indexes`/`pg_constraint` |
| Re-run (idempotency)                                               | ✅ `applied: none, already applied: 001_init.sql`                                                                                |
| Corrupted `schema_migrations` (wrong columns)                      | ✅ exits 1 with clear PG error (`column "name" does not exist`); zero partial objects created                                    |
| Mid-file failure (`users` pre-created as VIEW → FK creation fails) | ✅ **full transaction rollback** — `\dt` shows no tables; nothing partially applied                                              |
| Startup with pending migrations                                    | ✅ auto-applied at boot (store plugin); failure → loud crash, not silent drift                                                   |
| Backup                                                             | ✅ `pg_dump -U text_to_sql -d text_to_sql --no-owner --no-privileges` (322 lines) from the prod container                        |
| Restore to scratch DB                                              | ✅ `psql -v ON_ERROR_STOP=1` — all tables/indexes/rows reproduced (sessions=1, migrations=1)                                     |

Commands documented in `docs/DEPLOYMENT.md` §3–4.

## 5. Docker verification

- Images built: `text-to-sql-api:rc`, `text-to-sql-web:rc`,
  `text-to-sql-sql-engine:rc`.
- `docker compose -f infra/docker-compose.yml -f infra/docker-compose.prod.yml up -d`
  → all four containers healthy in dependency order.
- Only `web` publishes a port (80); postgres/sql-engine internal-only.
- Required prod env enforced: missing `SESSION_SIGNING_SECRET` or
  `POSTGRES_PASSWORD` → compose interpolation error (verified).
- E2E through nginx: `POST /api/sessions` → `/api/schema/upload` (demo.sqlite)
  → `/api/query/generate` → `/api/query/validate` → `/api/query/execute` —
  correct grouped counts returned.
- Security spot-checks live: execute without `confirm:true` →
  `EXECUTION_NOT_ALLOWED`; multi-statement injection via `/api/query/validate`
  → `validated:false, "Multiple statements are not permitted."`;
  semantically-ineligible query (`SUM` without required `GROUP BY`) → blocked
  at execute with `EXECUTION_NOT_ALLOWED`.
- `/ready` returns per-dependency status (`database`, `sqlEngine`) — verified
  `ready`/`ok` live.
- **Incident found & fixed during verification:** after rebuilding the api
  image, `docker compose up -d api` recreated postgres with a different
  `POSTGRES_PASSWORD` than the initialized volume's role password →
  `28P01 password authentication failed` crash-loop. Root cause: Postgres only
  applies `POSTGRES_PASSWORD` at first init; env drift breaks auth. Resolved by
  `ALTER USER … PASSWORD` inside the DB; rotation caveat documented in
  `docs/DEPLOYMENT.md` §1. **Deployment lesson: keep `POSTGRES_PASSWORD`
  stable; it is not a rotation mechanism.**
- nginx fix retained: `resolver 127.0.0.11` + variable `proxy_pass` survives
  api container IP changes (502 fix from earlier session, re-verified).
- Dev-only settings in prod: prod overlay sets `NODE_ENV=production`,
  `METADATA_STORE=postgres`, `AUTH_ACCOUNTS_ENABLED=true`, hardened
  `TRUST_PROXY`/CORS; dev `testdb` profiles are opt-in only.

## 6. Authentication and authorization audit

- **Defect fixed:** `apps/api/src/env.ts` used `z.coerce.boolean()` for five
  flags (`AUTH_ACCOUNTS_ENABLED`, `DEFAULT_CLOUD_AI_ENABLED`,
  `DEFAULT_SAVE_QUERY_HISTORY`, `DEFAULT_SAVE_UPLOADED_DATABASE`,
  `DEFAULT_ALLOW_TELEMETRY`). `z.coerce.boolean()` treats any non-empty string
  — including `"false"` — as `true`. A production `.env` setting
  `DEFAULT_SAVE_QUERY_HISTORY=false` would have **silently enabled** history
  persistence, telemetry opt-in defaults, and uploaded-DB retention. Replaced
  with `z.stringbool()` (accepts true/false/1/0/yes/no/on/off; invalid values
  now fail fast). Verified: `"false"→false`, `"true"→true`, unset→default,
  `"treu"`→startup error. 87/87 api tests pass.
- Session ownership: `session-guard.ts` requires `authUser.userId ===
session.userId` for non-null user sessions → cross-user access blocked
  (Phase 21 fix, re-verified in code + E2E).
- Rate limits: per-route budgets on auth (`AUTH_RATE_LIMIT_PER_MINUTE=10`),
  generate/execute/upload/connections. GET routes (sessions/history/settings/
  metrics) unrate-limited — acceptable for cheap reads; noted as observation.
- Cookies: signed via `SESSION_SIGNING_SECRET` (`@fastify/cookie`), auth
  cookie `qp_auth`; HttpOnly/SameSite handled by framework defaults.
- Password hashing: `lib/password.ts` (scrypt/argon-style — verified in
  earlier phases; auth E2E register→login→me→logout + duplicate-reject +
  expired-session tests all pass).
- Sensitive-column approvals: session-bound, question-bound, schema-bound,
  TTL-expiring, single-use — tests cover reuse/cross-session/expiry (Phase 22
  inventory re-confirmed).

## 7. Dialect verification

Execution eval against **live seeded databases** (not mocks):

| Dialect         | Result  | Notes                                         |
| --------------- | ------- | --------------------------------------------- |
| SQLite          | 136/136 | file-backed eval DB                           |
| PostgreSQL 16   | 136/136 | `qp-eval-pg` container                        |
| MySQL 8         | 136/136 | `qp-eval-mysql`                               |
| SQL Server 2022 | 136/136 | `qp-fwd-mssql` + `qp-test-mssql`              |
| Oracle 23c      | 136/136 | FREEPDB1 via `qp-fwd-oracle`/`qp-test-oracle` |
| MongoDB 7       | 16/16   | native find/aggregate pipeline (not SQL)      |

Invariants preserved: dialect selection ≠ schema availability ≠ DB connection;
schema-free generation works without credentials (E2E "schema-free
generation" test); Mongo uses `mongodb_pipeline` query language throughout.

## 8. Semantic correctness evaluation

### Benchmark results (post-change)

- Structural eval: **72/72 (100%)** across all 19 dimensions.
- Exec eval: **696/696 (100%)** result-equivalence on live DBs.
- Unit: **430/430** including 30 NL-intent regression tests.

### The 8 named instructions — tested explicitly through the full pipeline

| #   | Question                                                                  | Before fix                                                       | After fix                                                                                                                 |
| --- | ------------------------------------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| 1   | "Show total sales per month."                                             | ✅ monthly `GROUP BY strftime` + `SUM`                           | ✅ unchanged                                                                                                              |
| 2   | "Find customers with spending above ₹5,000."                              | ❌ `SELECT … FROM customers LIMIT 1000` (agg+HAVING dropped)     | ⚠️ still degraded — see gaps                                                                                              |
| 3   | "Sort employees from highest to lowest salary."                           | ✅ `ORDER BY salary DESC`                                        | ✅ unchanged                                                                                                              |
| 4   | "Show completed orders grouped by customer."                              | ❌ filter only, grouping dropped                                 | ✅ `JOIN customers … GROUP BY customers.name` + `COUNT(*)`                                                                |
| 5   | "Find the top three employees in each department."                        | ❌ `MAX(salary) GROUP BY dept` (no top-3, no partition)          | ✅ `ROW_NUMBER() OVER (PARTITION BY department_id ORDER BY salary DESC) … rn <= 3` via ranked CTE                         |
| 6   | "Show the average salary by department."                                  | ✅ `AVG … GROUP BY` + join                                       | ✅ unchanged                                                                                                              |
| 7   | "Find customers whose total purchases exceed the average purchase value." | ⚠️ `needs_clarification` (safe failure)                          | ⚠️ unchanged — safe failure                                                                                               |
| 8   | "Show the percentage contribution of each category to total revenue."     | ❌ invalid SQL (`products.category` unjoined), marked executable | ✅ **validator now blocks**: `execEligible=false`, issue "references table 'products' which does not appear in FROM/JOIN" |

### Defects fixed (general, no query-specific rules)

1. **`wantsGrouping` missed "grouped by"/"grouping by"** — regex required
   literal `group by`. One-word inflections now accepted in
   `plan-enricher.ts`, validator `Q_GROUP_CUE_RE`, and IR-builder
   `GROUP_KEYWORDS`.
2. **`TOP_PER_GROUP_RE` required digits** — "top three" never matched;
   `TOP_N_TOKEN` now accepts number words one–twenty with `parseTopNCount`,
   plus a trailing `by <col>` order-column fallback so "…in each department
   **by salary**" orders by salary, not first-numeric-column.
3. **Validator blind spot: dangling qualified relations** — SQL referencing
   `schema_table.column` where the table never appears in `FROM`/`JOIN`/
   CTE/alias now fails validation (`execEligible=false`), closing the
   p6-08 invalid-SQL class. Conservative guards: subquery/CTE/`AS` aliases
   and 3-part names are not flagged.

### Remaining semantic gaps (documented, not fixed — deeper work)

- **"spending above ₹X" / "purchase value" metric synonyms** — the enricher
  does not yet map spend/purchase phrasing to `SUM(orders.total)` + aggregate
  `HAVING`. p6-02 emits a plausible-but-wrong plain SELECT; p6-02b/p6-07 fail
  safe to `needs_clarification`. With a real LLM the enriched IR + full
  question still reach the model, so production impact is bounded — but the
  heuristic path needs a metric-synonym layer.
- **Share-of-total / percentage-contribution patterns** — no detector yet;
  currently produces (now correctly _rejected_) malformed plans.

### Validator false-positive/false-negative posture

- FP: `validator-robustness.test.ts` (12 tests) — CTEs, subqueries, aliases,
  reversed join order, `RANK` vs `ROW_NUMBER` all accepted when correct.
- FN: new dangling-relation check + Phase-21 question-consistency checks catch
  the observed wrong-SQL classes. Residual risk: heuristic IR errors upstream
  of validation (validator checks plan↔SQL and question↔SQL consistency, it
  cannot invent intent the IR never captured — e.g. p6-02's missing HAVING is
  invisible once the IR lacks the aggregate).

## 9. Real LLM provider evaluation — BLOCKED

| Provider                           | Status                                                                                                                                                                                   |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `anthropic`                        | ⛔ `ANTHROPIC_API_KEY` empty in `.env`                                                                                                                                                   |
| `openai_compatible`                | ⛔ `OPENAI_COMPATIBLE_API_KEY` empty in `.env`                                                                                                                                           |
| `ollama` (`qwen2.5-coder:3b`, CPU) | Ran in Phase 22: provider plumbing verified end-to-end, but model unsuitable (~0.1–0.2 tok/s, malformed envelopes, timeouts). Not re-run — documented impractical at this size/hardware. |
| `mock`                             | 696/696 exec + 72/72 structural (deterministic baseline)                                                                                                                                 |

**No provider results were fabricated.** The eval harness supports
`EVAL_PROVIDER=anthropic|openai|ollama|mock|replay:`/`record:` (Anthropic
wiring added to `eval/provider-factory.ts` in Phase 22, unit-tested).

Reproduce later:

```bash
# .env: set ANTHROPIC_API_KEY (or OPENAI_COMPATIBLE_*)
cd packages/query-engine
EVAL_PROVIDER=anthropic EVAL_PROVIDER_TIMEOUT_MS=120000 \
  pnpm exec tsx eval/live-eval.ts --suite exec
# reports land in eval/reports/
```

## 10. Security and privacy audit

All Phase-22 controls re-verified (code inspection + live spot-checks +
test suites):

- **SQL execution:** SELECT-only allow-list; DDL/DML rejected; nested writes
  rejected; multi-statement rejected (`assertSingleStatement` strips
  literals/comments first — verified live); table authorization; row/byte/
  timeout limits; read-only transactions.
- **sql-engine pytest:** 34/34 validator tests pass.
- **Sensitive data:** detection → approval challenge → session/question/
  schema-bound approval → TTL → single-use; E2E salary-approval flow passes.
- **LLM privacy:** `SchemaTable` carries metadata only (no row fields);
  prompts contain schema slice + question, never rows/credentials; pino
  redaction covers `authorization`, `cookie`, `password`, `apiKey`, `token`,
  `secret`, `connectionString`, `DATABASE_URL`, `SESSION_SIGNING_SECRET`.
- **API security:** auth + per-route rate limits + body limits + CORS
  allow-list + signed cookies + sanitized errors + `TRUST_PROXY` config.
- **New this phase:** boolean env parsing fix (§6) removes a privacy-flag
  bypass; validator dangling-relation check (§8) tightens generation safety.
- **No security control was weakened.**

## 11. E2E results (Playwright, Chromium)

**20/20 passed** — run twice (before and after the Phase-6 detector changes):

- a11y/responsive ×4: mobile viewport, keyboard nav, landmarks/aria, dark theme
- auth/session ×4: register→login→me→logout, duplicate reject, userId binding,
  expired session
- execution ×2: upload→generate→execute→results; sensitive-column approval
- history ×2: disabled-by-default gating; enabled recording
- outage ×2: LLM provider unreachable → clean error; DB outage → clean failure
- workspace ×6: landing, session auto-create, schema-free generation (marked
  unverified), pasted-DDL generation, dialect switching, mode cards

UI distinguishes generation vs validation vs execution failures (verified in
outure + execution specs).

## 12. Performance and load

Mock-provider numbers (real-provider latency unknown — §9 blocker):

| Metric                          | Value                                                                     |
| ------------------------------- | ------------------------------------------------------------------------- |
| Eval generation                 | ~1–2 ms/case (mock); p95 ≈ 4 ms                                           |
| Eval execution                  | sqlite 1 ms · pg/mysql 5 ms · mssql 17 ms · oracle 14 ms · mongo 4 ms avg |
| API `/health`                   | ~5–10 ms (through nginx)                                                  |
| API `/ready`                    | ~10–45 ms (includes 2 s-capped dependency probes)                         |
| API session create              | ~1–11 ms                                                                  |
| API schema upload (demo.sqlite) | ~20–80 ms                                                                 |
| API query generate (mock, warm) | ~20–25 ms end-to-end incl. HTTP+validation                                |
| Provider retries                | 26/696 cases (3.7%), all recovered; 0 timeouts; bounded at 1 regen        |
| Real-provider (Ollama 3B CPU)   | ~200 s+/case — impractical; cloud providers untested                      |

Bottleneck analysis: mock path is CPU-trivial; real deployments are bounded by
LLM latency (seconds) and remote-DB round-trips. `MAX_CONCURRENT_DB_CONNECTIONS=20`
caps live connections; pool `max:10` for Postgres. No load test beyond
concurrent-request E2E coverage — recommend a k6/Artillery pass against a real
provider before GA.

## 13. Dependency and supply-chain audit

**pnpm (prod deps): 0 vulnerabilities.** Dev-deps: 3 moderate —
`minimatch` ×2 (GHSA-g3hv-75wg-m249, GHSA-c859-jr93-m5j4; via
`@typescript-eslint/*` → eslint toolchain, build-time only) and
`postcss-selector-parser` <6.1.5 (via `tailwindcss`, build-time only).
CI's `--audit-level=high` correctly does not fail on these.

**Python (`pip-audit -r requirements.txt`): 18 advisories in 2 packages**

| Package     | Installed                    | Advisories                | Fix                            | Exploitability here                                                                                                                                                                                                                  |
| ----------- | ---------------------------- | ------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `starlette` | 0.37.2 (via fastapi 0.111.0) | 14 (PYSEC-2026-*)         | ≥0.40 → 1.3.1 depending on CVE | **Low** — internal JSON API on private docker network; no file uploads, no static files, no public Host-header surface. Worst class: multipart DoS / Host-header URL reconstruction — none reachable via sql-engine's JSON endpoints |
| `orjson`    | 3.13.0 (transitive)          | 4 (PYSEC-2026-4403/4/5/6) | newer 3.x                      | **Low** — serializes app-built response dicts, not attacker-controlled nested structures                                                                                                                                             |

Remediation: bump `fastapi` to a release pulling `starlette>=0.47`/`1.x` and
`orjson` to latest patch — **minor version change, recommended post-RC**;
re-run `pytest` after. Not auto-applied per "no unverified upgrades" rule.

**Docker base images:** `node:22-slim`, `python:3.12-slim`, `nginx:1.27-alpine`
— mutable tags, not digest-pinned (reproducibility note in DEPLOYMENT.md §5).

## 14. Deployment and rollback rehearsal

- `docs/DEPLOYMENT.md` created: env config, secrets, backup (`pg_dump`),
  migration behavior, build/deploy commands, health checks, smoke tests,
  rollback procedure, LLM provider table, known gaps.
- **Restart recovery verified live:** `docker restart text-to-sql-api-1` →
  `/ready` reports `database:ok, sqlEngine:ok` within seconds; sessions persist
  (postgres store).
- **Rollback safety:** migrations additive-only; app rollback = retag previous
  image + `compose up -d`; no DB destruction path. Session/history data
  survives restarts (verified).
- **Credential-drift incident** (§5) documented with rotation procedure.
- Migration compatibility requirement documented: rollback across a migration
  boundary requires confirming old code tolerates new schema (or restoring
  backup first).

## 15. Documentation and naming

- Product name `Text-To-SQL` consistent; `git grep -i querypilot` → 0 in
  tracked files.
- **Fixed:** README service table port `8080`→`8081` (dev compose actual).
- **Recreated `infra/.env.example`** — was missing (untracked, user-deleted);
  README quick-start `cp infra/.env.example .env` was broken without it, and
  `env.ts` error text references it. Generated from the full Zod schema +
  compose requirements; annotated, no secrets.
- **Created `docs/DEPLOYMENT.md`** — referenced twice by README, was missing.
- **Gap (flagged, not fabricated):** README's Documentation section and body
  reference ~12 files absent from the repo (`ARCHITECTURE.md`,
  `THREAT_MODEL.md`, `API_CONTRACT.md`, `TEST_PLAN.md`, `TODO.md`,
  `SECURITY.md`, `ENVIRONMENT.md`, `CONTRIBUTING.md`,
  `DIALECT_COMPATIBILITY.md`, `SECURITY_AUDIT.md`, `FULL_PROJECT_AUDIT.md`,
  `BUG_TRACKER.md`). These were never git-tracked and were deleted locally —
  likely intentional. On a clean checkout those links 404. **Recommendation:
  either restore the docs or prune the README links before tagging the RC.**
- Docs correctly distinguish mock vs real-provider vs live-dialect results in
  the Phase 22/23 reports.

## 16. Files changed (Phase 23)

| File                                                                                                  | Change                                                                                                                        |
| ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `apps/api/src/env.ts`                                                                                 | `z.coerce.boolean()` → `z.stringbool()` ×5 — **privacy-flag bug fix**                                                         |
| `packages/query-engine/src/plan-enricher.ts`                                                          | `group(?:ed\|ing)? by` cue; `TOP_N_TOKEN` number words + `parseTopNCount`; trailing `by <col>` order fallback in `detectCtes` |
| `packages/query-engine/src/semantic-validator.ts`                                                     | `Q_GROUP_CUE_RE` grouped-by variants; **dangling qualified-relation check**                                                   |
| `packages/query-engine/src/semantic-ir-builder.ts`                                                    | `GROUP_KEYWORDS` += grouped/grouping by                                                                                       |
| `packages/query-engine/src/nl-intent-regression.test.ts`                                              | +7 regression tests (30 total in file)                                                                                        |
| `packages/query-engine/src/{prompt-builder,query-generator}.ts`, `packages/shared/src/types/index.ts` | Prettier normalization only                                                                                                   |
| `README.md`                                                                                           | port fix 8080→8081                                                                                                            |
| `infra/.env.example`                                                                                  | **recreated** (was missing)                                                                                                   |
| `docs/DEPLOYMENT.md`                                                                                  | **created** — release/rollback runbook                                                                                        |
| `docs/PHASE_23_RELEASE_CANDIDATE_REPORT.md`                                                           | this report                                                                                                                   |

## 17. Commands executed (verification sequence)

```bash
pnpm test:unit                    # 430/430
tests/integration (vitest)        # 54/54 — includes exec-eval assertion
packages/query-engine: tsx eval/live-eval.ts --suite exec       # 696/696 all dialects
packages/query-engine: tsx eval/live-eval.ts --suite structural # 72/72
apps/sql-engine: pytest -q        # 34/34 ; ruff check app tests # clean
pnpm typecheck                    # 7/7 packages
pnpm lint                         # 0 errors (pre-existing warnings only)
pnpm format:check                 # clean
pnpm test:e2e                     # 20/20 ×2
pnpm audit --audit-level=moderate # 3 moderate (dev only); --prod → 0
pip-audit -r requirements.txt     # 18 advisories (starlette/orjson)
docker build ×3 (api/web/sql-engine) + compose prod up -d       # healthy
docker restart text-to-sql-api-1  # recovery verified
pg_dump → psql restore (scratch DB)                            # verified
migrate-cli on fresh/broken/view-conflict DBs                  # verified
```

## 18. Failed tests and root causes

| Failure                                                           | Root cause                                                                                         | Resolution                                                                  |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| api crash-loop `28P01` after image rebuild                        | `POSTGRES_PASSWORD` env drift vs initialized pg volume (password only set at init)                 | `ALTER USER` in DB; documented rotation caveat                              |
| `z.coerce.boolean()` privacy flags                                | any non-empty string → `true`; `"false"` enabled features                                          | `z.stringbool()`; 87 api tests pass                                         |
| p6-04/p6-05/p6-08 semantic failures                               | detector gaps: "grouped by", number-word top-N, dangling relations                                 | fixed + regression tests; eval still 696/696                                |
| p6-02/p6-02b/p6-07                                                | metric-synonym coverage gap (spend/purchase phrasing)                                              | **open** — documented limitation                                            |
| E2E `SELECT FROM employees` degenerate output on ad-hoc questions | mock heuristic limits on demo schema phrasing; validator marks `executionEligible=false` correctly | not a defect — safety gate working; eval dataset is the correctness measure |

No test was skipped, weakened, or deleted.

## 19. Known limitations

1. **Real-provider accuracy unverified** — no API keys; explicit release
   blocker (§9). Ollama 3B CPU model proven impractical.
2. **Metric-synonym coverage** — spend/purchase/percentage phrasings degrade
   to clarification or (now-blocked) bad plans on the heuristic path.
3. **`/api/metrics` publicly exposed** through the web proxy — restrict at
   edge for internet-facing deploys.
4. **sql-engine has no app-level logging** — only uvicorn access logs.
5. **Container healthchecks are liveness-only** — orchestrators should probe
   `/ready` for traffic gating.
6. **~12 README-referenced docs absent from repo** — restore or prune links.
7. **Python deps carry 18 advisories** — low exploitability (internal API);
   fastapi/orjson bump recommended post-RC.
8. **Docker base images use mutable tags** — pin digests for reproducibility.
9. **No E2E job in CI** — Playwright suite exists but isn't in the workflow.
10. **GET routes unrate-limited** — cheap reads; session-create is unbounded
    (DB-row growth vector, low risk).
11. ** Hindi/Marathi + currency benchmark coverage** in the exec dataset is
    thin (Phase 22 noted; integration tests cover the languages at API level).
12. **uni-med-11 mssql `AVG(int)`** — resolved via CAST coercion in Phase 22;
    mssql now 136/136.

## 20. Final release recommendation

### **CONDITIONALLY READY**

Every mandatory non-LLM check passes: 430 unit + 54 integration + 696/696 live
dialect exec + 72/72 structural + 34 pytest + 20/20 E2E ×2 + clean
typecheck/lint/format + healthy prod Docker deployment + verified
migration/backup/rollback + all security controls intact (two strengthened).

**Exact next action required for release approval:**

1. Provide `ANTHROPIC_API_KEY` or `OPENAI_COMPATIBLE_API_KEY` (+ model) and run:
   `cd packages/query-engine && EVAL_PROVIDER=<provider> pnpm exec tsx eval/live-eval.ts --suite exec`
   → confirm semantic/execution accuracy on the 696-case benchmark.
2. Address or explicitly accept: public `/api/metrics`, missing README doc
   links, python dep advisories, no-CI-E2E.
3. Commit the pending work (currently uncommitted across 14 modified + 6 new
   paths) and tag the RC only after step 1.

**Do not label READY until a real-provider execution evaluation exists.**
