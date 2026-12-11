# Contributing — QueryPilot

Thanks for helping. This guide covers local setup, the checks every change
must pass, and conventions to match.

---

## 1. Prerequisites

- **Node.js ≥ 22.5** (developed on 24)
- **pnpm ≥ 9** — `corepack enable && corepack prepare pnpm@9 --activate`
- **Python ≥ 3.11** — only for `apps/sql-engine`
- Docker (optional) — for containerized dev (`docker compose up`) and the
  `testdb` profile databases used by integration/eval tests

## 2. Setup

```bash
pnpm install
pnpm build          # packages/* must compile to dist/ before apps can run
pnpm dev            # web (:5173) + api (:4000) in watch mode
```

In a second terminal, start the SQL engine (required for query
validation/DDL parsing — the API calls it at `SQL_ENGINE_URL`):

```bash
cd apps/sql-engine
python -m venv .venv && .venv\Scripts\activate   # Windows
# source .venv/bin/activate                      # macOS/Linux
pip install -r requirements.txt
uvicorn app.main:app --host 127.0.0.1 --port 4100
```

Open http://localhost:5173. `LLM_PROVIDER=mock` (default) needs no API
keys.

For integration tests that touch remote databases, optionally start the
throwaway engines: `docker compose --profile testdb up -d` (MySQL, Mongo,
MSSQL, Oracle — see README §"Optional: live database test services").

## 3. Checks every change must pass

Run the same gates CI runs (`.github/workflows/ci.yml`):

```bash
pnpm format:check   # Prettier — run `pnpm format` to fix
pnpm lint           # ESLint — warnings are tolerated, errors are not
pnpm typecheck      # tsc --noEmit across the workspace
pnpm test:unit      # Vitest unit suites (packages + apps)
pnpm build          # full workspace build
pnpm test:integration   # needs sql-engine on :4100; remote DBs optional
pnpm audit --audit-level=high   # dependency vulnerabilities
```

Python side (from `apps/sql-engine`):

```bash
pip install -r requirements-dev.txt
ruff check app tests
pytest -q
```

`pnpm test:all` chains format + lint + typecheck + unit + integration +
e2e (Playwright suite is scaffolded, not yet populated).

## 4. Conventions

- **TypeScript strict** — no `any` without justification; prefer `import
type` for type-only imports (enforced).
- **No SQL string building in user-facing paths** — the
  `no-restricted-syntax` ESLint rule bans template-literal SQL outside
  approved layers. Parameterized store queries may carry a scoped
  `eslint-disable` with a justification comment (see
  `apps/api/src/store/postgres-store.ts`).
- **Zod at the boundary** — all request bodies are validated with schemas
  in `packages/shared/src/schemas/`; add new endpoints' schemas there so
  web and api share the contract.
- **Errors via `AppError`** — use `ErrorCode` + the standard envelopes
  (`lib/response.ts`); never leak internals in messages.
- **Async store interface** — `MetadataStore` methods return Promises so
  the Postgres implementation slots in transparently; keep call sites
  `await`ed.
- **Tests live next to source** (`*.test.ts` under `src/`) for unit
  coverage; cross-service flows go in `tests/integration/`; the
  production-acceptance journey is `tests/integration/production-acceptance.test.ts`.
- **Formatting** — Prettier is enforced repo-wide; run `pnpm format`
  before committing.
- **Commits** — concise message focused on _why_; include the Devin
  trailer only for agent-generated commits.

## 5. Evaluation harness

NL→SQL quality is measured, not vibes:

- Structural eval: `pnpm --filter @querypilot/query-engine eval`
- Execution eval (real seeded DBs): `pnpm test:integration` — the
  `execution-eval` suite seeds sqlite always and pg/mysql/mongo when
  `QP_EVAL_*` env vars point at reachable instances; unavailable dialects
  are reported as skipped, never counted as passed.
- Benchmark: `packages/query-engine/eval/benchmark.ts`.

When you change generation behavior, regenerate expectations only via the
provided `gen-expected.ts` tooling and review the diff — never hand-edit
`expected-results.json`.

## 6. Security-sensitive changes

Anything touching auth, the validator, host-guard, sensitive-column
handling, or credential flow **must** include tests and a note in the PR
description. Read `docs/THREAT_MODEL.md` controls T1–T19 and
`docs/SECURITY.md` first — several "simplifications" re-open closed
findings (e.g. Phase 18's identifier/literal hardening).

## 7. Reporting issues

Use GitHub Issues. For security vulnerabilities, do **not** file a public
issue — see `docs/SECURITY.md` §9 and contact the maintainers directly.
