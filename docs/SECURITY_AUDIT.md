# Security, Privacy & Performance Audit — Phase 18 (+ Phase 21 addendum)

## Phase 21 addendum — regression verification & new evidence

| Area                                     | Phase 21 result                                                                                                                                                                                    |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Session ownership                        | **Fixed gap**: `requireActiveSession` now enforces `session.userId` ↔ auth cookie on all 20 call sites; anonymous capability model preserved. Tests: `auth.test.ts` +2, acceptance step 19 updated |
| SQL single-statement guard               | Expanded `sql-guard.test.ts` 5→9 tests: stacked statements behind comments/literals, leading/double semicolons, CTE/subquery/union/window acceptance, unterminated-comment edge                    |
| MongoDB allowlist                        | Re-verified — 17 readonly-validator tests green ($where, $out/$merge/$function, nested ops, $lookup restrictions, $facet recursion)                                                                |
| Sensitive approvals                      | Re-verified — 10 tests: cross-session reuse, question-modification reuse, TTL, out-of-set/non-sensitive/nonexistent columns                                                                        |
| Session expiry                           | Re-verified — expired sessions rejected on read + schema ops; lazy expiry purges files                                                                                                             |
| Auth                                     | Re-verified — scrypt hashing, signed httpOnly cookie, tamper rejection, generic login errors, logout invalidation                                                                                  |
| Privacy invariant                        | Re-verified — generation prompts contain schema/question only; no DB rows or credentials reach providers (eval + code path unchanged)                                                              |
| Metrics exposure                         | Verified — labels bounded (method/route/status/dialect/mode/result); no session IDs, SQL, rows, or credentials; survives Postgres outage                                                           |
| Rate limiting                            | Verified under load — exactly 20×200/10×429 single-session generate flood; 10/min auth cap enforced                                                                                                |
| Read-only execution                      | Re-verified — sql-engine AST validation + per-dialect DB enforcement (pg/mysql/oracle READ ONLY txn, sqlite readOnly file, mssql/sqlserver via validator + txn rollback, mongo allowlist)          |
| SSRf/host guard, timeouts, row/byte caps | Unchanged; covered by existing adapter + acceptance tests                                                                                                                                          |

New files: `docs/PHASE_21_AUDIT.md`, `docs/PHASE_21_LOAD_TEST_REPORT.md`,
`tests/load/load-test.mts`, compare/seed/unicode regression tests.

Audit of the QueryPilot monorepo against `docs/THREAT_MODEL.md` (T1–T24) plus the
"not audited" items from `docs/FULL_PROJECT_AUDIT.md`: prompt injection via
schema identifiers, dependency vulnerabilities, body fuzzing, concurrent races,
resource leaks, frontend XSS, log redaction, and performance baselines.

## Findings fixed in this phase

| #   | Finding                                                                                                                                                                                                                                       | Severity      | Fix                                                                                                                                                                                                                                                                                                                                |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1  | `pnpm audit --prod`: 43 vulnerabilities (3 critical, 17 high) — fastify 4.x EOL (proxy-addr IP spoofing, request-validation bypasses, body-replacement), mongodb driver SRV redirect, react-router ReDoS/open-redirect, zod memory exhaustion | Critical/High | Upgraded `fastify` 4→5.12.8, all `@fastify/*` plugins to v5-compatible majors, `mongodb` 6→7.10.0, `react-router-dom` 6→7.18.7, `zod` 3→4.6.7 (migrated `ZodTypeDef` `satisfies` clauses), `fast-uri` override ≥3.1.9. **Result: 0 critical / 0 high; a small number of low/moderate transitive findings remain** (see §Residual). |
| F2  | `trustProxy: true` trusted `X-Forwarded-For` from any source → IP spoofing → rate-limit bypass                                                                                                                                                | High          | New `TRUST_PROXY` env (default: loopback/link-local/ULA + RFC1918 ranges only) in `apps/api/src/env.ts` / `server.ts`.                                                                                                                                                                                                             |
| F3  | `ConnectionManager.connect()` check-then-set race across `await adapter.connect()` → cap overshoot; disconnect during in-flight connect leaked a live connection; same-session concurrent connects orphaned a connection                      | Medium        | In-flight connects now count against the cap, carry a cancellation token, and same-session connects are serialized through a promise chain (`connection-manager.ts`).                                                                                                                                                              |
| F4  | Fastify content-type parser errors (body too large → 413, malformed JSON → 400, unsupported media → 415) fell through to the generic handler and returned **500**                                                                             | Medium        | `error-handler.ts` now maps any framework `statusCode` in [400,500) to the correct response with safe messages; 429 keeps `retryAfterSeconds`.                                                                                                                                                                                     |
| F5  | SQL identifiers interpolated into RAW fragments (scalar-subquery filters, correlated `EXISTS`) were not validated                                                                                                                             | Medium        | `plan-enricher.ts` guards interpolated identifiers before emission.                                                                                                                                                                                                                                                                |
| F6  | Mock provider emitted unquoted/unsafe identifiers and unescaped literals on quoting dialects; `THEN '${thenValue}'` unescaped                                                                                                                 | Medium/Low    | `identSql`/`literalSafe` helpers applied at all emission sites; `semantic-validator.ts` now matches identifiers quote-tolerantly; filter-value escaping verified per dialect (mysql `\\`, pg/sqlite `\`).                                                                                                                          |
| F7  | Prompt injection via schema identifiers reaching LLM prompts                                                                                                                                                                                  | Medium        | `prompt-builder.ts` sanitizes table/column names (`buildSystemPrompt`) and entity/metric/join identifiers (`summarizePlan`).                                                                                                                                                                                                       |
| F8  | SSRF host guard missed `fe80::/10` link-local range and IPv4-embedded IPv6 forms                                                                                                                                                              | Medium        | `host-guard.ts` covers the full fe80–febf first-hextet range, `::ffff:`/`::` IPv4-mapped forms, `fd00:ec2::254`.                                                                                                                                                                                                                   |

## Verified controls (no change needed)

- **T1/T2** — Sessions are random UUIDv4 bearer IDs in request bodies (not ambient
  cookies), so classic CSRF does not apply; `sessionStorage` (tab-scoped) holds the
  ID client-side; execute requires `confirm: true` + server-side re-validation.
  `@fastify/cookie` + `SESSION_SIGNING_SECRET` are registered for the Phase 19
  auth work.
- **T3/T16/T23** — Client-supplied queries are re-parsed server-side; AST
  allow-lists in `apps/sql-engine` (`readonly_allowlist.py`,
  `readonly-validator.ts` for mongo); SQL adapters run inside `READ ONLY`
  transactions with `statement_timeout`; sqlite opens `readOnly: true` on a
  fresh connection per query (session-scoped pragmas/ATTACH cannot persist).
- **T9/T10/T21** — Pino `redact` covers auth/cookie/password/apiKey/token/
  secret/connectionString paths; no route logs credentials or row data; driver
  errors map to sanitized `AppError`s.
- **T11** — Covered by F5–F7 plus `security-hardening.test.ts` (10 tests:
  host-guard blocks, prompt sanitization, identifier/literal emission).
- **T12/T12a/T24** — All stores are session-scoped; connections keyed by
  session ID; schema-free mode marks `identifierScope: "syntax_only"` and is
  never execution-eligible without a schema.
- **T13/T14** — `timeoutMs`/`maxRows`/`maxResultBytes` per execute; pg/mysql
  enforce `statement_timeout`/`maxTimeMS`; multipart limits (fileSize + files:1);
  `UPLOAD_MAX_*` env caps; explicit `API_BODY_LIMIT_BYTES` (default 1 MiB).
- **T17/T18** — `assertSingleStatement` on every adapter; mongo strict
  allow-list validator rejects `$out`/`$merge`/JS operators.
- **T19** — sqlite `readOnly` connections + single-statement guard; file opens
  are confined to the session workspace (filename sanitized, magic-byte MIME
  checked on upload).
- **Frontend XSS** — `CodeDisplay.tsx` escapes HTML _before_ regex
  highlighting; React escapes all other output; no other `dangerouslySetInnerHTML`.
- **CSV formula injection** — N/A: the app imports CSV/JSON but never exports
  CSV; imports use parameterized inserts + `[a-z0-9_]` identifier
  normalization.
- **Concurrent races** — In-memory `Map` store methods are synchronous (no
  interleaving); `ConnectionManager` races fixed (F3) + 3 regression tests.
- **T6** — Executions logged with requestId/sessionId/rowCount (no query text
  or rows); rejected requests logged by the error handler.

## New tests

- `packages/query-engine/src/security-hardening.test.ts` — 10 tests (host-guard
  IPv6/metadata blocks, prompt-builder sanitization, identifier/literal safety).
- `apps/api/src/connections/connection-manager.test.ts` — 3 tests (cap counts
  in-flight connects, disconnect-during-connect teardown, same-session
  serialization).
- `apps/api/src/security-transport.test.ts` — 5 tests (413/400/415 handling,
  deep-nesting, secret non-reflection).

## Benchmarks (`eval/benchmark.ts`, mock provider)

| Metric                 | Result                                                         |
| ---------------------- | -------------------------------------------------------------- |
| Generation latency     | p50 ≤ 1.0 ms, p95 ≤ 1.8 ms across easy→expert questions (n=25) |
| Execution — sqlite     | p50 0.4 ms, p95 1.1 ms                                         |
| Execution — postgresql | p50 3.9 ms, p95 12.8 ms                                        |
| Execution — mysql      | p50 3.5 ms, p95 22.8 ms                                        |

Mock-provider numbers measure engine cost only; real LLM latency dominates in
production. Run: `tsx eval/benchmark.ts --iterations 25 --exec-iterations 5`.

## Residual risks / limitations

- **Pre-fetch result memory**: pg/mysql/sqlite materialize full result sets
  before applying `maxRows`/`maxResultBytes` (driver APIs buffer eagerly).
  Bounded by `statement_timeout`/`timeoutMs`; a dedicated SELECT-only DB account
  (recommended in T23) plus egress policy is the deployment mitigation.
- **Metadata store**: `METADATA_STORE=memory` remains single-process and
  loses state on restart; production deployments must use
  `METADATA_STORE=postgres` (Phase 19 `PostgresMetadataStore` + migrations).
- **Session model**: anonymous sessions remain bearer sessionId capability
  URLs by design. Authenticated sessions (`AUTH_ACCOUNTS_ENABLED=true`)
  are now owner-scoped — Phase 21 enforces that the signed auth cookie
  matches `session.userId` on every session-scoped route; foreign or
  anonymous access returns `SESSION_EXPIRED` without disclosing the
  session's existence. Verified by `auth.test.ts` ("enforces session
  ownership") and acceptance step 19.
- **MSSQL/Oracle**: see Phase 20 release-status doc for current
  live-verification status.
- **`mock-llm-provider.ts`** retains a small number of benign eslint
  warnings (cosmetic).
