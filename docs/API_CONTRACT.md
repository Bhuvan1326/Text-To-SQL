# QueryPilot — API Contract (v1)

Base URL: `/api`
Format: JSON over HTTPS. All timestamps ISO-8601 UTC. All endpoints return a
`requestId` (UUIDv4) for correlation with logs.

This document is the maintained human-readable contract for the implemented
API. Route handlers validate requests with the Zod schemas in
`packages/shared/src/schemas/`; no machine-readable OpenAPI document is
currently generated or served (see §10). Endpoints marked **(not
implemented)** document intended surface area that does not exist yet —
callers must not rely on them.

---

## 0. Conventions

### Standard error envelope

```json
{
  "status": "error",
  "requestId": "b3f1...",
  "error": {
    "code": "SCHEMA_NOT_FOUND",
    "message": "No schema has been provided for this session.",
    "details": null
  }
}
```

- Never includes stack traces, internal paths, credentials, or provider
  error payloads verbatim.
- `code` is a stable machine-readable enum (see §9 Error Codes).

### Standard success envelope

```json
{
  "status": "success",
  "requestId": "b3f1...",
  "data": { ... }
}
```

### Auth

- Guest sessions: no credentials required. Sessions are addressed by an
  unguessable UUID (`sessionId`) sent in request bodies — there is no
  ambient session cookie.
- Registered accounts (optional, feature-flagged via
  `AUTH_ACCOUNTS_ENABLED`): `POST /api/auth/register`,
  `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
  (see §8). Login/register set a signed httpOnly `qp_auth` cookie
  (`AUTH_COOKIE_NAME`); when present, `POST /api/sessions` stamps the
  session's `userId` with the account. When the flag is off the routes
  are not registered and return 404.

### Rate limiting

All endpoints are subject to per-IP and per-session limits (see
`packages/security/rate-limiter`); limited responses return HTTP 429 with
`code: RATE_LIMITED` and a `Retry-After` header.

---

## 1. Sessions

### `POST /api/sessions`

Create a new guest or authenticated session.

Request:

```json
{ "locale": "en" }
```

Response `201`:

```json
{
  "status": "success",
  "data": {
    "sessionId": "sess_01H...",
    "userId": "user_01H...",
    "mode": null,
    "dialect": null,
    "createdAt": "2026-08-24T10:00:00Z",
    "expiresAt": "2026-08-24T22:00:00Z",
    "privacy": { "cloudAiEnabled": true, "saveHistory": false, "saveUploadedDb": false }
  }
}
```

`userId` is the owning account's ID when created with a valid `qp_auth`
cookie, otherwise `null`.

### `GET /api/sessions/:id`

Returns session state: mode, dialect, schema snapshot summary (not full
schema payload), privacy settings, expiry.

### `DELETE /api/sessions/:id`

Deletes session, purges temp workspace (uploaded files, imported SQLite),
and (if `saveHistory` was off) purges any history rows. Returns `204`.
This is the "delete all session data" control from the Privacy panel.

---

## 2. Schema

### `POST /api/schema/parse`

Parse pasted DDL / manually entered schema (Query Generator or Schema-Only
mode). No file involved.

Request:

```json
{
  "sessionId": "sess_01H...",
  "dialect": "postgresql",
  "input": {
    "type": "ddl_text",
    "content": "CREATE TABLE employees (...);"
  }
}
```

`input.type`: `"ddl_text" | "manual"`. `manual` accepts a structured array of
tables/columns/relationships instead of raw DDL.

Response `200`:

```json
{
  "status": "success",
  "data": {
    "schemaId": "schema_01H...",
    "tables": [
      {
        "name": "employees",
        "columns": [
          { "name": "id", "type": "integer", "nullable": false, "primaryKey": true },
          { "name": "salary", "type": "numeric", "nullable": true, "sensitive": true }
        ],
        "foreignKeys": [{ "column": "department_id", "references": "departments.id" }],
        "approxRowCount": null
      }
    ],
    "warnings": []
  }
}
```

### `POST /api/schema/upload`

Multipart upload: SQLite `.db/.sqlite/.sqlite3`, CSV, or SQL schema file.
Enforces max size / MIME verification / filename sanitization server-side.

Response `200` (CSV example — returns inferred schema for **approval**,
does not yet commit it):

```json
{
  "status": "success",
  "data": {
    "schemaId": "schema_01H...",
    "sourceType": "csv_import",
    "requiresApproval": true,
    "tables": [
      {
        "name": "orders_import",
        "columns": [{ "name": "amount", "type": "numeric", "nullable": true }]
      }
    ],
    "warnings": ["Column 'Customer Name' normalized to 'customer_name'."]
  }
}
```

### `POST /api/schema/:schemaId/approve`

Commits an approved inferred schema (CSV/JSON import) to the session.

### `GET /api/schema/:sessionId`

Returns the currently approved schema snapshot summary for a session.

---

## 3. Query

### `POST /api/query/generate`

`schemaId` is **optional**. Omit it (or send `null`) to generate a query with
no schema context — identifiers are inferred from the question and the result
is marked `schemaContext: "none"` with `safety.identifierScope: "syntax_only"`.
Never claim schema verification for such results; execution still requires a
schema-backed session.

Request:

```json
{
  "sessionId": "sess_01H...",
  "schemaId": "schema_01H...",
  "dialect": "postgresql",
  "inputLanguage": "mr",
  "outputLanguage": "mr",
  "question": "सर्वाधिक पगार असलेले १० कर्मचारी दाखवा",
  "priorQueryId": null
}
```

Response `200` — structured generation result (matches spec §7 contract):

```json
{
  "status": "success",
  "data": {
    "queryId": "qgen_01H...",
    "status": "success",
    "dialect": "postgresql",
    "queryType": "SELECT",
    "query": "SELECT name, salary FROM employees ORDER BY salary DESC LIMIT 10",
    "formattedQuery": "SELECT\n  name,\n  salary\nFROM employees\nORDER BY salary DESC\nLIMIT 10",
    "queryLanguage": "sql",
    "explanation": "सर्वाधिक पगारानुसार पहिले १० कर्मचारी दाखवले आहेत.",
    "tablesUsed": ["employees"],
    "columnsUsed": ["name", "salary"],
    "assumptions": ["'सर्वाधिक पगार' interpreted as descending salary order."],
    "needsClarification": false,
    "clarificationQuestion": null,
    "confidence": 0.92,
    "warnings": [],
    "safety": {
      "validated": true,
      "readOnly": true,
      "issues": [],
      "identifierScope": "schema"
    },
    "schemaContext": "provided",
    "inferredIdentifiers": [],
    "complexity": "medium",
    "semanticValidation": { "passed": true, "issues": [] },
    "executionEligible": true
  }
}
```

Schema-free results additionally carry `schemaContext: "none"`, a populated
`inferredIdentifiers` array, `safety.identifierScope: "syntax_only"`,
`executionEligible: false`, and warnings explaining that identifiers are
inferred and unverified.

`complexity` is a deterministic estimate (`easy` | `medium` | `hard` |
`expert`) derived from the detected plan structures (joins, grouping, windows,
subqueries, set operations, case expressions, date ranges). `semanticValidation`
reports whether the generated query covers every requirement extracted into the
query plan; when it fails, `executionEligible` is `false` and the execute route
rejects the stored query server-side. `confidence` is computed from measurable
signals (schema availability, identifier uncertainty, validation outcome), not
an arbitrary percentage.

For MongoDB dialect, `queryLanguage: "mongodb_pipeline"` and `query` holds a
JSON-stringified pipeline; UI must label it "MongoDB Aggregation Pipeline,"
never "SQL."

When clarification is required:

```json
{
  "status": "success",
  "data": {
    "queryId": "qgen_01H...",
    "status": "needs_clarification",
    "needsClarification": true,
    "clarificationQuestion": "Do you mean total salary per department, or each employee's individual salary?",
    "query": null
  }
}
```

### `POST /api/query/validate`

Re-validate a query (used after manual edit in the SQL editor).
Request: `{ "sessionId", "schemaId"?, "dialect", "query" }` — `schemaId` is
optional; when omitted, validation is syntax/read-only only and no
identifier-authorization check is performed.
Response: safety report (`validated`, `readOnly`, `issues[]`,
`unauthorizedIdentifiers[]`, `identifierScope`) — same validator used
internally before execution, exposed here so the UI can show live validation
as the user edits.

### `POST /api/query/execute`

**Only valid in Private Execution Mode**, and only after
`POST /api/query/validate` (or the original `generate` call) reports
`validated: true`. Requires explicit `confirm: true` echoing the UI
confirmation dialog. Execution always requires `session.schemaId` plus an
executable target (uploaded SQLite file or live remote connection); queries
generated without a schema cannot be executed. The server also rejects
execution when the generating query's dialect does not match the executable
target's dialect.

Request:

```json
{
  "sessionId": "sess_01H...",
  "queryId": "qgen_01H...",
  "query": "SELECT name, salary FROM employees ORDER BY salary DESC LIMIT 10",
  "confirm": true
}
```

Response `200`:

```json
{
  "status": "success",
  "data": {
    "executionId": "exec_01H...",
    "columns": [
      { "name": "name", "type": "text" },
      { "name": "salary", "type": "numeric" }
    ],
    "rows": [["Asha Patil", 185000], ["..."]],
    "rowCount": 10,
    "truncated": false,
    "executionTimeMs": 42,
    "chartSuggestion": { "type": "bar", "x": "name", "y": "salary" }
  }
}
```

Server re-validates the query independent of client claims before running
it (see Threat Model T3).

### `POST /api/query/explain` — (not implemented)

Reserved for a future phase. Today the natural-language explanation is
returned inline in the `generate` and `follow-up` responses
(`explanation`/`assumptions` fields); there is no standalone explain
endpoint.

### `POST /api/query/follow-up`

Request:

```json
{
  "sessionId": "sess_01H...",
  "priorQueryId": "qgen_01H...",
  "question": "Only from the Pune department.",
  "outputLanguage": "en"
}
```

Behaves like `generate`, but seeds the semantic IR from the prior query's IR
and regenerates the full query from scratch (never text-appends). If the
follow-up implies a different schema/dialect, returns
`status: "needs_confirmation"` with a `confirmationPrompt` field instead of
a query.

---

## 3b. Remote Database Connections

Session-scoped live connections to PostgreSQL, MySQL, Oracle, SQL Server, and
MongoDB. Credentials are accepted in request bodies, held only in the API's
in-memory connection manager, and never persisted, logged, or echoed back —
status views carry a credential-free `label` only. Connections are reaped
after `DB_CONNECTION_IDLE_TIMEOUT_MINUTES` of inactivity and closed on
session deletion; `MAX_CONCURRENT_DB_CONNECTIONS` caps total live connections.

Dialect config is a discriminated union on `dialect`
(`remoteConnectionConfigSchema` in `@querypilot/shared`):

- `postgresql` / `mysql`: `{ host, port, database, username, password?, sslMode? }`
  — `sslMode`: `"disable" | "prefer" | "no-verify" | "require"`.
- `oracle`: `{ host, port, username, password?, serviceName? | sid? | connectString?, sslMode? }`
  — exactly one of `serviceName` / `sid` / `connectString`.
- `sqlserver`: `{ server, port?, database?, username?, password?, encrypt?, trustServerCertificate? }`.
- `mongodb`: `{ uri, database?, tls?, authSource?, directConnection? }` — full
  MongoDB connection URI (credentials embedded in the URI are supported and
  equally protected).

### `POST /api/connections/test`

Validates credentials and network reachability **without** attaching the
connection to a session. Does not require a session.

Request: `{ "config": <remoteConnectionConfig> }`
Response `200`: `{ "status": "success", "data": { "ok": true } }`
Errors: `VALIDATION_ERROR`, `CONNECTION_FAILED` (sanitized — driver internals
are never exposed), rate-limited like uploads.

### `POST /api/connections`

Opens a session-scoped connection (replaces any existing one for the session).

Request: `{ "sessionId": "sess_...", "config": <remoteConnectionConfig> }`
Response `201` — `ConnectionStatusView`:

```json
{
  "status": "success",
  "data": {
    "dialect": "postgresql",
    "label": "app-db @ db.internal:5432",
    "status": "connected",
    "connectedAt": "...",
    "lastUsedAt": "..."
  }
}
```

### `GET /api/connections/:sessionId`

Returns the `ConnectionStatusView` for the session's active connection, or
`404 NOT_FOUND` when none exists.

### `DELETE /api/connections/:sessionId`

Disconnects and releases the connection. If the session's active schema
snapshot came from this connection (`sourceType: "remote_connection"`), the
session's `executionAllowed` flag is cleared — the schema remains usable for
generation in schema-only mode. `204` on success.

### `GET /api/connections/:sessionId/objects?kind=&parent=`

Browses live metadata for connection UIs: `kind` ∈ `schemas | tables |
collections`, optional `parent` scopes the listing (schema name for SQL
dialects, database name for MongoDB). Response:
`{ "objects": [{ "name", "kind", "parent?" }] }`.

### `POST /api/connections/:sessionId/schema`

Introspects the connected database and commits the normalized schema as the
session's snapshot (`sourceType: "remote_connection"`), enabling query
generation and setting `executionAllowed: true`.

Request:

```json
{
  "schema": "public", // optional — SQL schema / Postgres search_path scope
  "database": "analytics", // optional — MongoDB database override
  "collection": "orders" // optional — restrict snapshot to one Mongo collection
}
```

Response `200`: `{ "schemaId", "sourceType": "remote_connection", "dialect",
"tables": [...], "warnings": [] }` — same shape as `POST /api/schema/parse`.
Introspection pulls **metadata only** (names, types, keys, indexes) — never
row data.

---

## 4. History

### `GET /api/history?sessionId=...&page=&pageSize=`

Returns saved queries (only if `saveHistory` privacy setting is enabled).

### `POST /api/history`

Saves a specific `queryId` (and its result metadata, never raw rows beyond
what's already been shown) to history. No-op / `403 HISTORY_DISABLED` if the
privacy setting is off.

### `DELETE /api/history/:id`

Deletes one history entry.

---

## 5. Settings (Privacy + App)

### `GET /api/settings?sessionId=...`

```json
{
  "status": "success",
  "data": {
    "privacy": {
      "cloudAiEnabled": true,
      "localModelEnabled": false,
      "saveQueryHistory": false,
      "saveUploadedDatabase": false,
      "allowTelemetry": false
    },
    "app": { "theme": "light", "defaultDialect": "sqlite" }
  }
}
```

### `PATCH /api/settings`

Partial update of the above; changing `cloudAiEnabled: false` immediately
restricts `/query/generate` to the local (Ollama) or mock provider only,
returning `code: CLOUD_AI_DISABLED` if none is configured.

---

## 6. Export

### `GET /api/query/:executionId/export.csv` — (not implemented)

Reserved for a future phase. The UI currently offers copy-to-clipboard for
generated queries; there is no server-side CSV export endpoint.

---

## 7. Health / Readiness

### `GET /health` — liveness, no dependencies checked, always fast.

### `GET /ready` — checks sql-engine reachability and, when

`METADATA_STORE=postgres`, Postgres connectivity (reported as
`database: "skipped_memory_store"` in memory mode). Returns 503 when any
checked dependency fails.

---

## 8. Auth (optional, feature-flagged)

Enabled by `AUTH_ACCOUNTS_ENABLED=true`. Endpoints are not registered
(otherwise → 404) and auth/login/register are rate-limited per IP
(`AUTH_RATE_LIMIT_PER_MINUTE`, default 10/min).

### `POST /api/auth/register` — `{ email, password }`

`email` must be a valid address (≤254 chars, normalized to lowercase);
`password` must be 8–128 chars. Passwords are hashed with scrypt
(per-user salt, `scrypt$N$r$p$salt$hash` format) — hashes are never
returned. Response `201` returns `{ userId, email, createdAt }` and sets
the signed `qp_auth` cookie (httpOnly, SameSite=Lax, `Secure` in
production, TTL = `SESSION_TTL_HOURS`). Duplicate email → 400.

### `POST /api/auth/login` — `{ email, password }`

Verifies credentials (timing-safe comparison) and sets the `qp_auth`
cookie. Wrong password and unknown email return the same generic
`401 UNAUTHORIZED` ("Invalid email or password.") to prevent account
enumeration.

### `POST /api/auth/logout`

Clears the `qp_auth` cookie. Returns `{ loggedOut: true }`.

### `GET /api/auth/me`

Returns the authenticated user `{ userId, email, createdAt }`, or
`401 UNAUTHORIZED` when the cookie is absent, forged, or the account no
longer exists.

---

## 9. Error Codes (non-exhaustive, extended during implementation)

| Code                    | Meaning                                                                              | HTTP |
| ----------------------- | ------------------------------------------------------------------------------------ | ---- |
| `SCHEMA_NOT_FOUND`      | No schema associated with session/request                                            | 404  |
| `EMPTY_QUESTION`        | NL question is empty/whitespace                                                      | 400  |
| `UNSUPPORTED_DIALECT`   | Dialect not in supported/scaffolded list                                             | 400  |
| `INVALID_FILE`          | Upload failed MIME/size/format checks                                                | 400  |
| `CORRUPT_DATABASE`      | Uploaded SQLite file failed to open/parse                                            | 422  |
| `UNKNOWN_IDENTIFIER`    | Generated/edited query references unauthorized table/column                          | 422  |
| `LLM_INVALID_RESPONSE`  | Model output failed JSON parse + repair                                              | 502  |
| `UNSAFE_QUERY`          | Query failed validator safety rules                                                  | 422  |
| `EXECUTION_NOT_ALLOWED` | Execute called outside Private Execution Mode / without confirm                      | 403  |
| `DB_CONNECTION_FAILED`  | Could not reach connected database                                                   | 502  |
| `QUERY_TIMEOUT`         | Execution exceeded timeout                                                           | 504  |
| `RESULT_TOO_LARGE`      | Result exceeded row/size cap (returned truncated, not an error, unless hard cap hit) | 413  |
| `RATE_LIMITED`          | Rate limit exceeded                                                                  | 429  |
| `PROVIDER_UNAVAILABLE`  | Configured LLM provider unreachable/misconfigured                                    | 502  |
| `CLOUD_AI_DISABLED`     | Cloud AI disabled in privacy settings and no local provider configured               | 409  |
| `HISTORY_DISABLED`      | History save/read attempted while setting is off                                     | 403  |
| `SESSION_EXPIRED`       | Session token expired                                                                | 401  |
| `UNAUTHORIZED`          | Missing/invalid auth cookie or bad credentials                                       | 401  |
| `VALIDATION_ERROR`      | Request body failed schema validation                                                | 400  |
| `NOT_FOUND`             | Resource not found                                                                   | 404  |
| `INTERNAL_ERROR`        | Unexpected server error (details never leaked)                                       | 500  |

---

## 10. OpenAPI

Not yet generated — the route handlers validate via Zod schemas in
`packages/shared/schemas` but no OpenAPI document or Swagger UI is
currently served. This section is reserved for a future phase.
