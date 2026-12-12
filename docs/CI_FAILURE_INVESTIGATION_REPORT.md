# CI Failure Investigation Report

Date: 2026-12-12 · Scope: latest GitHub Actions failures on `main` (`ea41bc8`)
· All fixes local-only; nothing pushed.

## 1. Executive summary

Three CI defects were found and fixed at the root cause:

| #   | Failure                                                           | Root cause                                                                                                                                                                              | Fix                                                                                                                                                                                                           |
| --- | ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `prettier --check .` — 17 files (20 locally)                      | Formatting drift: comment-strip artifacts (extra blank lines), CRLF vs `endOfLine:"lf"`, and never-formatted Phase-21 code                                                              | `prettier --write` on exactly the failing files — whitespace/line-breaks only, no comment restoration, no behavior change                                                                                     |
| 2   | `ModuleNotFoundError: No module named 'app'`                      | Commit `08ae0a7` removed `cd apps/sql-engine` from the "Start sql-engine" step but never added `working-directory:` — uvicorn ran from repo root where `app/` doesn't exist             | Added `working-directory: apps/sql-engine` to the step (same pattern as the adjacent install step)                                                                                                            |
| 3   | _(found during audit)_ `pnpm audit --audit-level=high` would fail | Advisory DB published new CVEs against pinned devDeps: vitest <3.2.6 (critical), tinypool, cross-spawn, js-yaml, brace-expansion, source-map-js, launch-editor/vite, playwright <1.55.1 | vitest ^2→^4.1.12 (drops tinypool entirely), @playwright/test 1.55.0→1.55.1, apps/web vite ^5→^6.4.6 + plugin-react ^4→^5.2.0, pnpm overrides for 5 transitive packages, +`@types/node` for packages/security |

**Final verification: every CI-equivalent command passes locally** —
format, lint, typecheck, unit, build, audit, python (ruff+pytest),
Docker builds, health checks, E2E.

## 2. Prettier failure

**Why the files failed.** Three distinct drift sources, all confirmed by
inspecting `prettier <file> | diff`:

- **Comment-strip artifacts** — the bulk comment removal left doubled
  blank lines (e.g., `apps/api/src/lib/metrics.ts` line 4).
- **CRLF line endings** — `docs/PHASE_21_AUDIT.md`, `tests/load/load-test.mts`
  and others were written with CRLF; `.prettierrc.json` sets
  `endOfLine: "lf"`. Git normalizes blobs to LF (autocrlf), so CI saw
  LF content — the CI-visible drift was real content formatting, while
  3 files (`plugins/metrics.ts`, `routes/metrics.ts`,
  `seed-dialects.test.ts`) were CRLF-only locally and explain the
  17-vs-20 count difference.
- **Never-formatted Phase-21 code** — e.g. `mock-llm-provider.ts`
  `escapeMssqlUnicodeLiterals` exceeded printWidth wrapping rules.

**Config verified**: `.prettierrc.json` (semi, double quotes, no
trailing commas, printWidth 100, `endOfLine:"lf"`), `.prettierignore`
(dist/build/coverage/node_modules/.venv/etc.), prettier **3.9.6** from
the committed lockfile — same version CI resolves via
`--frozen-lockfile`. CI runs `pnpm format:check` = `prettier --check .`
from repo root on Node 22 / pnpm 12. No version or config discrepancy —
genuine drift.

**Fix**: `pnpm exec prettier --write` on exactly the 20 flagged files.
Diffs inspected — whitespace/line-break/arrow-paren reflows only;
`catch {}` collapse; **no comments restored** (strip preserved), no
unrelated files touched.

**Result**: `pnpm exec prettier --check .` → _"All matched files use
Prettier code style!"_ — zero warnings.

## 3. Python import failure

**Package layout**: `apps/sql-engine/app/` is a plain source package
(`app/__init__.py`, `app/main.py:app` FastAPI app) — **not pip-installed**;
`requirements.txt` contains only third-party deps. Importability depends
entirely on CWD/sys.path.

**Root cause**: regression introduced by `08ae0a7` ("fix ci sql-engine
paths"). Before it, the step ran `cd apps/sql-engine && uvicorn
app.main:app …`. The commit removed the `cd` while adding
`working-directory: apps/sql-engine` only to the _install_ step — the
_start_ step kept no working directory, so `uvicorn` executed from the
repo root → `import app` → `ModuleNotFoundError`. The production
Dockerfile was never affected (`WORKDIR /app` + `COPY app ./app`).

**Fix** (`.github/workflows/ci.yml`, 1 line):

```yaml
- name: Start sql-engine
  working-directory: apps/sql-engine # added
  run: |
    uvicorn app.main:app --host 127.0.0.1 --port 4100 &
```

**Verification inside CI-equivalent environments** (not just `import app`):

| Check                                                                                           | Result                                                                                                                                       |
| ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `python:3.12-slim` + `pip install -r requirements.txt`, CWD=`apps/sql-engine` (exact CI recipe) | `import app` OK; `uvicorn app.main:app` boots; `GET /health` → 200 `{"status":"success","data":{"status":"alive"}}`                          |
| `infra/docker/sql-engine.Dockerfile` image `querypilot-sql-engine:ci`                           | builds; `import app` → `/app/app/__init__.py`; uvicorn serves `/health` 200; compose healthcheck uses same `/health` (curl present in image) |
| `/ready` on sql-engine                                                                          | 404 **by design** — engine exposes liveness only (`app/routes/health.py` docstring); CI correctly polls `/health`                            |
| pytest + ruff (CI python job recipe, local venv py3.12.10)                                      | ruff clean; **34/34 passed**                                                                                                                 |
| API↔sql-engine                                                                                  | live: `qp-sql-engine-dev` :4100 healthy; integration + E2E suites exercise it end-to-end                                                     |

## 4. CI workflow audit

Reviewed all four jobs (`checks`, `python`, `integration`, `docker`):

- Node 22 / pnpm 12 pinned via `env`; `--frozen-lockfile` everywhere;
  Python 3.12 both jobs; pip cache paths correct.
- Service containers (pg/mysql/mongo) have health-gates; eval env vars
  match `seed-dialects.ts` expectations; `pnpm build` precedes
  integration tests (api dist imports); migration step env correct.
- **Fixed**: the sql-engine `working-directory` omission (§3).
- **Found & fixed**: the audit-step failure (§1.3) — the only other
  latent failure; all other steps verified consistent.
- Remaining concerns: none identified. E2E is intentionally not a CI
  job (Playwright browsers aren't installed in CI); load tests and
  live-LLM evals remain local-only by design.

## 5. Test results

| Gate             | Command                                              | Result                                                                             |
| ---------------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Format           | `pnpm exec prettier --check .`                       | **PASS** — 0 warnings (was 20 files)                                               |
| Typecheck        | `pnpm typecheck`                                     | **PASS** — all 8 projects (after +`@types/node` fix)                               |
| Lint             | `pnpm lint`                                          | **PASS** — 0 errors, 17 pre-existing warnings                                      |
| Unit             | `pnpm test:unit`                                     | **374/374** (43 files, vitest 4.1.12)                                              |
| Integration      | `pnpm test:integration`                              | **54/54** (incl. live exec-eval 695/696 — known `uni-med-11` mssql AVG limitation) |
| Build            | `pnpm build`                                         | **PASS** — all packages; web via vite 6.4.6                                        |
| Dependency audit | `pnpm audit --audit-level=high`                      | **PASS** — exit 0; 3 moderate remain (below threshold)                             |
| Python lint      | `ruff check app tests`                               | **PASS** — clean                                                                   |
| Python tests     | `pytest -q`                                          | **34/34 passed**                                                                   |
| sql-engine image | `docker build -f infra/docker/sql-engine.Dockerfile` | **PASS** — `querypilot-sql-engine:ci` boots, `/health` 200                         |
| CI-style uvicorn | python:3.12-slim, CWD=`apps/sql-engine`              | **PASS** — import + boot + `/health` 200                                           |
| E2E              | `pnpm test:e2e`                                      | **20/20** (playwright 1.55.1, chromium-1193, vite 6 dev server)                    |

E2E note: first post-upgrade run had 1 flake
(`workspace.spec.ts` schema-provided DDL — 15 s timeout on a
schema-approval-dependent assertion) + 13 browser-missing errors
(expected — new playwright build needed `playwright install chromium`).
After install: isolated re-run passed, full re-run **20/20**. The flake
is a pre-existing timing sensitivity, unrelated to dep changes.

## 6. Git status

- HEAD: `ea41bc8` (user's "Text-to-SQL" commit — includes Phase 20
  `08ae0a7`/`312e25b` and all Phase-21 commits; user pushed it
  themselves).
- **Modified, uncommitted** (per instruction — no auto-commit):
  - `.github/workflows/ci.yml` — sql-engine working-directory fix
  - `pnpm-workspace.yaml` — 5 security overrides
  - `package.json` + 7 workspace `package.json` — vitest ^4.1.12,
    @playwright/test 1.55.1, vite ^6.4.6, plugin-react ^5.2.0,
    packages/security +@types/node
  - `pnpm-lock.yaml` — regenerated
  - 20 files — prettier formatting only
- Untracked: none new (`.strip-py-files.txt` is tracked via `ea41bc8`;
  `apps/sql-engine/.venv` is gitignored).
- **No push, no remote operation performed by me.**

## 7. Remaining blockers

| Item                                                  | Status                                                                                                                    |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `prettier --check .`                                  | **VERIFIED** — 0 warnings                                                                                                 |
| sql-engine import/uvicorn/health in CI-equivalent env | **VERIFIED**                                                                                                              |
| Full local CI-equivalent suite                        | **VERIFIED** — all gates green                                                                                            |
| Remote CI green run                                   | **BLOCKED on user action** — fixes are local; pushing `main` is required to re-run Actions (user's call; I will not push) |
| 3 moderate audit findings                             | **DEFERRED** — below `--audit-level=high` threshold; revisit at next dep refresh                                          |
| E2E schema-approval flake                             | **DEFERRED** — intermittent timing sensitivity, pre-existing; passed 3 of 4 runs including final full suite               |
| vitest 4 `configLoader` notice                        | **DEFERRED** — informational warning about future Vite default; tests unaffected                                          |
