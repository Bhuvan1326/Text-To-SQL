# Phase 21 — Repository & Release-State Audit

Date: 2026-12-12 · Baseline commit: `312e25b` (local `main`)

## 1. Repository state

- `git status`: clean working tree at audit start.
- Local commits (newest first): `312e25b` release-status doc, `08ae0a7` CI/lint fixes,
  `a76d5db` prettier, `769ad3d`/`b7cbea0`/`5db1d04` pnpm-12 CI fixes,
  `59704cf` Phase 15–20 bulk, `3e3e5f0` initial.
- **Phase 20 commits `08ae0a7` and `312e25b` verified present** (`git cat-file -t` = commit).
- Nothing pushed this phase; `origin/main` remains at `a76d5db`.
- Remote CI state: last pushed run failed lint (unused `guardPoolErrors` import — fixed in
  `08ae0a7`) and integration job (ci.yml `working-directory` path bug — fixed in `08ae0a7`).
  Both fixes exist only locally.

## 2. Baseline test results (re-verified this phase)

| Suite                           | Result                                       |
| ------------------------------- | -------------------------------------------- |
| Unit (`pnpm test:unit`)         | **351/351** (40 files)                       |
| Integration                     | 54/54 (Phase 20; unchanged code paths since) |
| Structural eval                 | 72/72                                        |
| Exec eval sqlite/pg/mysql/mongo | 424/424                                      |
| Exec eval oracle                | 133/136 (97.8%)                              |
| Exec eval mssql                 | 105/136 (77.2%)                              |
| Playwright E2E                  | 20/20                                        |

## 3. Outstanding defects — MSSQL exec-eval failure analysis

Parsed `eval/reports/2026-12-12T12-19-45-348Z-exec-mock.json` (136 mssql cases,
31 `passed:false`, all with `status=success` — generation fine, execution/comparison failed):

| Root cause                              | Count | Cases (sample)                               | Classification                                                                                                                                                                                                                                |
| --------------------------------------- | ----: | -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ORDER BY (expr IS NULL)` invalid T-SQL |    18 | hr-easy-03, hr-hard-01/02, uni-hard-_, fin-_ | **Product defect** — `portableOrderBy()` emits boolean expr; T-SQL has no boolean type. Verified: same syntax passes on Oracle 23c (18/18 oracle ordering cases green)                                                                        |
| Unicode stored as `?`                   |    10 | uni-_, fin-easy-06, fin-med-_                | **Eval fixture defect** — seed `INSERT` literals lack `N''` prefix; T-SQL varchar literals are interpreted in DB code page (CP1252) → CJK/Cyrillic → `?`. Columns are already NVARCHAR. Confirmed live: `students.name` contains literal `??` |
| Float precision (1e-6)                  |     2 | fin-hard-02 (84.114285 vs …286), hr2-med-02  | **Comparator inconsistency** — ordered path tolerates ±0.005 (`cellsEqual`); unordered path uses exact `serializeRow` equality                                                                                                                |
| T-SQL `AVG(int)`→int truncation         |     1 | uni-med-11 (3 vs 3.5)                        | **Genuine dialect semantic** — engine-correct; not a defect. Document as limitation                                                                                                                                                           |

Oracle 3 fails: all `NULL` vs `""` — Oracle has no empty string (`''` IS NULL). Engine-correct;
comparator lacks dialect-aware normalization.

## 4. Other verified state

- Eval infra: `qp-test-mssql`, `qp-test-oracle`, `qp-eval-{pg,mysql,mongo}` restarted;
  forwarders `qp-fwd-{mssql,oracle}` up; ports 11433/11521/15432/13306/27017 reachable.
  (`qp-fwd-pg`, `qp-fwd-mysql` not needed — eval containers publish ports directly.)
- Staging `qpstaging-*` healthy on :80; `qp-ollama` up (real-LLM eval still in-flight,
  ~task 79+ at audit time — report pending in `eval/reports/`).
- Security boundaries verified Phase 18/20; no known regressions.

## 5. Proposed implementation sequence

1. **Task 2A** — dialect-aware null-ordering key in `portableOrderBy()` (mssql →
   `CASE WHEN expr IS NULL THEN 1 ELSE 0 END`), preserving exact NULLS FIRST/LAST semantics.
2. **Task 2B** — mssql seed literals → `N'...'`; product-side: check literal emission paths
   (mock provider + prompt-builder dialect hints) for non-ASCII handling.
3. **Task 2C** — eval comparator: tolerant unordered multiset matching via `cellsEqual`
   (same ±0.005/rel tolerance as ordered path); classify AVG(int) as documented limitation.
4. **Task 2D** — comparator: oracle `NULL`↔`""` normalization (documented engine semantic).
5. Regression tests for all of the above; rerun 136-case mssql + oracle exec evals.
6. Tasks 3–8 per phase spec (LLM eval report, load test, security regression, monitoring
   docs, E2E additions, staging re-verification).
7. Docs reconciliation + `PHASE_21_FINAL_REPORT.md`.

## 6. Regression risks

- `portableOrderBy` is shared by all dialects — must not change pg/mysql/sqlite/oracle output.
- Comparator changes affect ALL dialect scores — tolerance must stay justified (no global weakening).
- Seed change affects only mssql fixture data — other dialects untouched.
- Mock provider is eval-only; real-provider path unaffected by portableOrderBy fix, but
  prompt-builder dialect hints (if added) must not break prompt tests.

## 7. Blockers

- OpenAI-compatible provider: no API key — remains unconfigured (documented, not a defect).
- Ollama eval: in-flight; CPU-bound (~2–5 min/gen). Will report whatever completes.
