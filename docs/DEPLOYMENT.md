# Deployment & Rollback Runbook

Verified against the Phase 23 release-candidate build (`text-to-sql-*:rc` images,
`infra/docker-compose.yml` + `infra/docker-compose.prod.yml`).

## Topology

| Service      | Image                    | Port (prod) | Depends on               |
| ------------ | ------------------------ | ----------- | ------------------------ |
| `web`        | `text-to-sql-web`        | 80 → nginx  | `api` (healthy)          |
| `api`        | `text-to-sql-api`        | internal    | `postgres`, `sql-engine` |
| `sql-engine` | `text-to-sql-sql-engine` | internal    | —                        |
| `postgres`   | `postgres:16-alpine`     | internal    | —                        |

`web` is the only published port in production. `postgres` and `sql-engine`
have no host port mappings under the prod overlay.

## 1. Environment configuration

```bash
cp infra/.env.example .env
```

Required for production (`docker-compose.prod.yml` fails fast without them):

- `POSTGRES_PASSWORD` — Postgres superuser password; also embedded in the API
  `DATABASE_URL`. **Must remain stable across deploys**: the official Postgres
  image only applies `POSTGRES_PASSWORD` when the data volume is first
  initialized. Changing it later does not update the existing role password —
  the API will fail with `28P01 password authentication failed` until you
  either restore the old value or run
  `ALTER USER text_to_sql PASSWORD '<new>'` inside the database. To rotate:
  update the role password in Postgres first, then change the env value.
- `SESSION_SIGNING_SECRET` — ≥16 chars, must not start with `dev-only`.
- `CORS_ALLOWED_ORIGINS` — e.g. `https://app.example.com`.

Recommended:

- `AUTH_ACCOUNTS_ENABLED=true` (prod overlay default)
- `METADATA_STORE=postgres` (prod overlay default; sessions/history persist)
- `TRUST_PROXY` — set to your real proxy IPs/CIDRs if fronted by a LB/CDN
- `LLM_PROVIDER` + provider keys — see "LLM providers" below

Boolean flags accept `true/false/1/0/yes/no/on/off`. Invalid values fail API
startup (Zod validation) — this is intentional fail-fast behavior.

## 2. Secret injection

Secrets come from `.env` via compose interpolation (`${VAR:?}` required-vars
abort the deploy if unset). `.env` is git-ignored; never commit it. In a real
deployment prefer a secrets manager and pass values via the environment rather
than a file on disk.

## 3. Database backup (before every deploy)

```bash
# From the postgres container (or any psql client against the DB):
docker exec <postgres-container> pg_dump -U text_to_sql -d text_to_sql \
  --no-owner --no-privileges > backup-$(date +%Y%m%d-%H%M).sql
```

Verified in Phase 23: dump → restore into a scratch database with
`psql -v ON_ERROR_STOP=1` reproduces all tables, indexes, constraints and rows.

## 4. Migration execution

Migrations run **automatically at API boot** when `METADATA_STORE=postgres`
(`apps/api/src/plugins/store.ts` → `runMigrations`). They can also be run
manually:

```bash
DATABASE_URL=postgresql://text_to_sql:<pw>@<host>:5432/text_to_sql \
  pnpm --filter @text-to-sql/api migrate
```

Properties (verified):

- Each `*.sql` file applies in **one transaction** — a mid-file failure rolls
  back completely; nothing partially applies.
- `schema_migrations` tracks applied files; re-runs are no-ops (idempotent).
- All current DDL uses `IF NOT EXISTS` — safe to re-run.
- A corrupted `schema_migrations` table or incompatible pre-existing objects
  fails startup loudly (non-zero exit / container restart loop) rather than
  silently drifting.

**Compatibility:** migrations are additive-only today (new tables/indexes, no
drops/renames). App rollback to the previous image is schema-safe as long as no
future migration removes or renames objects the old code needs. Before rolling
back across a migration boundary, confirm the older image tolerates the newer
schema — when in doubt, restore the pre-deploy backup first.

## 5. Build & deploy

```bash
# Build images (from repo root)
docker build -f infra/docker/api.Dockerfile         -t text-to-sql-api:$TAG .
docker build -f infra/docker/web.Dockerfile         -t text-to-sql-web:$TAG .
docker build -f infra/docker/sql-engine.Dockerfile  -t text-to-sql-sql-engine:$TAG .

# Deploy
docker compose -f infra/docker-compose.yml \
               -f infra/docker-compose.prod.yml up -d
```

Image tags are mutable (`node:22-slim`, `python:3.12-slim`, `nginx:1.27-alpine`)
— for reproducible releases pin digests at build time.

## 6. Health checks & smoke tests

```bash
curl https://<host>/health   # liveness — always 200 while process runs
curl https://<host>/ready    # readiness — 200 only if postgres + sql-engine OK
```

`/ready` returns `{"status":"ready","checks":{"database":"ok","sqlEngine":"ok"}}`
or HTTP 503 with per-dependency status. Container healthchecks use `/health`
(liveness); orchestrators should gate traffic on `/ready`.

Smoke test (no LLM key needed — `mock` provider):

```bash
SID=$(curl -s -X POST https://<host>/api/sessions -H 'content-type: application/json' -d '{}' \
  | python -c "import json,sys;print(json.load(sys.stdin)['data']['sessionId'])")
curl -s -X POST https://<host>/api/schema/upload -F "sessionId=$SID" \
  -F "file=@sample-data/demo.sqlite"
curl -s -X POST https://<host>/api/query/generate -H 'content-type: application/json' \
  -d "{\"sessionId\":\"$SID\",\"dialect\":\"sqlite\",\"question\":\"How many employees are there\"}"
```

## 7. Rollback

Application rollback does **not** touch the database:

```bash
# Retag the previous known-good images and redeploy
docker tag text-to-sql-api:prev text-to-sql-api:rc   # example
docker compose -f infra/docker-compose.yml \
               -f infra/docker-compose.prod.yml up -d
```

- Keep the previous image tags (or registry digests) until the release is signed off.
- Migrations already applied stay applied; they are additive and the previous
  code tolerates them (verify per-release — see §4).
- If a migration itself is suspect: restore the §3 backup into the database
  before redeploying the old image. Never run destructive SQL by hand.
- Session/history data survives API restarts and rollbacks
  (`METADATA_STORE=postgres` — verified: sessions persist across container
  restart).

## 8. LLM providers

| `LLM_PROVIDER`      | Required env                                     | Notes                                 |
| ------------------- | ------------------------------------------------ | ------------------------------------- |
| `mock`              | —                                                | Deterministic; dev/eval only          |
| `anthropic`         | `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`           | Schema metadata only — no rows sent   |
| `openai_compatible` | `OPENAI_COMPATIBLE_API_KEY`/`_BASE_URL`/`_MODEL` | OpenAI, Azure, or compatible endpoint |
| `ollama`            | `OLLAMA_BASE_URL`, `OLLAMA_MODEL`                | Fully local; needs a capable model    |

Only schema metadata (table/column names, types, keys) is sent to providers —
never rows, credentials, or uploaded file contents.

## 9. Known operational gaps (Phase 23 findings)

- `/api/metrics` is unauthenticated and reachable through the web proxy —
  restrict at the edge (IP allowlist / separate listener) if exposed publicly.
- `sql-engine` has no application-level logging; only uvicorn access logs.
- Container healthchecks test liveness (`/health`), not readiness (`/ready`).
- No log shipping/alerting is configured — pino JSON logs go to container
  stdout; aggregate externally (e.g. Docker logging driver → Loki/CloudWatch).
