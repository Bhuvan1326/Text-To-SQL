# QueryPilot — Release Status (Phase 20)

Single source of truth for what is **implemented**, **test-verified**,
**live-service verified**, **not yet verified**, and **intentionally
deferred**. A feature is not "complete" because code exists — each row
names the verification evidence.

Verified: 2026-12-12 · Commit baseline: `08ae0a7` (local; `a76d5db` pushed)

## 1. Implemented

| Capability | Status |
|---|---|
| NL→SQL generation (6 dialects: sqlite, postgresql, mysql, oracle, mssql, mongodb) | Implemented |
| Schema-free + schema-provided + private-execution modes | Implemented |
| Semantic IR, plan enrichment, dialect-aware emission (incl. CTEs, windows, analytical exprs) | Implemented |
| Read-only SQL guard, identifier/literal escaping, SSRF host guard | Implemented |
| Sensitive-column detection + per-query approval | Implemented |
| SQLite file upload → introspection → execution | Implemented |
| Remote DB connections (pg/mysql/oracle/mssql/mongo) + object browsing | Implemented |
| Query history (opt-in), settings, sessions, rate limits, request IDs | Implemented |
| Auth accounts (register/login/logout/me, scrypt, signed cookie) — flag-gated | Implemented |
| Postgres metadata store + idempotent migrations | Implemented |
| Prometheus metrics endpoint `/api/metrics` | Implemented |
| Docker compose dev + prod overlays, nginx web tier | Implemented |
| GitHub Actions CI workflow | Implemented |
| Playwright E2E suite (20 tests) | Implemented |

## 2. Automated-test verified

| Suite | Result | Evidence |
|---|---|---|
| Unit tests | **351/351** (40 files) | `pnpm test:unit` (vitest) |
| Integration tests | **54/54** | `pnpm test:integration` (needs sql-engine :4100) |
| Structural eval | **72/72 (100%)** | `eval/reports/*-structural-mock.*` |
| Exec eval — sqlite/pg/mysql/mongo | **424/424 (100%)** | `eval/reports/*-exec-mock.*` |
| Exec eval — oracle | **133/136 (97.8%)** | `eval/reports/2026-12-12T12-19-45-348Z-exec-mock.md` |
| Exec eval — mssql | **105/136 (77.2%)** | same report — see §4 gaps |
| Production acceptance | **16/16** (20-step checklist) | `tests/integration/production-acceptance.test.ts` |
| E2E browser (Playwright) | **20/20** | `tests/e2e/*` — real API + Vite + Postgres |
| Typecheck / lint / format | clean locally | `pnpm typecheck`, `eslint`, `prettier` |
| `pnpm audit` | 0 critical, 0 high | 12 remaining (moderate/low) |

## 3. Live-service verified

| Item | Evidence |
|---|---|
| Docker prod build + boot (api, web, postgres, sql-engine) | Built and booted; prod env validation enforced |
| Postgres backup/restore drill | `pg_dump -Fc` 0.76s → loss sim → `pg_restore` 0.58s, zero lost rows — `docs/DEPLOYMENT.md` §8 |
| Session persistence across API restart/redeploy | Session survived 3 image swaps on staging |
| Graceful shutdown | `docker stop` → SIGTERM → `"shutting down"` → clean exit |
| Health/readiness through public nginx | `/health`, `/ready` proxied; web healthcheck fixed (127.0.0.1) |
| Metrics endpoint live | `/api/metrics` returns real counters/histograms/gauges on staging |
| Remote-DB outage resilience | E2E: killed postgres → API survived (pool error guards); previously crashed — fixed |
| Provider outage UX | E2E: dead LLM endpoint → clean error, app usable |
| Oracle live exec | 133/136 cases executed against gvenzl/oracle-free:23 |
| MSSQL live exec | 105/136 cases executed against mssql/server:2022 |
| Auth round-trip in prod container | register→login→me→logout verified through container |

## 4. Not yet verified / partial

| Item | Status | Gap |
|---|---|---|
| **MSSQL exec accuracy** | PARTIALLY VERIFIED (77.2%) | `(col IS NULL)` boolean ORDER BY terms invalid in T-SQL (~15 exec_errors); Unicode→`?` charset mismatches (~8); float-precision comparator diffs (~3) |
| **Oracle exec accuracy** | VERIFIED w/ minor gaps (97.8%) | `NULL` vs `""` empty-string semantics (Oracle has no empty string) — 3 cases |
| **Real-LLM accuracy** | PARTIALLY VERIFIED | Mock baseline 424/424 is deterministic, not representative. Ollama qwen2.5-coder:3b reachable but extremely slow (~5min/gen on this host) and prior live runs scored poorly; OpenAI-compatible provider **unconfigured** (no API key) |
| **GitHub Actions green run** | PARTIALLY VERIFIED | 4 real runs executed; failures found & fixed (pnpm version, allowBuilds, prettier, lint, ci paths). Latest fixes are **local-only — not pushed** per user request, so remote main still shows failures |
| **Schema-free exec accuracy** | PARTIALLY VERIFIED | 26/136 honest baseline — guessed identifiers often can't execute (expected limitation) |
| **Multi-user / concurrent load** | NOT VERIFIED | No load test; single-node assumed |
| **Oracle/MSSQL introspection UX** | PARTIALLY VERIFIED | Adapter-level verified via exec eval; web UI connect flow tested for postgres only |

## 5. Intentionally deferred

| Item | Rationale |
|---|---|
| SSO/OAuth, org accounts, RBAC | Single-service auth accounts only (Phase 19 scope) |
| Tracing (OpenTelemetry), log shipping, alerting rules | Metrics endpoint + structured logs shipped; external observability stack is deployment-specific |
| Read replicas, horizontal scaling, HA failover | Single-node deployment model |
| MongoDB `$lookup` beyond restricted equality form, Oracle/MSSQL advanced analytical parity | Capability matrix documents per-dialect limits |
| CSV export endpoint | Documented in API_CONTRACT as not implemented |
| E2E coverage of remote-DB connect form (all 5 dialects) | API-level connect verified; UI form covered for sqlite upload + postgres API path |

## Known limitations (carry-forward)

- Eval headline numbers use the **mock provider**; real-LLM accuracy will differ.
- Python pytest not run locally (no Python on PATH); CI covers it — sql-engine container healthy.
- Auth is single-service; no SSO.
- `qp-ollama` local model is too slow for full evals on this hardware.
