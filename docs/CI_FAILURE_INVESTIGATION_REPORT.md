# CI Failure Investigation Report

Date: 2026-12-12 · HEAD: `2d09d27` · Scope: all GitHub Actions failures on `main`
· All fixes local-only; nothing pushed by the agent.

## 1. Executive summary

**Five independent CI defects** were found across two failure waves and all
are fixed at root cause with local verification:

| #   | Failure                                                                                  | Root cause                                                                                                                                                                                              | Fix                                                                                                                                                    |
| --- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | `prettier --check .` — 17 files (20 locally)                                             | Formatting drift: comment-strip artifacts, CRLF vs `endOfLine:"lf"`, never-formatted Phase-21 code                                                                                                      | `prettier --write` on exactly the flagged files (whitespace only)                                                                                      |
| 2   | `ModuleNotFoundError: No module named 'app'`                                             | `08ae0a7` removed `cd apps/sql-engine` from the start step but added `working-directory:` only to install                                                                                               | `working-directory: apps/sql-engine` on the start step                                                                                                 |
| 3   | `pnpm audit --audit-level=high` (latent)                                                 | New CVEs against pinned devDeps: vitest/tinypool (critical), cross-spawn, js-yaml, brace-expansion, source-map-js                                                                                       | vitest ^4.1.12, playwright 1.55.1, vite 6.4.6, pnpm overrides, +@types/node                                                                            |
| 4   | `packages/security typecheck: TS2307 '@querypilot/shared'` (+ implicit-any, web SIGTERM) | `tsc -p --noEmit` cannot resolve workspace deps without pre-built `dist/` — clean CI checkout has none; project-reference source redirect does not apply to package-specifier resolution under NodeNext | `typecheck` scripts → `tsc -b tsconfig.json` (build mode builds composite references in order, then checks)                                            |
| 5   | Integration: 20 failed — `ENOENT sample-data/demo.sqlite` + cascading assertion failures | `*.sqlite` is gitignored; fixture was never committed and nothing generated it in CI                                                                                                                    | `globalSetup` in vitest integration + Playwright configs regenerates the fixture deterministically via the existing `sample-data/generate-demo-db.mjs` |

**Every CI-equivalent command now passes locally**, including from a simulated
clean checkout (all `dist/` + `*.tsbuildinfo` removed before typecheck).

## 2. Prettier

- **Why 17 files failed (20 locally):** three drift sources — (a) leftover
  doubled blank lines from the comment-strip, (b) CRLF line endings vs
  `endOfLine:"lf"` in `.prettierrc.json` (3 files were CRLF-only locally,
  explaining the count delta), (c) Phase-21 code never formatted.
- **Config verified:** `.prettierrc.json` (printWidth 100, semi, double
  quotes, no trailing commas, `endOfLine:"lf"`), `.prettierignore` intact,
  prettier **3.9.6** resolved from the committed lockfile — identical to CI.
  No version/config discrepancy; genuine content drift.
- **Fix:** `prettier --write` on exactly the flagged files. Diffs inspected —
  line-wrap/blank-line/arrow-paren reflows only; no comments restored, no
  behavior change, no unrelated churn.
- **Verification:** `pnpm exec prettier --check .` → _"All matched files use
  Prettier code style!"_ — zero warnings.

## 3. TypeScript workspace

- **Root cause:** every package `typecheck` script was
  `tsc -p tsconfig.json --noEmit`. Workspace deps resolve via package.json
  `types: ./dist/index.d.ts`, which exists only after `pnpm build`. All 8
  tsconfigs are `composite: true` with proper `references`, but plain
  `tsc -p` does **not** build references and the project-reference source
  redirect does not engage for bare `@querypilot/*` specifiers under
  `moduleResolution: NodeNext`. Locally it always passed because stale
  `dist/` existed; CI's clean checkout exposed it. The implicit-any on
  `pattern` was a cascade of the unresolved module, not a separate defect.
- **Why it surfaced now:** the format:check failure previously aborted the
  `checks` job before typecheck ever ran — this was the first run to reach it.
- **Fix:** all 7 workspace `typecheck` scripts changed to
  `tsc -b tsconfig.json`. Build mode traverses `references` in dependency
  order (emitting gitignored `dist/` + `*.tsbuildinfo`, both already
  ignored), then type-checks — the architecture the tsconfigs were designed
  for. `apps/web` keeps `noEmit: true` and is respected by `-b`.
- **Verified from clean state** (all `dist/` + `*.tsbuildinfo` deleted):
  `pnpm -r --filter=./apps/web --filter=./apps/api --filter=./packages/* typecheck`
  → all 7 projects `Done`, including `apps/web` (the reported SIGTERM was
  pnpm terminating the recursive run after the security failure).

## 4. Python SQL engine

- **Root cause:** `08ae0a7` ("fix ci sql-engine paths") deleted
  `cd apps/sql-engine` from the start step while adding
  `working-directory:` only to the install step → `uvicorn app.main:app`
  ran from repo root; `app/` exists only under `apps/sql-engine/` and is
  not pip-installed.
- **Fix:** one line — `working-directory: apps/sql-engine` on the
  "Start sql-engine" step.
- **Verified:** CI-equivalent `python:3.12-slim` + `pip install -r
requirements.txt` from `apps/sql-engine`: `import app` OK, uvicorn boots,
  `/health` → 200. Production image `infra/docker/sql-engine.Dockerfile`
  (`WORKDIR /app`, `CMD uvicorn app.main:app`) unaffected and previously
  verified healthy in compose. `/ready` is 404 **by design** (engine
  exposes liveness only; CI correctly polls `/health`). pytest 34/34 +
  ruff clean (Python 3.12 venv).

## 5. Integration tests

- **Missing fixture root cause:** `.gitignore:34` has `*.sqlite` →
  `sample-data/demo.sqlite` was never committed; nothing generated it in
  CI. A deterministic generator already existed
  (`sample-data/generate-demo-db.mjs`, `node:sqlite`) but was never wired
  into test setup.
- **Fix:** `globalSetup` entries — `tests/integration/global-setup.ts`
  (vitest.integration.config.ts) and `tests/e2e/global-setup.ts`
  (playwright.config.ts) — each dynamically imports the existing generator,
  which deterministically recreates the fixture on every run (also heals
  corruption). No binary added to git; no production data.
- **Cascading failures:** all 20 reported failures (missing approvalId,
  null generated query, history 400/201 mismatches, Hindi/Marathi flows)
  were downstream of the ENOENT — verified empirically: deleted
  `demo.sqlite`, ran suite → globalSetup regenerated it → **54/54 pass**.
- **Final:** `pnpm test:integration` → **54/54** (4 files, incl. live
  sqlite/pg/mysql/mongo exec eval).

## 6. Unit tests

- `pnpm test:unit` → **374/374 passed, 43 files, 0 skipped** (vitest
  4.1.12), ~12 s. Config `include` covers `packages/**`, `apps/api/src`,
  `apps/web/src` only — integration/e2e specs correctly excluded.
  Baseline preserved; no flakes observed this run.

## 7. Workspace build

- `pnpm build` (`pnpm -r --filter=./apps/* --filter=./packages/* build`)
  → **PASS**: shared → ui → security → database-adapters → query-engine →
  api (`tsc -p` + `copy-migrations.mjs`) → web (`tsc --noEmit` + vite
  6.4.6, 2327 modules, 792 kB bundle — size warning only, pre-existing).
- pnpm `-r` topological ordering + per-package `tsc -p` emit verified;
  Docker builds replicate the same order explicitly.

## 8. Dependency audit

- `pnpm audit --audit-level=high` → **exit 0**; 3 moderate remain
  (below threshold, deferred). Fixed this wave: vitest ^2→^4.1.12 (drops
  vulnerable tinypool), @playwright/test →1.55.1, apps/web vite ^5→^6.4.6
  - @vitejs/plugin-react ^4→^5.2.0, `overrides` for cross-spawn 7.1.2,
    js-yaml 4.3.3, brace-expansion 1.1.22/5.1.4, source-map-js 1.3.0,
    fast-uri ^3.1.9; +`@types/node` for packages/security.
- `pnpm peers check` clean; `pnpm-workspace.yaml` `allowBuilds`
  (esbuild, oracledb) and `minimumReleaseAgeExclude` untouched.

## 9. Migration validation

Verified against disposable `querypilot_ci_mig` on local postgres
(`pnpm --filter @querypilot/api migrate` = CI's exact command):

- **Fresh DB:** `001_init.sql` applied; 7 tables created
  (`users, sessions, schema_snapshots, generated_queries, query_history,
sensitive_approvals, schema_migrations`).
- **Idempotent re-run:** `migrations applied: none / already applied:
001_init.sql`.
- **Ordering:** filenames `.sort()`ed; single migration today.
- **Failure handling:** per-file `BEGIN/COMMIT`, `ROLLBACK` + rethrow on
  error (`migrate.ts:34-44`); CLI has no catch → non-zero exit → CI step
  fails correctly.
- **Image shipping:** api Dockerfile runs `copy-migrations.mjs`;
  `querypilot-api:ci` image verified to contain `dist/db/migrations`
  (CI's docker job asserts the same via `ls`).
- Disposable DB dropped after verification.

## 10. GitHub Actions audit

Reviewed all 4 jobs (`checks`, `python`, `integration`, `docker`):

- **setup-python:** current `ci.yml` uses **`actions/setup-python@v5`
  consistently in both jobs** (python + integration) — no v4/v5 mix
  exists in the current file; earlier logs showing both were from a
  prior revision. Python 3.12 both places; `cache: pip` with correct
  `cache-dependency-path` per job (`requirements*.txt` glob for the dev
  job, `requirements.txt` for integration). Post-run = pip cache save
  only; paths valid → no post-run failure expected.
- **setup-node@v4:** Node 22 + `cache: pnpm` in both JS jobs; post-run
  saves pnpm store keyed on `pnpm-lock.yaml` — standard, consistent.
- **pnpm:** `pnpm/action-setup@v4` version 12 == local pnpm 12.26.0;
  lockfileVersion 9.0 consistent; `--frozen-lockfile` everywhere;
  `allowBuilds` covers esbuild/oracledb postinstalls.
- **Job graph:** `checks` (format→lint→typecheck→unit→build→audit),
  `python` (ruff+pytest), `integration` (pg/mysql/mongo services with
  health-gates → install → build → pip install → uvicorn :4100 with
  health-poll loop → `pnpm test:integration` → migration validation on
  the service DB), `docker` (3 image builds + migrations `ls` check).
  No `needs` between jobs — they are independent gates, all required.
- **Corrections made:** sql-engine `working-directory` (job 2);
  typecheck mechanism (job 1); fixture generation (job 3, via test
  setup rather than a workflow step so local clean checkouts work too).
- **Observation (not changed):** Dockerfiles use
  `pnpm install --frozen-lockfile ... || pnpm install ...` — an
  unfrozen fallback. Pre-existing; builds succeed. Recommend removing
  the fallback in a future hardening pass so lockfile drift fails loudly.
- **E2E is intentionally not a CI job** (no Playwright browser install
  step); it remains a local/release gate — 20/20 verified locally.

## 11. Full verification matrix

| Check                                | Command                                                                                              | Result                                                                              | Status              |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------- |
| Format                               | `pnpm exec prettier --check .`                                                                       | 0 warnings                                                                          | **VERIFIED**        |
| Typecheck                            | `pnpm -r --filter=./apps/web --filter=./apps/api --filter=./packages/* typecheck` (clean dist state) | 7/7 projects Done                                                                   | **VERIFIED**        |
| Lint                                 | `pnpm lint`                                                                                          | 0 errors, 17 pre-existing warnings                                                  | **VERIFIED**        |
| Unit                                 | `pnpm test:unit`                                                                                     | 374/374, 43 files, 0 skipped                                                        | **VERIFIED**        |
| Integration                          | `pnpm test:integration`                                                                              | 54/54, 4 files (fixture auto-generated)                                             | **VERIFIED**        |
| Build                                | `pnpm build`                                                                                         | all packages + web bundle                                                           | **VERIFIED**        |
| Audit                                | `pnpm audit --audit-level=high`                                                                      | exit 0; 3 moderate                                                                  | **VERIFIED**        |
| Python lint                          | `ruff check app tests`                                                                               | clean                                                                               | **VERIFIED**        |
| Python tests                         | `pytest -q`                                                                                          | 34/34                                                                               | **VERIFIED**        |
| Migration                            | `pnpm --filter @querypilot/api migrate` (fresh + re-run, disposable pg)                              | applied → idempotent skip; rollback path inspected                                  | **VERIFIED**        |
| sql-engine image                     | `docker build -f infra/docker/sql-engine.Dockerfile` + uvicorn + `/health`                           | boots, 200                                                                          | **VERIFIED**        |
| api image                            | `docker build -f infra/docker/api.Dockerfile`                                                        | `querypilot-api:ci` built, migrations shipped                                       | **VERIFIED**        |
| web image                            | `docker build -f infra/docker/web.Dockerfile`                                                        | `querypilot-web:ci` built (vite 6 prod)                                             | **VERIFIED**        |
| CI-style uvicorn                     | python:3.12-slim, CWD=`apps/sql-engine`                                                              | import + boot + `/health` 200                                                       | **VERIFIED**        |
| E2E                                  | `pnpm test:e2e`                                                                                      | 20/20 (globalSetup regenerated fixture)                                             | **VERIFIED**        |
| Exec eval                            | inside integration suite                                                                             | live pg/mysql/mongo/sqlite pass (known mssql `uni-med-11` AVG limitation unchanged) | **VERIFIED**        |
| Remote CI green run                  | —                                                                                                    | requires push (user's action; agent did not push)                                   | **BLOCKED on user** |
| 3 moderate audit findings            | —                                                                                                    | below `--audit-level=high` threshold                                                | **DEFERRED**        |
| Dockerfile unfrozen-install fallback | —                                                                                                    | pre-existing, builds pass                                                           | **DEFERRED**        |

## 12. Git status and safety

- Branch `main`, HEAD `2d09d27` (user's commit containing all prior work;
  pushed by the user, not the agent).
- **Preserved:** Phase-20 `08ae0a7`/`312e25b`, all Phase-21 commits, the
  comment-strip content, `.strip-py-files.txt` (tracked via `ea41bc8`).
- **New local commits:** none (per instruction — no auto-commit).
- **Modified (uncommitted):** 7 workspace `package.json` (typecheck →
  `tsc -b`), `playwright.config.ts`, `vitest.integration.config.ts`,
  `docs/CI_FAILURE_INVESTIGATION_REPORT.md` (this report).
- **New untracked:** `tests/integration/global-setup.ts`,
  `tests/e2e/global-setup.ts`.
- **No push, no remote operation, no history rewrite** performed by the
  agent at any point.
