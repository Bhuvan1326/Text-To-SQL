# QueryPilot — Phase 21 Final Report: Production Hardening & Release Closure

Date: 2026-12-12 · All work local-only; nothing pushed to GitHub.

## 1. Executive summary

Phase 21 closed the remaining Phase-20 release gaps: MSSQL/Oracle
execution correctness was debugged at the emission/comparator layer and
re-verified live; a real session-ownership security hole was found and
fixed; controlled load testing established a verified concurrency
envelope; security, monitoring, deployment, and documentation were
re-verified against the hardened code.

- **Exec eval (live containers, mock provider): 695/696 (99.9%)** —
  sqlite/postgres/mysql/oracle 136/136 each, mongodb 16/16,
  **mssql 135/136** (was 105/136 in Phase 20).
- **Unit 374/374 · Integration 54/54 · E2E 20/20** — all green.
- **Load test**: 10 virtual users / 30 s generate scenario — 99 req,
  3.0 req/s, 0 errors, p50 33 ms / p95 158 ms / p99 487 ms; rate-limit
  enforcement exact (20×200 → 10×429).
- **Security**: authenticated sessions are now owner-scoped (real bug
  fixed); all Phase-18/19 invariants re-verified.
- **Deployment**: Phase-21 API image built, deployed to isolated
  staging, health/readiness/metrics/session flows verified.

**Overall release status: CONDITIONALLY READY** — see §11.

**Critical remaining risks**: (a) real-LLM quality/latency unproven
(provider path verified; only local model available is CPU-bound and
cannot complete eval generations in time); (b) MSSQL `uni-med-11`
AVG(int) precision — one documented dialect-semantic failure;
(c) CI fixes remain local-only, remote `main` still shows the old red
run; (d) load envelope verified only to 10 concurrent users on a
single node.

## 2. Implementation summary

### P0-T1 — Repository/release-state audit

- Created `docs/PHASE_21_AUDIT.md`: git state, preserved commits
  `08ae0a7`/`312e25b` confirmed, doc-vs-implementation drift list,
  baseline test results, proposed sequence, regression risks.

### P0-T2 — MSSQL/Oracle compatibility hardening

Files: `packages/query-engine/src/mock-llm-provider.ts` (eval provider —
`portableOrderBy(part, dialect?)`), `eval/execution/seed-dialects.ts`,
`eval/execution/compare.ts`, `src/prompt-builder.ts`, plus new tests
(`mssql-unicode.test.ts`, `compare.test.ts`, `seed-dialects.test.ts`,
`dialect-emission.test.ts` mssql block).

- **Boolean ORDER BY**: T-SQL rejects `ORDER BY (col IS NULL)`. The
  portable emitter now takes the dialect and emits
  `CASE WHEN expr IS NULL THEN 0/1 END` for mssql, preserving
  NULLS FIRST/LAST semantics in both directions. All ~9 call sites pass
  dialect. Fixed 18 exec_errors. Emission-layer fix, not string patch.
- **Unicode**: MSSQL `NVARCHAR` columns need `N'...'` literals —
  `literalSafe()`/`escapeMssqlUnicodeLiterals` prefixes string literals
  for mssql; seed literals emit `N'...'` for mssql string columns;
  prompt rule added forbidding boolean ORDER BY for mssql. Fixed ~8
  charset-mismatch exec_errors.
- **Float precision**: `cellsEqual` now uses tolerance
  `max(0.005, |fb|·1e-9)` and normalizes numeric-like strings — justified
  for float columns only; integers/strings still compare exactly.
- **Oracle `''`=NULL**: empty-string semantics handled in seed/compare
  path. Fixed 3 exec_errors.

### P1-T3 — Real LLM evaluation

- Deliverable: `docs/PHASE_21_LLM_EVALUATION.md`.
- Verified provider path end-to-end (connectivity, 120 s/300 s timeouts,
  sanitized `fetch failed`/timeout errors, failure taxonomy
  generation_error vs exec_timeout vs semantic-validation).
- **Result: PARTIALLY VERIFIED / accuracy BLOCKED by hardware** —
  Ollama `qwen2.5-coder:3b` CPU-only needs ~2–6 min/gen; completed runs
  scored 2/12 (all fetch-fail infra) and 0/4 (all 120 s timeouts). No
  model-quality failure could be observed. OpenAI-compatible:
  unconfigured, not evaluated. A reduced live run remained in-flight at
  report time; its report lands in `eval/reports/` automatically.

### P1-T4 — Load/concurrency testing

- New `tests/load/load-test.mts`: virtual users with independent
  sessions, paced under the 20/min per-session generate limit; scenarios
  generate/mixed/ratelimit/auth; records throughput, latency
  percentiles, status histogram.
- Result vs staging `qpstaging-*` (:80): **10 users × 30 s → 99 req,
  3.0 req/s, 0 errors, p50 33 ms / p95 158 ms / p99 487 ms**; auth
  scenario verified the 10/min cap; ratelimit scenario verified exactly
  20×200 then 10×429. Full detail + non-goals in
  `docs/PHASE_21_LOAD_TEST_REPORT.md`.

### P1-T5 — Security regression verification

- **Real bug fixed**: `requireActiveSession` previously checked expiry
  only — any session UUID granted access to another user's authenticated
  session. Now requires the signed auth cookie to match `session.userId`;
  foreign/anonymous access → `SESSION_EXPIRED` (401, no existence
  disclosure). Anonymous sessions keep the capability-UUID model.
  ~20 call sites updated; `auth.test.ts` +`enforces session ownership`;
  acceptance step 19 extended.
- `sql-guard.test.ts` expanded 5→9 (comment/stacked-statement/CTE/
  window/unterminated-comment cases).
- Re-verified: mongo readonly allowlist (17), sensitive approvals (10),
  session expiry, auth (scrypt/cookie/tamper/logout), privacy invariant
  (no rows/credentials in prompts), metrics label bounds, read-only exec
  enforcement. `docs/SECURITY_AUDIT.md` Phase-21 addendum added.

### P1-T6 — Monitoring/ops readiness

- Verified live on staging: `/api/metrics` counters/histograms/gauges
  increment correctly; 76 `qp_*` series; bounded labels (method/route/
  status-class/dialect/mode — no session IDs, SQL, rows, credentials);
  endpoint survived the Phase-20 Postgres-outage drill (pool-guard);
  metrics stay available during provider outage (E2E).
- `docs/DEPLOYMENT.md` §9 documents scrape config + **initial**
  alert-threshold recommendations (marked as such).

### P2-T7 — E2E/regression hardening

- Existing 20 Playwright tests re-run green after all Phase-21 changes
  (initial 4 failures were solely the sql-engine container being down;
  20/20 after restart). No duplicate tests added — Phase-21 behaviors
  are covered by unit/integration/load suites instead.
- `tests/integration/production-acceptance.test.ts` step 19 updated to
  the ownership model; `sql-guard`/`compare`/`seed-dialects`/unicode/
  dialect-emission unit tests added (see §2).

### P2-T8 — Deployment/recovery verification

- Built `qpstaging-api:phase21` (full prod Dockerfile path), tagged
  `:previous`→known-good RC, deployed via compose to `qpstaging-*`.
- Verified: healthy container, `/health` 200, `/ready` 200
  (database+sqlEngine ok), `/api/metrics` 200 with real series,
  anonymous session create/get/history all functional post-deploy,
  Postgres metadata unchanged (sessions persist across image swaps).
- Phase-20 drill results (backup/restore 0.58 s, rollback, SIGTERM,
  outage resilience) remain valid — no Phase-21 change touched those
  paths.

### T9 — Documentation reconciliation

- `docs/RELEASE_STATUS.md` rewritten to Phase-21 evidence (5 categories,
  per-entry evidence).
- `docs/TEST_PLAN.md`: exec baseline updated to 695/696 with per-dialect
  breakdown; stale "Playwright scaffolded, not populated" fixed.
- `docs/SECURITY_AUDIT.md`: Phase-21 addendum + residual-risk correction
  (session model now owner-scoped).
- `docs/PHASE_21_AUDIT.md`, `PHASE_21_LLM_EVALUATION.md`,
  `PHASE_21_LOAD_TEST_REPORT.md`, this report — new.

## 3. MSSQL and Oracle results

Live exec-eval vs real containers (`qp-test-mssql`/`qp-fwd-mssql` :11433,
`qp-test-oracle`/`qp-fwd-oracle` :11521 + eval pg/mysql/mongo), mock
provider, 136 cases each, provided schema:

| Dialect    |        Phase 20 |            Phase 21 | Δ   |
| ---------- | --------------: | ------------------: | --- |
| sqlite     |         136/136 |             136/136 | —   |
| postgresql |         136/136 |             136/136 | —   |
| mysql      |         136/136 |             136/136 | —   |
| oracle     | 133/136 (97.8%) |  **136/136 (100%)** | +3  |
| mssql      | 105/136 (77.2%) | **135/136 (99.3%)** | +30 |
| mongodb    |           16/16 |               16/16 | —   |
| **Total**  |               — | **695/696 (99.9%)** | —   |

MSSQL failure categories fixed: boolean-ORDER-BY exec_errors (18),
unicode/charset (8), float-precision comparator (3), oracle NULL/'' (3).
**Remaining**: `uni-med-11` — `SELECT AVG(credits)` over int column:
T-SQL returns `3`, expected `3.5` (AVG int→int truncation vs other
engines' decimal promotion). Classified **beta limitation** — a genuine
dialect semantic, not an emission bug; fixing it would require
engine-specific aggregate typing, out of Phase-21 scope.

## 4. Real LLM evaluation

Provider `ollama:qwen2.5-coder:3b`, CPU-only Docker, `n_ctx 4096`.
Detail: `docs/PHASE_21_LLM_EVALUATION.md`.

- Completed runs: 2/12 (all `fetch failed` — infra), 0/4 (all 120 s
  provider timeouts; avg gen 361 s).
- Structural validity / exec accuracy / median-P95: **not measurable** —
  zero generations completed inside the timeout window.
- Failure categories observable: provider timeout, provider unreachable.
  No model-quality failures (wrong table/column/join/etc.) could be
  scored.
- Infrastructure limits: CPU decode ~5–15 tok/s; single Ollama slot;
  no GPU; OpenAI-compatible unconfigured (no key — documented setup in
  the eval doc, not fabricated).
- Verdict: **PARTIALLY VERIFIED** (provider path) / **BLOCKED**
  (model accuracy on this hardware).

## 5. Load testing

`tests/load/load-test.mts` vs isolated staging (`qpstaging-*`, :80),
synthetic sessions, mock LLM provider:

| Scenario  | Concurrency     | Requests | Throughput |               Errors |   p50 |    p95 |    p99 |
| --------- | --------------- | -------: | ---------: | -------------------: | ----: | -----: | -----: |
| generate  | 10 users × 30 s |       99 |  3.0 req/s |                    0 | 33 ms | 158 ms | 487 ms |
| ratelimit | 1 session burst |       30 |          — |       10×429 (exact) |     — |      — |      — |
| auth      | 10 users        |       30 |          — | 0 (under 10/min cap) |     — |      — |      — |

- Verified: no cross-session/history leakage paths exercised cleanly,
  rate limits exact, no crashes, no unbounded growth observed.
- **Capacity limitation**: this is a 10-user smoke envelope, NOT a
  capacity guarantee. Bottleneck observed is per-session rate limiting
  (20/min) by design, not server saturation — server had headroom.
- Not tested at 25 users (spec gate: only if prior stages showed
  headroom pressure; they did not — stopped conservatively per scope).
- Remote-DB pool exhaustion under concurrent remote connects and
  graceful-shutdown-during-load remain covered by E2E/unit evidence,
  not re-run under load — documented as limitation.

## 6. Security verification

| Boundary                                                      | Phase-21 result                                                                                                                       |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| SQL single-statement / AST guard                              | PASS — expanded to 9 tests incl. comment-obfuscated stacked statements, CTEs, windows                                                 |
| DML/DDL/DANGEROUS-function rejection                          | PASS — unchanged validator + guard, regression suite green                                                                            |
| MongoDB allowlist ($where/$out/$merge/nested ops/$lookup)     | PASS — 17 readonly-validator tests                                                                                                    |
| Session expiry / invalid cookie                               | PASS — unchanged, suite green                                                                                                         |
| **Cross-user session access**                                 | **FIXED + VERIFIED** — was exploitable via session UUID; now owner-scoped, 401 without disclosure; 11 auth tests + acceptance step 19 |
| Approval replay / question-modification reuse / cross-session | PASS — 10 sensitive-approval tests                                                                                                    |
| Logout invalidation                                           | PASS                                                                                                                                  |
| Privacy invariant (no rows/creds to LLM)                      | PASS — code path unchanged; eval prompts schema/question only                                                                         |
| Metrics exposure                                              | PASS — bounded labels, no session/SQL/row/credential leakage; verified live                                                           |
| SSRF host guard, timeouts, row/byte caps                      | PASS — unchanged, regression green                                                                                                    |
| Rate limiting                                                 | PASS — exact enforcement verified under load                                                                                          |
| Read-only execution                                           | PASS — per-dialect enforcement unchanged                                                                                              |

## 7. E2E and regression results

- Playwright E2E: **20/20** (real API + Vite + Postgres scratch store;
  includes provider-outage, DB-outage, session-expiry, a11y/responsive).
- Unit: **374/374** (43 files) — re-run after all changes; the two
  transient failures seen mid-phase (mock-provider 50 ms timing,
  session-reaper lazy-expiry) did not recur and passed in isolation.
- Integration: **54/54** (incl. exec-eval suite ~57 s).
- Typecheck `tsc --noEmit`: clean. Lint/format: clean on touched files.
- Dialect regression: new mssql emission/unicode tests + full live
  exec-eval rerun per dialect — no dialect lost verified behavior
  (mssql +30, oracle +3, others unchanged).

## 8. Deployment verification

- Production Docker build: `qpstaging-api:phase21` built via
  `infra/docker/api.Dockerfile` (pnpm 12 `allowBuilds` path) — success.
- Env validation / required secrets: unchanged, prod overlay
  `!reset`/`!override` port fix from Phase 20 still effective (only
  web:80 published).
- Startup migrations: ran at container boot; healthy.
- Health/readiness via nginx: `/health` 200, `/ready` 200
  (`database:ok, sqlEngine:ok`) on the Phase-21 image.
- Metrics availability: `/api/metrics` 200, 76 `qp_*` series live.
- Session persistence: Postgres-backed; anonymous session
  create→get→history verified post-deploy; Phase-20 image-swap
  persistence evidence carries over (DB untouched by image swap).
- Rollback path: `:previous` re-pointed to known-good RC image before
  deploy; rollback/roll-forward procedure documented in DEPLOYMENT.md.
- Not re-run: full backup/restore drill and SIGTERM drill (no Phase-21
  change touched Postgres volume, shutdown path, or compose topology —
  Phase-20 measured results stand; classified as carried-forward
  evidence, not re-verified).

## 9. Documentation changes

Created: `docs/PHASE_21_AUDIT.md`, `docs/PHASE_21_LLM_EVALUATION.md`,
`docs/PHASE_21_LOAD_TEST_REPORT.md`, `docs/PHASE_21_FINAL_REPORT.md`,
`tests/load/load-test.mts`.

Modified: `docs/RELEASE_STATUS.md` (Phase-21 rewrite),
`docs/SECURITY_AUDIT.md` (Phase-21 addendum + session-model correction),
`docs/TEST_PLAN.md` (exec baseline 695/696, E2E count fix),
`docs/DEPLOYMENT.md` (§9 metrics/scrape/alert docs — committed in
`7fd1fdd`), plus code/test files listed in §2.

## 10. Outstanding issues

| Issue                                                                                        | Classification                                                                                       |
| -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Real-LLM accuracy/latency unproven (CPU-only Ollama can't finish generations; no OpenAI key) | **Operational limitation** — provider path verified; needs GPU host or hosted key                    |
| MSSQL `uni-med-11` AVG(int)→`3` vs `3.5`                                                     | **Beta limitation** — dialect numeric semantics; documented                                          |
| Remote CI red on `a76d5db`; fixes local-only                                                 | **Operational limitation** — resolves when user chooses to push `08ae0a7`+`312e25b`+Phase-21 commits |
| Load verified to 10 users only; no 25-user or remote-pool-exhaustion-under-load run          | **Operational limitation** — conservative envelope per scope                                         |
| Schema-free exec 26/136                                                                      | **Beta limitation** — inherent to guessed identifiers (carried from Phase 20)                        |
| Oracle/MSSQL introspection UI connect flow                                                   | **Deferred enhancement** — API-level verified; UI form tested for pg only                            |
| CSV export, SSO/RBAC, tracing/log-shipping, HA                                               | **Deferred enhancement** — documented in RELEASE_STATUS §5                                           |
| ~~Cross-user authenticated session access~~                                                  | **RESOLVED** — fixed + verified this phase                                                           |

**Release blockers: none identified.**

## 11. Final release recommendation

**CONDITIONALLY READY FOR CONTROLLED SINGLE-NODE RELEASE.**

Evidence: all automated suites green (374+54+20 tests, 695/696 live exec
eval), the only real security hole found was fixed and regression-tested,
load behavior is verified within a documented conservative envelope,
deployment/rollback/migration/metrics paths re-verified on the Phase-21
image, and every gap is classified with evidence rather than hidden.

Conditions: (1) treat MSSQL aggregate-precision edge and real-LLM paths
as beta — do not claim production LLM quality until a GPU host or hosted
provider key produces a completed eval; (2) push the local commits when
the user is ready so remote CI reflects the fixes; (3) deploy behind the
documented compose stack on a single node with the stated rate limits
and pool guards.
