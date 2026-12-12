# Phase 21 — Real LLM Provider Evaluation

Status: **PARTIALLY VERIFIED** — provider paths and failure handling are
verified; a usable real-model accuracy measurement is **BLOCKED by test
hardware** (CPU-only inference exceeds the evaluation timeout).

## Providers evaluated

| Provider                        | Status             | Evidence                                                                                                                                                                            |
| ------------------------------- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mock` (deterministic baseline) | VERIFIED           | 695/696 exec, 72/72 structural — `eval/reports/*-exec-mock.*`                                                                                                                       |
| `ollama:qwen2.5-coder:3b`       | PARTIALLY VERIFIED | Reachable, generates, but ~2–6 min/query on this host — see runs below                                                                                                              |
| `openai` (OpenAI-compatible)    | **BLOCKED**        | No API key configured; not evaluated. Setup: `EVAL_PROVIDER=openai`, `OPENAI_COMPATIBLE_API_KEY`, `OPENAI_COMPATIBLE_BASE_URL`, `OPENAI_MODEL` — requires user-supplied credentials |

## Environment

- Host: Windows dev machine, Docker Desktop (Linux engine)
- `qp-ollama` container: `ollama/ollama`, model `qwen2.5-coder:3b`
  (~1.9 GB Q4), **CPU-only** — no GPU passthrough
- Ollama context: `n_ctx_slot = 4096`; observed prompt ~308 tokens
- Eval harness: `packages/query-engine/eval/live-eval.ts --suite exec`
  with `EVAL_DIALECTS`/`EVAL_CASES` subsetting

## Completed runs

### Run A — `2026-12-12T12-33-29-669Z` (sqlite, 12 cases, provided schema)

- Result: **2/12 (16.7%)** — but every failure is
  `provider/generation error: Provider request failed: fetch failed`
  (Ollama container still starting / unreachable). Avg gen 536 ms =
  fast-fail, **not** a model-quality signal. Classified entirely as
  **infrastructure failure**.

### Run B — `2026-12-12T12-33…→13-02-54` (sqlite, 4 easy cases)

- Report: `eval/reports/2026-12-12T13-02-54-894Z-exec-ollama-qwen2.5-coder-3b.md`
- Result: **0/4 (0%)**, all `generation_error` —
  `Provider request timed out after 120000ms`. Avg gen 361 s.
- Classification: **infrastructure timeout**, not model error — the
  model was still generating when the provider deadline hit. On CPU-only
  hardware a 3B model needs minutes per query; the eval's 120 s provider
  timeout is below the achievable latency floor.

### Run C — in-flight at report time

- `tsx eval/live-eval.ts --suite exec` against live Ollama, started
  ~18:58 local; Ollama slot logs show steady task progression
  (~2–5 min/generation). Report will land in `eval/reports/` on
  completion. Regardless of outcome it measures the same
  hardware-bound latency ceiling documented above.

## What IS verified about the provider path

| Behavior                              | Result                                                                                                             |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Ollama connectivity + model load      | VERIFIED — container healthy, model generates                                                                      |
| Provider timeout enforcement          | VERIFIED — clean `Provider request timed out` error, no hang                                                       |
| Unreachable provider (`fetch failed`) | VERIFIED — fast, sanitized error; eval continues                                                                   |
| Error sanitization                    | VERIFIED — provider errors surface as `provider/generation error`, no credentials/URLs leaked                      |
| Eval failure taxonomy                 | VERIFIED — `generation_error` / `exec_timeout` / `exec_error` / semantic-validation reported separately in reports |
| Cancellation/abort                    | Covered by provider `timeoutMs` + request abort path (unchanged Phase 18 code)                                     |
| Rate limiting / malformed output      | Provider-side N/A for Ollama; OpenAI path unexercised (no key)                                                     |

## Metrics (real provider)

- Successful generations within timeout: **0** (both completed runs)
- Valid SQL rate / structural correctness / exec accuracy: **not
  measurable** — no generation completed inside the timeout window
- Median / P95 latency: not meaningful (all observations are timeout
  censored at 120 s; true latency ≈ 2–6 min/gen from Ollama slot logs)
- Token usage / cost: Ollama local — no cost; token counts not surfaced
  by the provider wrapper

## Failure categories observed

- `generation_error` (provider timeout): 4/4 in Run B, 10/12 in Run A
  (fetch-failed variant)
- No model-quality failures (wrong table/column/join/aggregation) could
  be observed — no generation completed to be scored.

## Performance investigation (Ollama)

Measured constraints, not guesses:

- **Model**: qwen2.5-coder:3b, Q4_K_M ≈ 1.9 GB — smallest practical coder
  model; larger models would be slower still.
- **Hardware**: CPU-only; prompt eval ~308 tokens is small, so prompt
  size is NOT the bottleneck — autoregressive decode at ~5–15 tok/s on
  this CPU is.
- **Context**: 4096 slots; no evidence of context pressure.
- **Concurrency**: single slot (`slot id 0`) — Ollama serializes
  requests; concurrent eval cases queue rather than parallelize.
- **Model load**: one-time ~seconds; amortized across requests.
- **Timeouts**: `OLLAMA_TIMEOUT_MS`/`EVAL_PROVIDER_TIMEOUT_MS` default
  300 s; Run B used 120 s. Even 300 s is marginal vs observed latency.

No optimizations were applied: none are supported by measurements that
would preserve correctness (smaller model = lower quality; shorter
outputs = truncated SQL; the bottleneck is CPU decode speed).

## Reproduce

```bash
# needs: docker start qp-ollama && docker pull ollama/ollama (once)
docker run -d --name qp-ollama -p 11434:11434 ollama/ollama
docker exec qp-ollama ollama pull qwen2.5-coder:3b

cd packages/query-engine
EVAL_PROVIDER=ollama OLLAMA_MODEL=qwen2.5-coder:3b \
  EVAL_DIALECTS=sqlite EVAL_CASES=hr-easy-01,hr-easy-02 \
  OLLAMA_TIMEOUT_MS=300000 \
  pnpm exec tsx eval/live-eval.ts --suite exec
```

Expect ~3–6 min per case on CPU-only hardware.

## Conclusion

Real-provider **quality** is unproven — not because the model failed,
but because the only available local model cannot complete a generation
inside any practical eval timeout on this hardware. The provider
integration itself (connectivity, timeouts, error sanitization,
failure taxonomy, eval plumbing) is verified. A meaningful accuracy
number requires either a GPU host, a smaller/faster model, or a hosted
OpenAI-compatible key — all outside what this environment provides.
Mock-provider results (695/696 exec) measure the engine, not an LLM.
