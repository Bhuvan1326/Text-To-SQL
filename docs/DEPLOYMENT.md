# Deployment Guide — QueryPilot

QueryPilot ships as four containers: `web` (nginx + SPA), `api` (Fastify),
`sql-engine` (Python/FastAPI, internal only), and `postgres` (metadata
store). All orchestration lives in `infra/docker-compose.yml` with a
production overlay in `infra/docker-compose.prod.yml`.

---

## 1. Prerequisites

- Docker Engine ≥ 24 with Compose v2 (or Docker Desktop).
- A host with ≥ 2 GB RAM available to containers.
- For remote-database features: network reachability from the `api`
  container to the target databases (they are **not** proxied through the
  web tier).

## 2. Configuration

```bash
cp infra/.env.example infra/.env     # or .env at repo root for dev
```

Production requires (the API refuses to boot without them):

| Variable                 | Notes                                                                                                               |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`               | `production` (set by the prod overlay)                                                                              |
| `SESSION_SIGNING_SECRET` | `openssl rand -hex 32` — real random secret                                                                         |
| `POSTGRES_PASSWORD`      | Replaces the dev default `querypilot`                                                                               |
| `METADATA_STORE`         | `postgres` (set by the prod overlay)                                                                                |
| `CORS_ALLOWED_ORIGINS`   | Public origin(s) of the web app, e.g. `https://querypilot.example.com`                                              |
| `TRUST_PROXY`            | Proxy IPs/CIDRs allowed to supply `X-Forwarded-For` (default trusts private ranges — correct for the bundled nginx) |

See [`ENVIRONMENT.md`](ENVIRONMENT.md) for the full reference.

## 3. Deploy

```bash
# From the repo root
docker compose -f infra/docker-compose.yml -f infra/docker-compose.prod.yml up -d --build
```

Compose merges the overlay: Postgres loses its published port (`ports:
!reset` — a plain empty list would _not_ clear it, since Compose appends
port sequences), the API is likewise unpublised and reachable only inside
the compose network, `web` publishes only port 80 (`!override` replaces
the dev `8081` mapping), the API gets `NODE_ENV=production`,
`METADATA_STORE=postgres`, auth enabled, and the hardened proxy/CORS
settings. `!reset`/`!override` require Docker Compose ≥ 2.24.

nginx proxies `/api/*` **and** the bare `/health` + `/ready` paths to the
API — the documented verification curls below work against the public
origin. On first boot the API runs pending SQL migrations automatically
(`apps/api/src/db/migrations/`, tracked in `schema_migrations`) before
serving traffic — no manual step is required. To run them by hand:

```bash
docker compose exec api node dist/db/migrate-cli.js   # inside the api container
# or from a checkout:
DATABASE_URL=postgresql://... pnpm --filter @querypilot/api migrate
```

### Verify

```bash
curl https://<host>/health    # liveness — always fast, no deps
curl https://<host>/ready     # readiness — sql-engine + (postgres mode) DB checks, 503 on failure
curl https://<host>/api/metrics  # Prometheus metrics (see §9)
```

The api container also has a Docker `HEALTHCHECK` against `/health`;
Compose `depends_on: service_healthy` gates `web` on it.

## 4. Database backups & metadata recovery

**What Postgres holds:** user accounts (scrypt password hashes), session
metadata, approved schema snapshots (structure only — never row data),
generated-query records, sensitive-approval grants, opt-in history.

**What it does NOT hold:** uploaded files, imported SQLite copies,
remote-DB credentials (memory-only), or any user row data. Losing the
volume loses accounts/sessions/history — no customer data is at risk.

### Backup (recommended: nightly `pg_dump`)

```bash
docker compose exec postgres \
  pg_dump -U querypilot -d querypilot -Fc -f /tmp/querypilot-$(date +%F).dump
# copy /tmp/querypilot-*.dump off-host (volume or object storage)
docker cp <postgres-container>:/tmp/querypilot-*.dump ./backups/
```

> Windows/Git-Bash note: MSYS path conversion can mangle the in-container
> `-f /tmp/...` argument — prefix the command with `MSYS_NO_PATHCONV=1` or
> use `//tmp/...`.

Schedule via cron/systemd timer on the host. Retain ≥ 7 daily + 4 weekly
dumps. Test restores quarterly (§7 checklist).

### Restore

```bash
docker compose stop api web
docker compose exec postgres psql -U querypilot -d postgres \
  -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='querypilot'"
docker compose exec postgres dropdb -U querypilot querypilot
docker compose exec postgres createdb -U querypilot querypilot
docker compose exec postgres pg_restore -U querypilot -d querypilot /tmp/<dump>.dump
docker compose start api web
```

`schema_migrations` travels with the dump, so restored databases report
no pending migrations.

### Metadata-only recovery without a dump

If Postgres is lost entirely: set `METADATA_STORE=memory` temporarily to
restore service (all sessions/accounts/history are gone — users must
re-register), then restore the dump and switch back. This is a degraded
mode, not a substitute for backups.

## 5. Migrations

- Location: `apps/api/src/db/migrations/*.sql`, applied in filename
  order, each in its own transaction with a `schema_migrations` row.
- **Forward-only by convention.** Write new migrations as new numbered
  files; never edit an applied file (its checksum isn't tracked — treat
  applied files as immutable).
- Rollback strategy: restore from the pre-deploy `pg_dump` (§4). There
  is intentionally no `down` migration — schema changes here are
  additive (new tables/columns) and old code tolerates them.
- CI validates that migrations apply cleanly against a fresh Postgres on
  every run (see `.github/workflows/ci.yml`).

## 6. Deployment & rollback

Images are immutable tags built by CI (`querypilot-api`, `querypilot-web`,
`querypilot-sql-engine`). Roll back by redeploying the previous image
digest/tag:

```bash
docker compose -f infra/docker-compose.yml -f infra/docker-compose.prod.yml \
  up -d --no-build    # after pinning image tags/digests in the compose file or registry
```

Because migrations are forward-only and additive, rolling the **API**
back is safe without touching the database. Rolling back across a
migration that _removed_ columns would not be — don't ship destructive
migrations without a dump first.

## 7. Reliability notes (honest scope)

- **Restart behavior:** all services `restart: unless-stopped`
  (dev) / `always` (prod). API state that matters lives in Postgres;
  in-memory mode loses sessions on restart by design.
- **Graceful shutdown:** the API clears its reaper interval and closes
  Fastify (which drains connections and ends the pg pool) on
  SIGTERM/SIGINT; Docker's stop grace period applies.
- **Crash cleanup:** remote DB connections are session-scoped and
  idle-reaped (`DB_CONNECTION_IDLE_TIMEOUT_MINUTES`); a crashed API
  drops its sockets — target DBs see disconnects, no leaked sessions.
- **Provider outage:** LLM failures return `502 PROVIDER_UNAVAILABLE`;
  the API keeps serving (verified by the acceptance suite). The mock
  provider is the zero-dependency fallback for dev/air-gapped use.
- **Database outage:** `/ready` reports `database: error` (503) when
  `METADATA_STORE=postgres` and Postgres is unreachable; requests fail
  fast rather than hanging (pg pool `connectionTimeoutMillis` default).
- **HA claim:** none — this is a single-node Compose deployment. For HA
  you would need managed Postgres + replicated API replicas behind a LB;
  that architecture is not implemented or claimed here.

## 8. Backup/restore drill record

Executed against an isolated staging project (`docker compose -p
qpstaging … -f docker-compose.prod.yml`), never a production database.

| Step                                 | Result                                                                             |
| ------------------------------------ | ---------------------------------------------------------------------------------- |
| Stack boot (prod overlay)            | ✅ all four services healthy; only `web:80` published                              |
| Seed data                            | 1 user, 1 session (userId-stamped), 1 schema, 3 queries, 1 history row             |
| `pg_dump -Fc`                        | ✅ 13,928-byte custom archive in **0.76 s**; `pg_restore --list` verified (35 TOC) |
| Simulated loss (`dropdb`+`createdb`) | ✅ 0 tables remained                                                               |
| `pg_restore`                         | ✅ **0.58 s**; all 7 tables restored                                               |
| Row-level integrity                  | ✅ `diff` of pre/post row dumps: **identical** (zero lost records)                 |
| App restart + `/ready`               | ✅ `database: ok, sqlEngine: ok`                                                   |
| Login with restored credentials      | ✅ scrypt hash survived; session + history readable                                |
| `schema_migrations`                  | ✅ restored with dump — no pending migrations                                      |

**Measured timings (this dataset, ~14 KB dump):** backup 0.76 s, restore
0.58 s, API restart-to-healthy ~15 s. These are drill measurements, not
SLOs — real RPO is bounded by backup schedule frequency; real RTO grows
with dump size and should be re-measured before go-live on production
data volumes.

**Issues found and fixed during the drill:**

1. `docker-compose.prod.yml` used `ports: []` expecting to unpublish
   Postgres — Compose appends port sequences, so 5432 stayed published
   (and `web` published both 8081 and 80). Fixed with `!reset`/`!override`
   tags; the API port is now also unpublised in production.
2. `web.nginx.conf` proxied only `/api/*`, so the documented public
   `/health` + `/ready` checks returned SPA HTML. Added exact-match
   locations proxying to the API.

## 9. Monitoring & alerting

`GET /api/metrics` exposes Prometheus text format (no auth — restrict at
the proxy if needed). Point any scraper at it; suggested alerts:

| Signal                       | Metric                                               | Suggested alert          |
| ---------------------------- | ---------------------------------------------------- | ------------------------ |
| API down                     | `up` (scrape target) / `/ready` 503                  | page                     |
| HTTP error rate              | `rate(qp_http_requests_total{status_class="5xx"})`   | >1% over 5m              |
| Dependency failure           | `/ready` non-200                                     | page                     |
| LLM provider failures        | `rate(qp_llm_provider_calls_total{result="error"})`  | >5% over 10m             |
| Semantic validation failures | `rate(qp_semantic_validation_failures_total)`        | investigate upward trend |
| Query timeouts               | `rate(qp_query_timeouts_total)`                      | >0 sustained             |
| DB connection saturation     | `qp_db_connections_active / qp_db_connections_limit` | >80%                     |
| Rate-limit pressure          | `rate(qp_rate_limit_rejections_total)`               | investigate source       |
| Memory growth                | `qp_process_resident_memory_bytes`                   | >80% of container limit  |
| Event-loop lag               | `qp_nodejs_eventloop_delay_p99_ms`                   | >100ms sustained         |

Troubleshooting: correlate `requestId` (response header `x-request-id`)
with pino logs (`docker compose logs api`); every log line carries the
same ID. `/ready` reports per-dependency status (`database`,
`sqlEngine`). Metric labels never contain credentials, session IDs,
query text, or row data — safe to ship to a central Prometheus/Grafana.

Access policy: `/api/metrics` is currently unauthenticated (it exposes
only aggregate counters/histograms/gauges with bounded labels — no
session, tenant, SQL, or row data). If the deployment requires it,
deny the path at the reverse proxy and scrape from inside the compose
network:

```yaml
# prometheus.yml — scrape inside the docker network
scrape_configs:
  - job_name: querypilot
    metrics_path: /api/metrics
    static_configs:
      - targets: ["api:4000"] # compose service name, not the public URL
```

Verified behaviors (Phase 21): counters increment under load; histograms
record real latencies; `/api/metrics` stays 200 during a Postgres outage
while `/ready` correctly reports 503; label cardinality is bounded
(method × route × status-class × dialect × schema-mode × result).

Initial alert thresholds above are recommendations, not SLA guarantees —
tune after a burn-in period.

## 10. Production release checklist

- [ ] `SESSION_SIGNING_SECRET` and `POSTGRES_PASSWORD` are real secrets (not the examples).
- [ ] `NODE_ENV=production`, `METADATA_STORE=postgres`, `AUTH_ACCOUNTS_ENABLED` as decided.
- [ ] `CORS_ALLOWED_ORIGINS` lists only the real web origin(s).
- [ ] `TRUST_PROXY` matches the actual proxy topology.
- [ ] `/health` and `/ready` return 200 through the public URL.
- [ ] A `pg_dump` backup exists and a restore has been tested (§4).
- [ ] `pnpm audit --audit-level=high` clean; CI green on the release commit.
- [ ] Rollback image tag identified and documented.
