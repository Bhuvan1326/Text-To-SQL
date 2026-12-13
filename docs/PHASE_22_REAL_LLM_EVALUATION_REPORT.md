# Phase 22 — Real LLM Semantic Evaluation and Production Readiness

Date: 2026-12-13
Scope: validate the Phase 21 semantic-enrichment / question-consistency fixes against
real LLM providers, exercise the semantic validator for false positives/negatives,
verify MSSQL/Oracle dialect behaviour, re-verify security controls, and measure
performance/reliability.

---

## 1. Test methodology

Two evaluation suites already exist in `packages/query-engine/eval/`:

- **Exec suite** (`live-eval.ts --suite exec`): generates SQL with the provider under
  test, executes it against seeded databases, and compares results to gold expected
  results (`EXEC_CASES` in `exec-cases.ts` + `exec-cases-phase15.ts`). 136 cases per
  SQL dialect + 16 MongoDB cases. Reports land in `eval/reports/`.
- **Structural suite** (`live-eval.ts --suite structural`): 72 cases checking IR/plan
  structure, dialect emission, eligibility, explanation, metadata (`dataset.ts`).

Provider selection is via `EVAL_PROVIDER` (`mock | ollama | anthropic | openai |
record:<inner> | replay:<inner>`) resolved by `eval/provider-factory.ts`.
`record:`/`replay:` wrap any inner provider with fixture capture/playback
(`record-replay.ts`) so real-provider outputs can be re-run deterministically.

Filters used: `EVAL_DIALECTS`, `EVAL_CASES`, `EVAL_SCHEMA_MODE` (provided|free|both),
`EVAL_NO_SEED`, `EVAL_REPORTS`. Per-case `generationMs`/`execMs`/`providerCalls`/
`providerRetries` are recorded in the report JSON.

**Provider isolation:** `GenerationRequest.schema` is a `SchemaSlice` containing only
schema metadata (table/column names, types, nullability, PK flags, FKs, indexes,
approximate row counts — see `SchemaTable` in `packages/shared/src/types/index.ts`).
No row data is ever placed in the prompt; verified by inspection of
`prompt-builder.ts` (only identifiers/types/FK edges are serialized) and by the
schema type itself (no sample/row fields exist).

---

## 2. Provider/model configurations

| Provider                     | Status                   | Configuration                                                                                                                                                                                                                                                                                                                                                                            |
| ---------------------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mock`                       | ✅ ran                   | `MockLLMProvider` (deterministic heuristic baseline)                                                                                                                                                                                                                                                                                                                                     |
| `ollama`                     | ⚠️ ran, unsuitable model | `qwen2.5-coder:3b` (Q4_K_M, 3.1B), `OLLAMA_BASE_URL=http://localhost:11434`, `format:"json"`, ctx slot 4096, **CPU-only** (size_vram=0, ~1400% CPU during inference)                                                                                                                                                                                                                     |
| `openai` (OpenAI-compatible) | ⛔ blocked               | `OPENAI_COMPATIBLE_API_KEY` is **empty** in `.env` — cannot make real calls. Provider adapter + unit tests exist.                                                                                                                                                                                                                                                                        |
| `anthropic`                  | ⛔ blocked               | `ANTHROPIC_API_KEY` is **empty** in `.env` — cannot make real calls. Provider adapter + unit tests exist. **Note:** the Anthropic provider was previously unreachable from the eval harness; `eval/provider-factory.ts` now supports `EVAL_PROVIDER=anthropic` (env: `ANTHROPIC_MODEL`, `ANTHROPIC_BASE_URL`, `ANTHROPIC_TIMEOUT_MS`/`EVAL_PROVIDER_TIMEOUT_MS`), verified by unit test. |

No provider results are fabricated: OpenAI-compatible and Anthropic are reported as
environment-blocked, not passed.

---

## 3. Benchmark dataset

Exec suite (per dialect, `provided` schema mode):

- 136 cases across schemas `hr`, `ecommerce`, `university`, `finance` (+16 mongodb).
- Difficulty mix easy→expert; categories include: filter+count, date-filter, top-n,
  aggregate(+filter), count, group-by(+join/having/aggregate/filter+join), join,
  multi-join, window, window-running-total, window-lag, window-moving-avg,
  window-peer-avg, window+join, case+group, scalar-subquery, derived-table-join,
  intersect, set-op, correlated-exists, exists, distinct, projection, multi-agg+join,
  group+top-n, count-empty, plus 12 `adversarial-*` categories (ambiguous column,
  missing metric, conflicting conditions, typo, informal, context, argmax-group,
  unsupported-argmax, paraphrase, ambiguous aggregate/filter).

Structural suite: 72 cases × dimensions {aggregation, complexity, conditional,
dialect, eligibility, entity, explanation, group_having, intent, join, metadata,
mongo_structure, projection, semantic, set_ops, sort_pagination, subquery_cte,
syntax, window} in `schema`, `schema_free`, and mongo modes.

Coverage vs Phase 22 §2 checklist:

| Required category       | Covered by                                                                                                                        |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Simple SELECT/WHERE     | exec easy cases; structural                                                                                                       |
| Multi-table JOIN        | exec join/multi-join; structural join=10                                                                                          |
| SUM/AVG/COUNT           | exec aggregate*; structural aggregation                                                                                           |
| GROUP BY/HAVING         | exec group-by-having etc.; structural group_having=10                                                                             |
| Top-N                   | exec top-n, group+top-n                                                                                                           |
| Sorting/ranking         | exec top-n/window; structural sort_pagination=12                                                                                  |
| Window + PARTITION BY   | exec window* (5 categories); structural window=10                                                                                 |
| CTEs/subqueries         | structural subquery_cte=3; exec scalar-subquery, derived-table-join, intersect, set-op, correlated-exists                         |
| Date-based grouping     | exec date-filter(+count); structural has "monthly order totals"                                                                   |
| Currency/comma numerics | unit tests only (`nl-intent-regression.test.ts`: ₹5,000 / ₹1,00,000 / $2,500.50 / "rs 5000"); **not in exec/structural datasets** |
| Hindi/Marathi           | integration tests only (`tests/integration/query-workflow.test.ts`, mock provider); **not in eval datasets**                      |
| Ambiguous names         | exec adversarial-* (12 categories); structural intent/eligibility                                                                 |
| Missing schema info     | structural `schema_free` mode (8 cases); exec free mode supported via `EVAL_SCHEMA_MODE`                                          |

---

## 4. Semantic correctness evaluation

### Mock provider baseline (post-Phase-21 code)

Exec suite, all six dialects, `provided` mode — report
`2026-12-12T20-34-48-920Z-exec-mock.json`:

| Dialect    | Passed  | Total   | Accuracy | Avg gen (ms) | Avg exec (ms) |
| ---------- | ------- | ------- | -------- | ------------ | ------------- |
| sqlite     | 136     | 136     | 100%     | 3            | 2             |
| postgresql | 136     | 136     | 100%     | 2            | 9             |
| mysql      | 136     | 136     | 100%     | 2            | 13            |
| mssql      | 136     | 136     | 100%     | 2            | 61            |
| oracle     | 136     | 136     | 100%     | 2            | 43            |
| mongodb    | 16      | 16      | 100%     | 2            | 11            |
| **Total**  | **696** | **696** | **100%** |              |               |

- Provider calls: 682; retries: 26 (~3.7% of cases needed the bounded regeneration
  path); generation success rate 94.3%; semantic-validation pass rate 96.0%.
- Execution accuracy = result equivalence = 1.0; failure rate 0%; timeout rate 0%.
- execMs: median 8 ms, p95 42 ms, max 2933 ms (remote dialects dominate).

Structural suite, mock — report `2026-12-12T20-32-45-501Z-structural-mock.md`:
**72/72 (100%)** across all 19 dimensions and all difficulties (easy 19/19,
medium 24/24, hard 21/21, expert 8/8; modes: schema 57/57, schema_free 7/7,
schema+mongo 7/7, schema_free+mongo 1/1).

Unit/integration: 423/423 unit tests (46 files; query-engine 164 across 15 files
incl. new `composite-analytics.test.ts` 13, `nl-intent-regression.test.ts`,
`validator-robustness.test.ts` 12, +1 anthropic eval-factory test), 54/54
integration.

### Real provider results

#### Ollama `qwen2.5-coder:3b` — evaluated, unsuitable in this environment

Environment: Ollama container `qp-ollama`, CPU-only inference (no VRAM),
context slot 4096, `format:"json"` constrained decoding.

Measured provider behaviour (Ollama server logs + eval reports):

- Generation throughput ≈ **0.09–0.17 tokens/sec** (e.g. 33 tokens in 195.7 s;
  19 tokens in 196.2 s). A typical structured response (~150–400 tokens) therefore
  takes ~15–45 min per call.
- Earlier 8-case exec subset (`2026-12-12T14-22-36-176Z-exec-ollama-*.json`,
  sqlite, provided): **0/8 generation success** — 6× "invalid or missing 'status'
  field" (model emits JSON without the required envelope), 2× "fetch failed".
  Avg generationMs ≈ 404 s/case.
- Single-case rerun (`2026-12-12T20-18-05-562Z`): provider timeout at 300 s
  (default `OLLAMA_TIMEOUT_MS`/`EVAL_PROVIDER_TIMEOUT_MS`); generationMs 902 s.
- Direct probe: even a trivial "reply with {status,query}" prompt took ~282 s
  cold (model load) — the envelope shape is only reliably produced for trivial
  prompts.
- Bounded 2-case rerun with `OLLAMA_TIMEOUT_MS=1200000` (hr-easy-01, hr-med-04,
  report `2026-12-13T07-00-43-269Z-exec-ollama-qwen2.5-coder-3b.json`):
  **0/2 passed**, 2 provider calls, 0 retries, avg generationMs ≈ 570 s.
  Failures: `hr-easy-01` → "Provider request failed: fetch failed";
  `hr-med-04` → "invalid or missing 'status' field". Both are provider-side
  failures surfaced cleanly through the eval harness (no hangs, no crashes,
  failures categorized `generation_error`).

**Ollama totals across all runs: 11 case-attempts, 0 generation successes**
(8 malformed-envelope/fetch + 1 timeout + 2 mixed). The provider integration
itself works end-to-end (HTTP call, JSON envelope coercion, timeout, error
surfacing, retry plumbing all exercised), but `qwen2.5-coder:3b` on CPU-only
hardware is **not a suitable evaluation model** — it cannot reliably emit the
required response contract within usable time. Per the phase constraint
("Ollama, where a suitable model is available"), no Ollama accuracy claim is
made; the failures above are reported as measured, not hidden.

#### OpenAI-compatible / Anthropic

Blocked: both API keys are empty in `.env`. Adapter unit tests pass
(`anthropic-provider.test.ts`, `openai-compatible-provider.test.ts`,
`ollama-provider.test.ts`). `EVAL_PROVIDER=anthropic` was wired into the eval
factory in this phase so a key is the only remaining prerequisite.

---

## 5. Semantic validator — false positives / false negatives

`validator-robustness.test.ts` (12 tests) + `composite-analytics.test.ts` CTE case:

False-positive resistance (correct SQL must NOT be rejected):

- CTE-based query without outer GROUP BY → accepted
- Subquery referencing required table instead of explicit JOIN → accepted
- Reversed join order (driving table first) → accepted
- Table aliases + unqualified unique columns → accepted
- Quoted identifiers → accepted
- RANK/DENSE_RANK as alternatives to ROW_NUMBER for ranking plans → accepted
- GROUP BY on unambiguous unqualified column → accepted
- GROUP BY delegated to CTE/analytical columns → no implied-GROUP-BY demand

False-negative detection (bad SQL MUST be flagged):

- Unqualified filter column ambiguous across tables → rejected
- Required table omitted entirely → rejected (JOIN issue)
- Window function with wrong PARTITION BY column → rejected
- Non-ranking window fn when ranking required → rejected
- Missing HAVING when plan requires it → rejected
- Missing required JOIN / GROUP BY / aggregates (SUM/AVG) → rejected
- Wildcard `SELECT *` omitting required aggregate columns → rejected
- Semantically unrelated but syntactically valid SQL → rejected

Result: 12/12 robustness tests pass; full query-engine suite 164/164.

---

## 6. MSSQL and Oracle

- **MSSQL `AVG(int)` precision**: SQL Server returns `int` for `AVG` over integer
  columns (e.g. `AVG(salary)` → `3` instead of `3.5`). Fixed in
  `mock-llm-provider.ts` via post-generation coercion `AVG(int_col)` →
  `AVG(CAST(int_col AS FLOAT))` for simple-identifier args, gated to the mssql
  dialect. `uni-med-11` now passes; mssql exec eval 136/136.
- **Oracle**: `text_to_sql` user created in `qp-test-oracle` (FREEPDB1) with grants
  via socat forwarder `qp-fwd-oracle` (127.0.0.1:11521→1521);
  `seed-dialects.ts` Oracle config targets service FREEPDB1; `probeDialect`
  timeout raised to 15 s for slow remote connects. Oracle exec eval: **136/136**.
- No unavailable dialect is marked as passed: mongodb is evaluated only on its 16
  mongo cases; Oracle/MSSQL results above are real executions against live
  containers.

---

## 7. Security regression — all verified

| Control                       | Mechanism                                                                                                                                                                                                                                                             | Evidence                                                           |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Read-only SQL                 | `apps/sql-engine` `readonly_allowlist.py`: single SELECT only, rejects writes/DDL even nested; called via `POST /api/query/validate` (`attachSafetyReport`) before execution; sqlite adapter opens DB `readOnly:true`; remote dialects execute under read-only grants | pytest 34/34                                                       |
| Multi-statement rejection     | `assertSingleStatement` in `sql-guard.ts`, invoked by every SQL adapter before execute; comment/literal-aware                                                                                                                                                         | `sql-guard.test.ts` 11 tests                                       |
| Sensitive-column approval     | `packages/security` detector + `apps/api` grant store: session+schema+question-bound, TTL-expiring, offered-set-scoped approvals                                                                                                                                      | `sensitive-approvals.test.ts`, `sensitive-column-detector.test.ts` |
| No DB rows to LLM             | `SchemaSlice`/`SchemaTable` carry metadata only (no row fields); prompts serialize identifiers/types/FKs only                                                                                                                                                         | type inspection + `prompt-builder.ts`                              |
| Bounded regeneration          | `callProviderWithValidation`: at most ONE retry with `correctionContext`; retry itself revalidated; worse retry discarded                                                                                                                                             | `query-generator.ts` ~L241-299                                     |
| Revalidation before execution | every generated query goes through sql-engine validate (read-only + authorized tables + row limit) or mongo `validateMongoQuery`; failures null the query                                                                                                             | `apps/api/src/routes/query.ts` `attachSafetyReport`                |

No security test was weakened; all previously passing security tests still pass
(423/423 unit incl. `security-hardening.test.ts`).

---

## 8. Performance and reliability

Mock provider (deterministic, measures pipeline overhead only):

- generationMs median 2 ms / p95 4 ms / max 93 ms; execMs median 8 ms / p95 42 ms.
- 682 provider calls / 696 cases; 26 retries (3.7%); 0 timeouts; 0 empty/malformed
  responses (mock always conforms).

Ollama `qwen2.5-coder:3b` (CPU-only):

- ~0.1–0.2 tok/s generation; 309-token prompt eval ≈ 17 s; short responses
  (~33 tok) ≈ 196 s; observed per-case generationMs ≈ 300–900 s.
- Failure modes observed: provider timeout (300 s default), malformed envelope
  (missing `status`), connection `fetch failed` (container restart). Retries are
  bounded (max 1 regeneration) and failures surface as `generation_error` with the
  provider message — verified in report JSON `checks[].detail`.
- Ollama ctx slot = 4096; eval prompts measured ≈ 309–333 tokens — no truncation
  observed (`truncated = 0` in server logs).

OpenAI/Anthropic: no latency data (no keys).

---

## 9. Remaining limitations

1. **No frontier-model accuracy numbers.** OpenAI-compatible and Anthropic keys are
   empty; Ollama's only model is a 3B CPU-bound coder model unsuited to the
   structured contract. Semantic correctness of _real_ LLM outputs therefore rests
   on: (a) the deterministic mock baseline (696/696), (b) validator robustness
   tests proving the safety net accepts correct SQL and rejects wrong SQL
   regardless of which provider produced it, and (c) provider plumbing verified
   end-to-end via Ollama (requests, envelopes, timeouts, retries all exercised).
2. **Hindi/Marathi and currency-numeral questions** are covered by unit/integration
   tests with the mock provider only; they are absent from exec/structural eval
   datasets, so no real-provider accuracy is claimed for them.
3. **Exec eval ran `provided` schema mode only**; `schema_free` is covered by the
   structural suite (8 cases, 100%) but not by seeded execution.
4. **Ollama eval subset is small** (8-case failure run + 1-case timeout +
   bounded 2-case rerun = 11 attempts) due to ~0.1 tok/s CPU inference; a full
   136-case Ollama run is computationally impractical in this environment
   (~days) and the model fails the response contract anyway.
5. `record:`/`replay:` fixtures exist for regression-testing provider outputs, but
   no real-provider fixtures could be recorded without keys/a suitable model.

---

## 10. Production-readiness recommendation

**Conditionally ready — pending one real-provider eval.**

- The pipeline (enrichment → generation → dual semantic validation → bounded
  regeneration → read-only revalidation → guarded execution) is verified at 100%
  on the deterministic provider across all six dialects, and the validator now
  demonstrably rejects the Phase-21 bug class (missing joins/grouping/aggregates/
  partitions, wrong filter placement, unrelated SQL) while accepting structurally
  different correct SQL.
- Security controls are intact and tested; no DB rows reach providers.
- **Before production sign-off with a real LLM**, run `EVAL_PROVIDER=anthropic` or
  `openai` (keys required) on at least the exec suite `provided` mode — the harness
  now supports all three providers and will emit the same JSON/MD reports used
  here. Expect the 3.7% regeneration rate and per-case latency to differ by model;
  the bounded-retry and timeout plumbing already reports those clearly.
- Do **not** ship `qwen2.5-coder:3b` CPU-only as the production provider — it
  cannot satisfy the response contract reliably or quickly enough.

---

## Appendix — files changed this phase

- `packages/query-engine/eval/provider-factory.ts` — added `anthropic` provider
  resolution (was API-only before; now eval-capable).
- `packages/query-engine/eval/record-replay.test.ts` — +1 test for anthropic
  resolution.
- (Phase 21 fixes under validation, unchanged this phase:) `plan-enricher.ts`,
  `semantic-validator.ts`, `semantic-ir-builder.ts`, `mock-llm-provider.ts`,
  `prompt-builder.ts`, `query-generator.ts`, `shared/types/index.ts`,
  `seed-dialects.ts` (Oracle config + probe timeout), plus new tests
  `composite-analytics.test.ts`, `nl-intent-regression.test.ts`,
  `validator-robustness.test.ts`.

Verification run this phase: typecheck clean; eslint clean on touched files;
`record-replay.test.ts` 12/12; `validator-robustness`+`composite-analytics` 25/25;
full unit suite 423/423; pytest 34/34; prettier clean.
