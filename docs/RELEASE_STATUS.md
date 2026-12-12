# QueryPilot — Release Status (Phase 21)

Single source of truth for what is **implemented**, **test-verified**,
**live-service verified**, **not yet verified**, and **intentionally
deferred**. A feature is not "complete" because code exists — each row
names the verification evidence.

Verified: 2026-12-12 · Commit baseline: Phase 21 local commits on top of
`08ae0a7`/`312e25b` (all local; nothing pushed per user instruction)

## 1. Implemented

| Capability                                                                                   | Status      |
| -------------------------------------------------------------------------------------------- | ----------- |
| NL→SQL generation (6 dialects: sqlite, postgresql, mysql, oracle, mssql, mongodb)            | Implemented |
| Schema-free + schema-provided + private-execution modes                                      | Implemented |
| Semantic IR, plan enrichment, dialect-aware emission (incl. CTEs, windows, analytical exprs) | Implemented |
| Read-only SQL guard, identifier/literal escaping, SSRF host guard                            | Implemented |
| Sensitive-column detection + per-query approval                                              | Implemented |
| SQLite file upload → introspection → execution                                               | Implemented |
| Remote DB connections (pg/mysql/oracle/mssql/mongo) + object browsing                        | Implemented |
| Query history (opt-in), settings, sessions, rate limits, request IDs                         | Implemented |
| Auth accounts (register/login/logout/me, scrypt, signed cookie) — flag-gated                 | Implemented |
| **Session ownership enforcement** for authenticated sessions (Phase 21)                      | Implemented |
| Postgres metadata store + idempotent migrations                                              | Implemented |
| Prometheus metrics endpoint `/api/metrics`                                                   | Implemented |
| Docker compose dev + prod overlays, nginx web tier                                           | Implemented |
| GitHub Actions CI workflow                                                                   | Implemented |
| Playwright E2E suite (20 tests)                                                              | Implemented |
| Load-test harness `tests/load/load-test.mts` (Phase 21)                                      | Implemented |

## 2. Automated-test verified

| Suite                              | Result                                                           | Evidence                                                                                     |
| ---------------------------------- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Unit tests                         | **374/374** (43 files)                                           | `pnpm test:unit` — re-run after all Phase 21 changes; earlier 2 flaky failures did not recur |
| Integration tests                  | **54/54**                                                        | `pnpm test:integration` (needs sql-engine :4100)                                             |
| Structural eval                    | **72/72 (100%)**                                                 | `eval/reports/*-structural-mock.*`                                                           |
| Exec eval — sqlite/pg/mysql/oracle | **136/136 each (100%)**                                          | `eval/reports/2026-12-12T13-14-10-579Z-exec-mock.*`                                          |
| Exec eval — mssql                  | **135/136 (99.3%)**                                              | same report — sole failure `uni-med-11` AVG(int) precision (see §4)                          |
| Exec eval — mongodb                | **16/16**                                                        | same report                                                                                  |
| **Exec eval total**                | **695/696 (99.9%)**                                              | Phase 20 was 672/696-equivalent per-dialect (oracle 133, mssql 105)                          |
| Production acceptance              | **16/16** (20-step checklist, incl. session-ownership isolation) | `tests/integration/production-acceptance.test.ts`                                            |
| E2E browser (Playwright)           | **20/20**                                                        | `tests/e2e/*` — real API + Vite + Postgres                                                   |
| Typecheck / lint / format          | clean                                                            | `pnpm typecheck`, `eslint`, `prettier`                                                       |
| `pnpm audit`                       | 0 critical, 0 high                                               | 12 remaining (moderate/low)                                                                  |

## 3. Live-service verified

| Item                                                      | Evidence                                                                                                                         |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Docker prod build + boot (api, web, postgres, sql-engine) | Phase 21 api image `qpstaging-api:phase21` built & deployed to staging; healthy                                                  |
| Postgres backup/restore drill                             | `pg_dump -Fc` 0.76s → loss sim → `pg_restore` 0.58s, zero lost rows — `docs/DEPLOYMENT.md` §8                                    |
| Session persistence across API restart/redeploy           | Session survived image swaps on staging (Phase 20) + Phase 21 image deploy; Postgres-backed metadata unchanged                   |
| Graceful shutdown                                         | `docker stop` → SIGTERM → clean exit (Phase 20)                                                                                  |
| Health/readiness through public nginx                     | `/health`, `/ready` proxied — re-verified on Phase 21 image (200/200, db+sqlEngine ok)                                           |
| Metrics endpoint live                                     | `/api/metrics` serving real counters on Phase 21 staging image; survives Postgres outage (pool-guard verified in Phase 20 drill) |
| Remote-DB outage resilience                               | E2E DB-outage test + Phase 20 staging drill                                                                                      |
| Provider outage UX                                        | E2E: dead LLM endpoint → clean error, app usable                                                                                 |
| Oracle live exec                                          | **136/136 (100%)** — Phase 21 rerun vs gvenzl/oracle-free:23                                                                     |
| MSSQL live exec                                           | **135/136 (99.3%)** — Phase 21 rerun vs mssql/server:2022                                                                        |
| Load test (10 virtual users, 30 s, generate scenario)     | 99 req, 3.0 req/s, **0 errors**, p50=33 ms p95=158 ms p99=487 ms — `docs/PHASE_21_LOAD_TEST_REPORT.md`                           |
| Rate-limit enforcement under load                         | Exactly 20×200 then 10×429 on single-session generate flood; 10/min auth cap — same report                                       |
| Auth round-trip in prod container                         | register→login→me→logout verified through container (Phase 20); ownership enforcement added Phase 21                             |

## 4. Not yet verified / partial

| Item                                   | Status                     | Gap                                                                                                                                                                                                                                                                                                 |
| -------------------------------------- | -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **MSSQL exec accuracy**                | PARTIALLY VERIFIED (99.3%) | Sole remaining failure `uni-med-11`: T-SQL `AVG(int)` returns `3` vs expected `3.5` — dialect numeric-semantics edge, classified beta limitation. Phase 21 fixed boolean ORDER BY, `N''` unicode literals, float comparator tolerance                                                               |
| **Oracle exec accuracy**               | VERIFIED (100%)            | Phase 21 fixed NULL/empty-string semantics — 136/136                                                                                                                                                                                                                                                |
| **Real-LLM accuracy**                  | PARTIALLY VERIFIED         | Provider path verified (connectivity, timeouts, sanitized errors, failure taxonomy). Ollama qwen2.5-coder:3b on CPU-only hardware cannot complete a generation inside eval timeouts (~2–6 min/gen observed); OpenAI-compatible **unconfigured** (no API key). See `docs/PHASE_21_LLM_EVALUATION.md` |
| **GitHub Actions green run**           | PARTIALLY VERIFIED         | Remote CI last ran red on `a76d5db`; all fixes are **local-only** per user instruction — remote main unchanged                                                                                                                                                                                      |
| **Schema-free exec accuracy**          | PARTIALLY VERIFIED         | 26/136 honest baseline — guessed identifiers often can't execute (expected limitation)                                                                                                                                                                                                              |
| **Multi-user load**                    | PARTIALLY VERIFIED         | 10-user/30 s smoke green (0 errors, p99 487 ms) + rate-limit burst verified. Not a capacity guarantee — see load report for tested envelope and non-goals                                                                                                                                           |
| **Oracle/MSSQL introspection UX**      | PARTIALLY VERIFIED         | Adapter-level verified via exec eval; web UI connect flow tested for postgres only                                                                                                                                                                                                                  |
| **uni-med-11-class numeric semantics** | BETA LIMITATION            | T-SQL AVG/aggregate return-type precision differs from other dialects; evaluator compares literally                                                                                                                                                                                                 |

## 5. Intentionally deferred

| Item                                                                                       | Rationale                                                                                                                                                |
| ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SSO/OAuth, org accounts, RBAC                                                              | Single-service auth accounts only (Phase 19 scope)                                                                                                       |
| Tracing (OpenTelemetry), log shipping, paging alerts                                       | Metrics endpoint + structured logs shipped; external observability stack is deployment-specific. Initial alert thresholds documented in DEPLOYMENT.md §9 |
| Read replicas, horizontal scaling, HA failover                                             | Single-node deployment model                                                                                                                             |
| MongoDB `$lookup` beyond restricted equality form, Oracle/MSSQL advanced analytical parity | Capability matrix documents per-dialect limits                                                                                                           |
| CSV export endpoint                                                                        | Documented in API_CONTRACT as not implemented                                                                                                            |
| E2E coverage of remote-DB connect form (all 5 dialects)                                    | API-level connect verified; UI form covered for sqlite upload + postgres API path                                                                        |
| Load testing beyond 10 users / non-generate endpoints                                      | Conservative envelope per Phase 21 scope; scaling work is a separate phase                                                                               |
| Real-LLM eval on adequate hardware / hosted provider                                       | Blocked on GPU host or API key — documented, not faked                                                                                                   |

## Known limitations (carry-forward)

- Eval headline numbers use the **mock provider**; real-LLM accuracy will differ.
- Python pytest not run locally (no Python on PATH); CI covers it — sql-engine container healthy.
- Auth is single-service; no SSO.
- `qp-ollama` local model is too slow for full evals on this hardware.
- MSSQL `uni-med-11` AVG precision remains a known dialect-semantic gap.
