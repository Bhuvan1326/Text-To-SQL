# QueryPilot — Full Project Audit (PARTIAL)

> **Superseded for current status.** This is a point-in-time audit from an
> early phase — its "Known gaps" (authentication, live remote execution,
> Playwright E2E, Docker verification, durable metadata store) have since
> been implemented. For the authoritative implemented/verified/deferred
> breakdown see [`RELEASE_STATUS.md`](RELEASE_STATUS.md); for the security
> audit see [`SECURITY_AUDIT.md`](SECURITY_AUDIT.md).

**Status of this document:** the audit brief covers 55 areas. This pass covered a
subset in depth; it did **not** complete the full forensic audit. Everything marked
VERIFIED below was exercised by an automated test or live run in this pass. Areas
not listed as audited were not examined here.

## Results (final, from a clean rebuild)

| Check                                 | Result                                                    |
| ------------------------------------- | --------------------------------------------------------- |
| TypeScript unit tests                 | 164 passed                                                |
| Integration tests (real sql-engine)   | 32 passed                                                 |
| Python tests                          | 34 passed                                                 |
| ESLint / Prettier / typecheck / build | clean                                                     |
| ruff check / ruff format / mypy       | clean                                                     |
| Docker                                | BLOCKED BY ENVIRONMENT (no Docker daemon in this sandbox) |

## Audited in this pass

| Area                                              | Status                            | Evidence                                                       |
| ------------------------------------------------- | --------------------------------- | -------------------------------------------------------------- |
| Rate limiting (generate/follow-up/execute/upload) | VERIFIED (fixed: BUG-001/002/003) | live 15-request reproduction; mutation-checked regression test |
| Session expiry data removal                       | VERIFIED (fixed: BUG-004/005)     | live upload->expire->disk check; 5 hermetic tests              |
| Baseline regression (all earlier suites)          | VERIFIED                          | counts above                                                   |

## Not audited in this pass (honest list)

Prompt-injection via schema identifiers (manual schema input accepts arbitrary
names and the prompt builder interpolates them unescaped; the SQL validator remains
the authoritative control, but the prompt itself is not hardened), CSV formula/
injection payloads, huge/deep JSON, upload filename edge cases beyond existing
tests, malformed-body / wrong-type API fuzzing across every endpoint, concurrent
request races on the in-memory store, resource-leak soak testing, frontend
dead-button/race/XSS review (the code-display component uses
`dangerouslySetInnerHTML` after HTML-escaping and has not been independently
fuzzed), accessibility audit, dependency vulnerability scan, logging-redaction
verification, and the SECURITY_AUDIT / ARCHITECTURE_AUDIT / TEST_RESULTS documents.

## Known gaps (unchanged)

Authentication, live execution for PostgreSQL/MySQL/Oracle/MSSQL/MongoDB,
frontend automated tests and Playwright E2E, Docker run verification, and the
in-memory metadata store (state is lost on API restart).
