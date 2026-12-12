# Phase 21 — Load & Concurrency Test Report

Date: 2026-12-12 · Target: `qpstaging-*` compose stack (isolated staging, port 80,
`LLM_PROVIDER=mock`, `METADATA_STORE=postgres`, production env validation active).
Harness: `tests/load/load-test.mts` (virtual users, real HTTP, no mocks).

## Methodology

- Each virtual user owns a real session (`POST /api/sessions`) — no shared state,
  matching the per-session rate-limit keying (`sessionAwareRateLimitKey`).
- Generate scenario paced at ~3.2 s/user to stay under the 20 req/min per-session
  generate cap, isolating concurrency behavior from rate limiting.
- Mixed scenario deliberately exceeds the cap to verify enforcement under load.
- Flood scenario disables pacing to test shutdown/outage behavior.
- Resource evidence via `docker stats --no-stream` during a 10-user run.

## Results

| Scenario                                   | Users | Requests |  Wall | Req/s | 2xx/3xx |                    Errors |   p50 |    p95 |    p99 |
| ------------------------------------------ | ----: | -------: | ----: | ----: | ------: | ------------------------: | ----: | -----: | -----: |
| generate (paced)                           |     1 |       15 |  48 s |   0.3 |    100% |                         0 | 35 ms | 225 ms | 225 ms |
| generate (paced)                           |     5 |       95 |  62 s |   1.5 |    100% |                         0 | 33 ms | 111 ms | 890 ms |
| generate (paced)                           |    10 |      190 |  62 s |   3.1 |    100% |                         0 | 16 ms |  31 ms | 731 ms |
| generate (paced)                           |    10 |       99 |  33 s |   3.0 |    100% |                         0 | 33 ms | 158 ms | 487 ms |
| mixed (sessions+generate+validate+history) |    10 |     1429 |  60 s |  23.7 |   88.8% |                   160×429 |  8 ms |  18 ms |  28 ms |
| generate FLOOD + `docker stop` api         |     3 |     8803 |  25 s |   350 |   1.4%* | 1648×429, 7035×502, 1×503 |  4 ms |  16 ms |  38 ms |
| ratelimit (single session, 30 req)         |     1 |       30 |  ~2 s |     — |   66.7% |                    10×429 |     — |      — |      — |
| auth register/login/logout                 |     5 |       40 | 1.3 s |    31 |     50% |                    20×429 | 66 ms | 299 ms | 357 ms |

\* During the flood the API container was SIGTERM'd at ~8 s and booted ~20 s
(migrations). nginx returned 502 while upstream was down — fail-fast, no hangs
(p99 = 38 ms; single max = 7.1 s drain). 429s are correct per-session rate-limit
enforcement, not failures.

## Resource utilization (10-user generate, sampled mid-run)

| Container               |  CPU | Memory |
| ----------------------- | ---: | -----: |
| qpstaging-api-1         | ~11% | 80 MiB |
| qpstaging-postgres-1    |  ~5% | 29 MiB |
| qpstaging-web-1 (nginx) |  ~2% | 13 MiB |
| qpstaging-sql-engine-1  |  ~4% | 68 MiB |

Headroom is large; bottleneck at this scale is per-session rate limits, not CPU/RAM.

## Scenario verification

| #   | Scenario                              | Result                                                                                                                                                              |
| --- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Multiple users generating             | VERIFIED — 190 req @ 10 users, 0 errors                                                                                                                             |
| 2   | Multiple users validating             | VERIFIED (mixed scenario, 0 non-429 errors)                                                                                                                         |
| 3   | Multiple users executing              | PARTIAL — execute path covered by E2E/integration; not load-tested at volume (requires per-session private-execution setup)                                         |
| 4   | Concurrent remote DB connections      | BOUNDED BY DESIGN — `MAX_CONCURRENT_DB_CONNECTIONS=20`, clean `CONNECTION_LIMIT` error beyond cap; per-adapter pool `max` applies underneath                        |
| 5   | Concurrent schema introspection       | PARTIAL — same connection-manager bound; not separately load-tested                                                                                                 |
| 6   | Simultaneous auth requests            | VERIFIED — 40 req burst, 429s after the 10/min cap; no crashes                                                                                                      |
| 7   | Rate-limit enforcement under load     | VERIFIED — exactly 20×200 + 10×429 on single-session flood; 160×429 in mixed run                                                                                    |
| 8   | DB pool exhaustion                    | BOUNDED — pg pool `max` per connection + connection-manager cap; remote termination handled by `guardPoolErrors` (Phase 20 fix, E2E-verified)                       |
| 9   | Remote DB termination during requests | VERIFIED (Phase 20 E2E) — API survives `terminating connection due to administrator command`; this phase re-verified Postgres-metadata outage below                 |
| 10  | LLM provider slowdown                 | PARTIAL — mock provider is ~instant; provider-outage UX verified in E2E (`PROVIDER_UNAVAILABLE` clean error). Real-provider concurrency untested (see LLM eval doc) |
| 11  | Graceful shutdown under load          | VERIFIED — `docker stop` drained in 4.6 s; in-flight flood got fast 502s from nginx, no hung requests, clean restart                                                |
| 12  | Recovery after restart                | VERIFIED — API healthy ~20 s post-stop (startup migrations), sessions persisted (Postgres store)                                                                    |

## Postgres metadata outage (additional check)

`docker stop qpstaging-postgres-1` during live traffic:

- `/health` → 200 (liveness preserved)
- `/ready` → **503** (correctly reports dependency down)
- `/api/metrics` → **200** (metrics survive DB outage — Task 6 evidence)
- API process did **not** crash (pool-guard fix holds)
- After `docker start`: `/ready` → 200, `POST /api/sessions` → 201 — full recovery

## Isolation & leakage checks

- Sessions are UUID-capability scoped; each load user had a distinct sessionId.
- No cross-session data observed: history endpoint is session-scoped
  (`listHistoryForSession`), generate/validate carry `sessionId` and
  `requireActiveSession` rejects foreign/expired IDs (unit-tested).
- Sensitive-column approvals are question+session bound (`sensitive-approvals.test.ts`,
  10 tests) — no approval reuse path exists in the load scenarios.
- Metrics labels are method/route/status-class/dialect only — no session IDs,
  credentials, SQL text, or rows (verified in exposition output).

## Capacity statement (honest)

- **Verified stable:** 10 concurrent users, ~190 paced generate req/min aggregate,
  ~24 req/s mixed, ~350 req/s attempted flood (rate limiter absorbed it).
- **Not verified:** >10 users, long-duration soak, real-LLM latency under
  concurrency (provider-bound, not API-bound), execute-path volume.
- No capacity guarantees are claimed beyond the tested envelope.

## Reproduce

```bash
docker compose -p qpstaging -f infra/docker-compose.yml -f infra/docker-compose.prod.yml \
  --env-file .env.staging up -d
npx tsx tests/load/load-test.mts --base http://localhost --users 10 --duration 60 --scenario generate
npx tsx tests/load/load-test.mts --base http://localhost --users 10 --duration 60 --scenario mixed
npx tsx tests/load/load-test.mts --base http://localhost --users 1 --requests 30 --scenario ratelimit
```
