# Security Guide — QueryPilot

This document is the operational security reference: what controls exist,
how to configure them, and what to monitor. The full threat analysis is in
[`THREAT_MODEL.md`](THREAT_MODEL.md) (controls T1–T19); the Phase 18 audit
with findings and fixes is in [`SECURITY_AUDIT.md`](SECURITY_AUDIT.md).

---

## 1. Security architecture at a glance

```
Untrusted input                Trust boundaries                    Protected assets
─────────────────             ─────────────────                   ────────────────
NL question ──────────────▶   query-engine (IR build)  ──┐
generated SQL ───────────▶   semantic validator        │
edited SQL ──────────────▶   sql-engine (SQLGlot,      │   schema snapshots
uploaded files ──────────▶   Python, internal-only)    │   (structure only)
remote DB creds ─────────▶   connection-manager        │   session/workspace
cookies ─────────────────▶   signed-cookie auth        ┘   (ephemeral)
```

- The **LLM never executes anything** — generation and execution are
  separate code paths; only the execute endpoint talks to data, and only
  after independent re-validation.
- **Row data never reaches the LLM** — only a trimmed, sensitive-column-
  filtered schema slice.
- **All generated SQL is untrusted** until it passes the sql-engine
  AST allow-list (SELECT-only, single statement, authorized identifiers,
  injected row limit) — and it is re-validated server-side at execution.
- **MongoDB** uses a strict pipeline allow-list validator plus a
  restricted `$lookup` form (equality join or recursively validated
  pipeline).

## 2. Authentication & sessions

| Control           | Detail                                                                                                                                                                   |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Guest mode        | Sessions are unguessable UUIDs addressed in request bodies — capability URLs, no ambient cookie.                                                                         |
| Accounts (opt-in) | `AUTH_ACCOUNTS_ENABLED=true` → register/login/logout/me. Passwords hashed with **scrypt** (per-user salt, `scrypt$N$r$p$salt$hash`), verified with `timingSafeEqual`.    |
| Auth cookie       | Signed (`SESSION_SIGNING_SECRET`), httpOnly, SameSite=Lax, `Secure` in production, TTL = `SESSION_TTL_HOURS`. Cookie value is the user ID — forgery requires the secret. |
| Login hardening   | Per-IP rate limit (`AUTH_RATE_LIMIT_PER_MINUTE`); identical `401` for unknown email vs wrong password (no enumeration); email normalized to lowercase.                   |
| Session stamping  | `POST /api/sessions` with a valid auth cookie sets `session.userId`; the field is exposed in the session view for transparency.                                          |
| Isolation         | No endpoint enumerates users' sessions or history; cross-user access requires the session UUID. Approval grants are session- and question-bound (verified by tests).     |

## 3. Transport & browser hardening

- CORS: explicit `CORS_ALLOWED_ORIGINS` allow-list with credentials —
  never `*` in production.
- Cookies: `@fastify/cookie` HMAC signing; `Secure` flag follows
  `NODE_ENV`.
- Security headers on the web tier (nginx): `X-Content-Type-Options:
nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy:
strict-origin-when-cross-origin` (`infra/docker/web.nginx.conf`).
- `trustProxy` is configurable (`TRUST_PROXY`) and defaults to
  private/loopback ranges only — client IPs can't be spoofed via
  X-Forwarded-For from the open internet (rate-limit keys derive from it).
- Request body cap: `API_BODY_LIMIT_BYTES` (default 1 MiB); multipart
  uploads have separate size/row/file-count limits.

## 4. Database & query safety

- **Read-only execution**: remote adapters wrap work in read-only
  transactions / equivalent; the validator rejects non-SELECT, multi-
  statement, and unauthorized-identifier SQL at generation _and_ again at
  execution time (edited queries are re-validated — never trust a
  round-tripped string).
- **SSRF guard**: remote-connection hosts are checked against
  private/loopback/link-local ranges unless explicitly allowed
  (`packages/database-adapters/src/shared/host-guard.ts`).
- **Credential handling**: remote DB passwords live only in the
  connection-manager's memory for the session; never persisted, never
  logged (pino redact paths cover `*.password`, `*.apiKey`, `*.token`,
  `*.secret`, `*.connectionString`, `*.DATABASE_URL`,
  `*.SESSION_SIGNING_SECRET`).
- **Identifier/literal hardening**: emitted SQL quotes identifiers per
  dialect and escapes literals (verified against MySQL backslash
  semantics in Phase 18); schema-derived names reaching LLM prompts are
  sanitized.
- **Sensitive columns**: detected by name patterns, excluded from model
  context by default; use requires a server-issued, single-use,
  session+question-bound approval grant.

## 5. Upload & workspace safety

- Magic-byte detection (SQLite header), not extension trust; CSV/JSON go
  through a pending-approval flow before becoming queryable.
- Per-session ephemeral workspaces under `WORKSPACE_ROOT`, TTL-reaped
  (`WORKSPACE_TTL_HOURS`) and deleted on session delete.
- Row/file/size caps on imports (`UPLOAD_MAX_*`).

## 6. Rate limiting & abuse controls

- Per-route limits: generate/execute/upload (`RATE_LIMIT_*_PER_MINUTE`),
  auth (`AUTH_RATE_LIMIT_PER_MINUTE`), connections.
- Session-aware keys where `sessionId` exists; per-IP otherwise.
- Global rate-limit plugin registered with `global: false` — limits are
  opt-in per route (all sensitive routes have them).

## 7. Secrets & configuration

- `SESSION_SIGNING_SECRET` mandatory-and-non-default in production
  (enforced at boot).
- `.env` is gitignored; `infra/.env.example` is the only committed template.
- Dependency posture: `pnpm audit --audit-level=high` reports **0
  critical/high** findings as of Phase 18 (after upgrading Fastify 4→5,
  mongodb 6→7, zod→4-compatible surface, react-router-dom→7, plus a scoped
  `fast-uri` override). A small number of low/moderate transitive findings
  remain — re-run `pnpm audit` before each release.

## 8. Logging & monitoring

- Structured pino logs with redaction (see §4); every response carries a
  `requestId` for correlation.
- `/health` (liveness) and `/ready` (dependency-aware readiness, 503 on
  failure) for orchestrator probes — proxied publicly by nginx.
- `GET /api/metrics` — Prometheus text exposition (Phase 20). Series:
  `qp_http_requests_total` / `qp_http_request_duration_seconds` (by
  method/route-pattern/status-class), `qp_api_errors_total{code}`,
  `qp_rate_limit_rejections_total{route}`, `qp_llm_provider_calls_total`
  - `qp_llm_provider_duration_seconds{provider}`,
    `qp_query_generations_total` + `qp_query_generation_duration_seconds`
    `{dialect,schema_mode,result}`, `qp_semantic_validation_failures_total`,
    `qp_query_executions_total{dialect,result}` +
    `qp_query_execution_duration_seconds`, `qp_query_timeouts_total`,
    `qp_db_connections_active|limit`, `qp_db_connection_attempts_total`
    `{dialect,op,result}`, and process gauges (memory, uptime, load,
    event-loop delay p50/p99). **Label cardinality is fixed** — route
    patterns, not raw URLs; no session IDs, users, questions, SQL, or rows.
    The endpoint itself is excluded from HTTP metrics to avoid scrape noise.
    If public exposure is undesirable, deny `/api/metrics` at the reverse
    proxy and scrape inside the compose network instead.
- Security-relevant events logged: failed logins (generic), unsafe-query
  rejections, approval grants issued/consumed, session purges.

## 9. Operational checklist

- [ ] `NODE_ENV=production`, real `SESSION_SIGNING_SECRET`, real
      `POSTGRES_PASSWORD`.
- [ ] `AUTH_ACCOUNTS_ENABLED` decided deliberately (off = guest-only).
- [ ] `CORS_ALLOWED_ORIGINS` = exact public origins only.
- [ ] `TRUST_PROXY` matches actual proxy topology.
- [ ] `pnpm audit --audit-level=high` clean in CI.
- [ ] Backups of the Postgres metadata volume scheduled + restore tested
      (see DEPLOYMENT.md §4).
- [ ] Remote-DB targets reachable only from the api container's network
      segment; host-guard defaults unchanged.

## 10. Known limitations (honest)

- Session capability URLs mean anyone holding a `sessionId` can use that
  session — treat IDs as secrets; they are unguessable UUIDs and are
  never listed by any endpoint.
- No account lockout beyond rate limiting; no MFA; no password reset
  flow — auth is intentionally minimal for this deployment model.
- Single-node Compose deployment — no HA claims (see DEPLOYMENT.md §7).
- `SESSION_COOKIE_NAME`/`qp_session` is reserved but unused; session
  state is server-side keyed by UUID.
