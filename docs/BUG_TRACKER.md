# QueryPilot — Bug Tracker

Every entry below was reproduced against real running code, fixed, covered
by a regression test, and re-verified. Bugs from earlier passes are listed
in the (since-removed) remaining-implementation audit; this file covers
the full-project audit pass.

**Baseline before this pass:** 154 unit + 30 integration + 34 Python tests passing.

## BUG-001 — Rate limiting registered but never enforced (HIGH / P1)

- **Component:** `apps/api` query + schema routes
- **Reproduction:** API started with `RATE_LIMIT_GENERATE_PER_MINUTE=5`; 15 rapid
  `POST /api/query/generate` calls returned `200` x15.
- **Root cause:** `@fastify/rate-limit` was registered with `global: false`, but no
  route ever passed `config.rateLimit`, so the three documented
  `RATE_LIMIT_*_PER_MINUTE` env vars had no runtime effect.
- **Fix:** per-route `config.rateLimit` on generate, follow-up, execute, upload.
- **Regression test:** `tests/integration/rate-limit-enforcement.test.ts`
  (mutation-checked: fails with `[200,200,200,200,200]` against the pre-fix code,
  passes after).

## BUG-002 — Rate-limit rejections surfaced as 500 (MEDIUM / P2)

- **Root cause:** the plugin throws a plain `Error` with `.statusCode = 429`; the
  central error handler only knew `AppError`, so it fell to the generic 500 branch
  (and logged it as an unhandled error).
- **Fix:** `apps/api/src/plugins/error-handler.ts` maps it to `429 RATE_LIMITED`
  with `retryAfterSeconds`.
- **Verified:** live run returned `429` + `{"error":{"code":"RATE_LIMITED"...}}`.

## BUG-003 — IP-only rate-limit keying conflates unrelated sessions (MEDIUM / P2)

- **Reproduction:** after fixing BUG-001 with default keying, 7 of 30 integration
  tests failed with `429` because independent sessions share one IP.
- **Fix:** `apps/api/src/lib/rate-limit-key.ts` keys on `sessionId` (falling back to
  IP) via `hook: "preHandler"`. Upload is multipart (sessionId not available
  pre-handler), so it stays IP-keyed and its default was raised 10 -> 30/min.
- **Tests:** `rate-limit-key.test.ts` (5) + a two-sessions-same-IP integration test.

## BUG-004 — Uploaded files survive session expiry (HIGH / P1, privacy)

- **Reproduction (live):** upload `demo.sqlite`, let the session expire, `GET` the
  session -> `401`, but the file was still on disk (1 file). An abandoned session was
  never cleaned at all, since expiry was only detected lazily on access and only
  purged store metadata.
- **Fix:** `apps/api/src/lib/session-reaper.ts` (expiry purges metadata AND files;
  orphaned workspaces swept at startup and every 60s), plus the lazy path in
  `session-guard.ts` now deletes the workspace.
- **Tests:** `session-reaper.test.ts` (5, hermetic). The lazy-expiry case was
  confirmed failing before the guard fix.
- **Verified (live):** upload 200 -> 1 file; after expiry 401 -> 0 files; a planted
  2-hour-old orphan directory was removed by the startup sweep.

## BUG-005 — `WORKSPACE_TTL_HOURS` validated but never used (MEDIUM / P2)

- **Root cause:** documented as "temp files deleted after N hours regardless of
  session state"; the env var was parsed by `env.ts` and read nowhere.
- **Fix:** the reaper enforces it; a session past the cap loses its files and
  reverts to "no database attached" (`executionAllowed=false`, `schemaId=null`).
- **Test:** `session-reaper.test.ts` "honors WORKSPACE_TTL_HOURS".

## Test-quality finding

`rate-limit-enforcement` was first written as a "unit" test but needs the real
sql-engine (DDL parsing), so it could not run hermetically; moved to
`tests/integration/`.

## Process note

Midway through this pass the sandbox was reset and uncommitted work was lost. The
project was restored from the last delivered zip, the baseline re-verified
(154/30/34), and BUG-001–003 re-applied and re-verified from scratch.
