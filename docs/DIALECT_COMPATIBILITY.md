# Dialect Compatibility Matrix

Single source of truth: `packages/shared/src/dialect-capabilities.ts`
(`DIALECT_CAPABILITIES`, `setOpKeyword`, `setOpVersionNote`, `setOpEmittable`).
This document renders that matrix for humans and records which behaviors are
_emitted_ vs _live-verified_ per dialect.

Emittable ≠ verified. Capabilities describe what the engine may generate; the
verification columns record which dialects have been executed against a real
server in the Phase 15/16 eval harness.

## Feature matrix

| Feature                         | SQLite                  | PostgreSQL | MySQL                                    | Oracle                   | MSSQL | MongoDB                                   |
| ------------------------------- | ----------------------- | ---------- | ---------------------------------------- | ------------------------ | ----- | ----------------------------------------- |
| Query language                  | SQL                     | SQL        | SQL                                      | SQL                      | SQL   | find/aggregate pipeline                   |
| UNION / INTERSECT / EXCEPT      | yes                     | yes        | UNION yes; INTERSECT/EXCEPT **≥ 8.0.31** | yes (EXCEPT → **MINUS**) | yes   | not expressible                           |
| Window functions                | yes (≥ 3.25)            | yes        | yes (≥ 8.0)                              | yes                      | yes   | `$group`+`$setWindowFields` (not emitted) |
| CTEs                            | yes (≥ 3.8.3)           | yes        | yes (≥ 8.0)                              | yes                      | yes   | not expressible                           |
| CASE expressions                | yes                     | yes        | yes                                      | yes                      | yes   | not expressible                           |
| EXISTS / scalar / IN subqueries | yes                     | yes        | yes                                      | yes                      | yes   | not expressible                           |
| ILIKE                           | no (`LIKE` is ASCII-CI) | yes        | no (collation-dependent)                 | no                       | no    | n/a                                       |

## Emission conventions per dialect

### Pagination

| Dialect                     | Top-N (no offset)          | Offset pagination                                             |
| --------------------------- | -------------------------- | ------------------------------------------------------------- |
| SQLite / PostgreSQL / MySQL | `LIMIT n`                  | `LIMIT n OFFSET m`                                            |
| Oracle                      | `FETCH NEXT n ROWS ONLY`   | `OFFSET m ROWS FETCH NEXT n ROWS ONLY`                        |
| MSSQL                       | `SELECT TOP n`             | `ORDER BY (SELECT NULL) OFFSET m ROWS FETCH NEXT n ROWS ONLY` |
| MongoDB                     | `{"sort":{...},"limit":n}` | `{"sort":{...},"skip":m,"limit":n}`                           |

Notes:

- MSSQL `OFFSET … FETCH` **requires** `ORDER BY`; when the IR has no ordering
  the engine emits `ORDER BY (SELECT NULL)` so the statement stays valid.
- Oracle `FETCH FIRST/OFFSET` requires 12c+; the engine relies on it.
- Oracle never emits `LIMIT`; MSSQL never emits `LIMIT` (enforced by test).

### Identifier quoting

| Dialect                 | Style                                                 |
| ----------------------- | ----------------------------------------------------- |
| PostgreSQL              | `"column"` double quotes                              |
| MySQL                   | `` `column` `` backticks                              |
| SQLite / Oracle / MSSQL | bare identifiers (uppercase-folding caveat on Oracle) |

### Date/time literals

| Construct         | SQLite                          | PostgreSQL                          | MySQL                                | Oracle                                    | MSSQL                                                 |
| ----------------- | ------------------------------- | ----------------------------------- | ------------------------------------ | ----------------------------------------- | ----------------------------------------------------- |
| "today" filter    | `date('now')`                   | `CURRENT_DATE`                      | `CURDATE()`                          | `TRUNC(SYSDATE)`                          | `CAST(GETDATE() AS date)`                             |
| "this month"      | `date('now','start of month')`  | `date_trunc('month', CURRENT_DATE)` | `DATE_FORMAT(CURDATE(), '%Y-%m-01')` | `TRUNC(SYSDATE,'MM')`                     | `DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1)` |
| Year-range bounds | `'2020-01-01'` … `'2020-12-31'` | same                                | same                                 | `DATE '2020-01-01'` … `DATE '2020-12-31'` | `'2020-01-01'` … `'2020-12-31'`                       |

### Set operations

- Oracle spells difference `MINUS`, not `EXCEPT` — `setOpKeyword` maps it at
  emission time. `UNION`/`INTERSECT` are spelled identically everywhere.
- Per-branch pagination tails (`LIMIT`, `TOP`, `OFFSET`, `FETCH NEXT`) are
  stripped before set ops are joined so branches stay syntactically valid.
- MySQL `INTERSECT`/`EXCEPT` emit a version-floor warning
  (`setOpVersionNote`) because they require **MySQL ≥ 8.0.31**.
- MongoDB has no set-op equivalent in the emitted spec surface; the engine
  warns and omits them.

### Ordering determinism

- ORDER BY keys are wrapped as `(expr IS NULL) ASC|DESC, expr ASC|DESC` so NULL
  placement matches SQLite semantics (NULLs smallest) on every dialect —
  PostgreSQL sorts NULLs largest by default.
- Truncated (LIMIT/OFFSET) non-grouped queries get a primary-key tiebreak
  (`table.id ASC`) so top-N results are deterministic.
- Window `ORDER BY` specs get the same NULL-placement wrapper plus a PK
  tiebreak inside `OVER (…)`.

### Result normalization

`packages/database-adapters/src/shared/result-normalizer.ts` converts each
driver's raw cell shapes to API-safe values:

| Driver            | Raw shapes handled                                                                                                                                |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pg`              | `Date` (timestamptz→ISO, date→`YYYY-MM-DD`, timestamp→local wall time), `Buffer` (bytea→`$binary` base64), numeric/bigint as strings, JSON→object |
| `mysql2`          | `Date` (same rules), `Buffer` (BLOB), DECIMAL/BIGINT strings preserved, JSON→object                                                               |
| `tedious` (MSSQL) | `Date` (datetimeoffset→ISO, datetime2→local wall time, date→`YYYY-MM-DD`), `Buffer`→`$binary`                                                     |
| `oracledb`        | `Date` (TIMESTAMP/DATE), NUMBER→number, CLOB/VARCHAR2→string                                                                                      |
| `node:sqlite`     | INTEGER→number/bigint, REAL→number, TEXT→string, BLOB (`Uint8Array`)→`$binary`                                                                    |
| `mongodb`         | `ObjectId`→hex string, `Decimal128`/Decimal-like→string, `Date`→ISO, nested docs→JSON, `Buffer`→`$binary`                                         |

Non-finite numbers → `null`; unsafe `bigint` → decimal string;
unrecognized objects → `String(value)` fallback. Byte-cap enforcement
truncates row-wise and sets `truncated: true`.

## Live-verification status

| Dialect    | Container                    | Exec eval | Status                          |
| ---------- | ---------------------------- | --------- | ------------------------------- |
| SQLite     | `node:sqlite` in-process     | 136/136   | verified                        |
| PostgreSQL | `qp-eval-pg` (15432→5432)    | 136/136   | verified                        |
| MySQL      | `qp-eval-mysql` (13306→3306) | 136/136   | verified                        |
| MongoDB    | `qp-eval-mongo` (27017)      | 16/16     | verified                        |
| MSSQL      | —                            | —         | **not verified** (no container) |
| Oracle     | —                            | —         | **not verified** (no container) |

MongoDB set-op/window questions emit warnings instead of SQL (documented
limitations, not failures).

## Emission tests

`packages/query-engine/src/dialect-emission.test.ts` — 21 tests asserting
pagination forms, quoting styles, date expressions, set-op keywords/warnings,
window/group emission, and Mongo spec shapes across all six dialects.

`packages/database-adapters/src/shared/result-normalizer.test.ts` — 23 tests
covering per-driver temporal/numeric/binary/composite normalization shapes.

## Known limitations

- MSSQL and Oracle emissions are unit-verified only; no live containers exist
  in this environment. Oracle `MINUS` and `FETCH FIRST` syntax follow Oracle
  12c+ grammar but have not executed against a server.
- MySQL INTERSECT/EXCEPT correctness depends on server ≥ 8.0.31; the warning
  is advisory, not a hard gate.
- SQLite RIGHT/FULL JOIN need ≥ 3.39; the engine emits them but older bundled
  runtimes would fail — tracked as an adapter-level version concern.
- MongoDB `$setWindowFields` (server 5.0+) is intentionally not emitted;
  window questions degrade to warnings.
