import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { __resetEnvCacheForTests } from "../../apps/api/src/env.js";
import { buildServer } from "../../apps/api/src/server.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const demoDbPath = path.join(__dirname, "../../sample-data/demo.sqlite");

/**
 * Production acceptance suite — exercises the §12 checklist end-to-end through
 * the real Fastify stack (plugins, routes, store, sql-engine client) with the
 * deterministic mock LLM provider and the bundled demo.sqlite.
 *
 * Requires apps/sql-engine reachable at SQL_ENGINE_URL (default :4100), same as
 * the rest of tests/integration.
 */
describe("Production acceptance — authenticated user journey", () => {
  let app: FastifyInstance;
  let authCookie: string;
  let userId: string;
  let sessionId: string;
  let manualSchemaId: string;
  let uploadSchemaId: string;
  let queryId: string;
  let historyId: string;

  const authed = (extra: Record<string, unknown> = {}) => ({
    cookies: { qp_auth: authCookie },
    ...extra
  });

  beforeAll(async () => {
    process.env.LLM_PROVIDER = "mock";
    process.env.AUTH_ACCOUNTS_ENABLED = "true";
    process.env.WORKSPACE_ROOT = path.join(__dirname, "../../.tmp-acceptance-workspaces");
    __resetEnvCacheForTests();
    app = await buildServer();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    delete process.env.AUTH_ACCOUNTS_ENABLED;
    __resetEnvCacheForTests();
  });

  it("1. user registration succeeds and returns a signed session cookie", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: "acceptance@example.com", password: "acceptance-pass-1" }
    });
    expect(res.statusCode).toBe(201);
    userId = res.json().data.userId as string;
    expect(userId).toBeTruthy();

    const setCookie = String(res.headers["set-cookie"]);
    expect(setCookie).toContain("qp_auth=");
    expect(setCookie).toContain("HttpOnly");
    const pair = setCookie.split(";")[0]!;
    authCookie = pair.slice(pair.indexOf("=") + 1);
    expect(authCookie.length).toBeGreaterThan(0);
  });

  it("2. user login succeeds and /me returns the account", async () => {
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "acceptance@example.com", password: "acceptance-pass-1" }
    });
    expect(login.statusCode).toBe(200);

    const me = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      cookies: { qp_auth: authCookie }
    });
    expect(me.statusCode).toBe(200);
    expect(me.json().data.userId).toBe(userId);
    expect(me.json().data.email).toBe("acceptance@example.com");
  });

  it("3. creating a workspace binds the session to the authenticated user", async () => {
    const res = await app.inject(
      authed({ method: "POST", url: "/api/sessions", payload: { locale: "en" } })
    );
    expect(res.statusCode).toBe(201);
    sessionId = res.json().data.sessionId as string;
    expect(res.json().data.userId).toBe(userId);
    expect(res.json().data.mode).toBe("query_generator");
  });

  it("4. generates a query with no schema supplied (schema-free mode)", async () => {
    const res = await app.inject(
      authed({
        method: "POST",
        url: "/api/query/generate",
        payload: {
          sessionId,
          dialect: "sqlite",
          inputLanguage: "en",
          outputLanguage: "en",
          question: "Show employees whose salary is less than 100000."
        }
      })
    );
    expect(res.statusCode).toBe(200);
    const data = res.json().data;
    expect(data.schemaContext).toBe("none");
    expect(data.query).toContain("employees");
    expect(data.warnings.join(" ")).toMatch(/No schema provided/i);
  });

  it("5. generates a query from a manually supplied schema", async () => {
    const parse = await app.inject(
      authed({
        method: "POST",
        url: "/api/schema/parse",
        payload: {
          sessionId,
          dialect: "sqlite",
          input: {
            type: "manual",
            tables: [
              {
                name: "products",
                columns: [
                  { name: "id", type: "INTEGER", nullable: false, primaryKey: true },
                  { name: "name", type: "TEXT", nullable: true, primaryKey: false },
                  { name: "price", type: "REAL", nullable: true, primaryKey: false }
                ],
                foreignKeys: []
              }
            ]
          }
        }
      })
    );
    expect(parse.statusCode).toBe(200);
    manualSchemaId = parse.json().data.schemaId as string;

    const gen = await app.inject(
      authed({
        method: "POST",
        url: "/api/query/generate",
        payload: {
          sessionId,
          schemaId: manualSchemaId,
          dialect: "sqlite",
          inputLanguage: "en",
          outputLanguage: "en",
          question: "Show all products."
        }
      })
    );
    expect(gen.statusCode).toBe(200);
    expect(gen.json().data.status).toBe("success");
    expect(gen.json().data.query).toContain("products");
  });

  it("6. selects a different dialect and generates without any database connection", async () => {
    const res = await app.inject(
      authed({
        method: "POST",
        url: "/api/query/generate",
        payload: {
          sessionId,
          schemaId: manualSchemaId,
          dialect: "mysql",
          inputLanguage: "en",
          outputLanguage: "en",
          question: "Show all products."
        }
      })
    );
    expect(res.statusCode).toBe(200);
    expect(res.json().data.dialect).toBe("mysql");
    expect(res.json().data.status).toBe("success");

    const session = await app.inject(authed({ method: "GET", url: `/api/sessions/${sessionId}` }));
    expect(session.json().data.databaseConnected).toBe(false);
    expect(session.json().data.executionAllowed).toBe(false);
  });

  it("7-8. connects a supported database (SQLite upload) and introspects its schema", async () => {
    const form = buildMultipartUpload(sessionId, demoDbPath, "demo.sqlite");
    const upload = await app.inject(
      authed({
        method: "POST",
        url: "/api/schema/upload",
        headers: { "content-type": `multipart/form-data; boundary=${form.boundary}` },
        payload: form.body
      })
    );
    expect(upload.statusCode).toBe(200);
    uploadSchemaId = upload.json().data.schemaId as string;
    expect(
      upload
        .json()
        .data.tables.map((t: { name: string }) => t.name)
        .sort()
    ).toEqual(["departments", "employees", "orders"]);

    const session = await app.inject(authed({ method: "GET", url: `/api/sessions/${sessionId}` }));
    expect(session.json().data.mode).toBe("private_execution");
    expect(session.json().data.executionAllowed).toBe(true);
  });

  it("9-11. generates a sensitive-column query, passes validation, and executes only after approval", async () => {
    const question = "Show the top 10 employees by salary.";
    const base = {
      sessionId,
      schemaId: uploadSchemaId,
      dialect: "sqlite",
      inputLanguage: "en",
      outputLanguage: "en",
      question
    };

    // 9. generation requests sensitive-column approval instead of fabricating
    const first = await app.inject(
      authed({ method: "POST", url: "/api/query/generate", payload: base })
    );
    expect(first.statusCode).toBe(200);
    const approvalId = first.json().data.approvalRequest?.approvalId as string;
    expect(approvalId).toBeTruthy();

    // 10. semantic validation of the approved query
    const approved = await app.inject(
      authed({
        method: "POST",
        url: "/api/query/generate",
        payload: {
          ...base,
          approvedSensitiveColumns: ["employees.salary"],
          approvalId
        }
      })
    );
    expect(approved.statusCode).toBe(200);
    const generated = approved.json().data;
    expect(generated.status).toBe("success");
    expect(generated.safety.validated).toBe(true);
    queryId = generated.queryId as string;

    const validate = await app.inject(
      authed({
        method: "POST",
        url: "/api/query/validate",
        payload: { sessionId, schemaId: uploadSchemaId, dialect: "sqlite", query: generated.query }
      })
    );
    expect(validate.statusCode).toBe(200);
    expect(validate.json().data.validated).toBe(true);

    // 11. execution requires explicit confirmation
    const unconfirmed = await app.inject(
      authed({
        method: "POST",
        url: "/api/query/execute",
        payload: { sessionId, queryId, query: generated.query, confirm: false }
      })
    );
    expect(unconfirmed.statusCode).toBe(400);
  });

  it("12-13. executes the approved read-only query and returns ordered results", async () => {
    const gen = await app.store.getGeneratedQuery(queryId);
    expect(gen).toBeTruthy();

    const exec = await app.inject(
      authed({
        method: "POST",
        url: "/api/query/execute",
        payload: { sessionId, queryId, query: gen!.result.query, confirm: true }
      })
    );
    expect(exec.statusCode).toBe(200);
    const body = exec.json().data;
    expect(body.rows.length).toBeGreaterThan(0);
    expect(body.rows[0][0]).toBe("Meera Joshi");
    expect(body.truncated).toBe(false);
  });

  it("14-15. saves the query to opt-in history and reviews it", async () => {
    const patch = await app.inject(
      authed({
        method: "PATCH",
        url: "/api/settings",
        payload: { sessionId, privacy: { saveQueryHistory: true } }
      })
    );
    expect(patch.statusCode).toBe(200);

    const save = await app.inject(
      authed({ method: "POST", url: "/api/history", payload: { sessionId, queryId } })
    );
    expect(save.statusCode).toBe(201);
    historyId = save.json().data.historyId as string;

    const list = await app.inject(
      authed({ method: "GET", url: `/api/history?sessionId=${sessionId}` })
    );
    expect(list.statusCode).toBe(200);
    expect(list.json().data.total).toBe(1);
    expect(list.json().data.entries[0].historyId).toBe(historyId);
    expect(list.json().data.entries[0].question).toContain("top 10 employees");
  });

  it("16. switches dialect mid-session and regenerates against the same schema", async () => {
    const res = await app.inject(
      authed({
        method: "POST",
        url: "/api/query/generate",
        payload: {
          sessionId,
          schemaId: uploadSchemaId,
          dialect: "mysql",
          inputLanguage: "en",
          outputLanguage: "en",
          question: "Show all departments."
        }
      })
    );
    expect(res.statusCode).toBe(200);
    expect(res.json().data.dialect).toBe("mysql");
    expect(res.json().data.status).toBe("success");
  });

  it("17. disconnects (session delete cleans workspace) and reconnects with a fresh session", async () => {
    const del = await app.inject(authed({ method: "DELETE", url: `/api/sessions/${sessionId}` }));
    expect(del.statusCode).toBe(204);

    const gone = await app.inject(authed({ method: "GET", url: `/api/sessions/${sessionId}` }));
    expect(gone.statusCode).toBe(401);

    // Reconnect: new session + re-upload the same database
    const res = await app.inject(
      authed({ method: "POST", url: "/api/sessions", payload: { locale: "en" } })
    );
    const newSessionId = res.json().data.sessionId as string;
    const form = buildMultipartUpload(newSessionId, demoDbPath, "demo.sqlite");
    const upload = await app.inject(
      authed({
        method: "POST",
        url: "/api/schema/upload",
        headers: { "content-type": `multipart/form-data; boundary=${form.boundary}` },
        payload: form.body
      })
    );
    expect(upload.statusCode).toBe(200);

    const gen = await app.inject(
      authed({
        method: "POST",
        url: "/api/query/generate",
        payload: {
          sessionId: newSessionId,
          schemaId: upload.json().data.schemaId,
          dialect: "sqlite",
          inputLanguage: "en",
          outputLanguage: "en",
          question: "Show all departments."
        }
      })
    );
    expect(gen.statusCode).toBe(200);
    expect(gen.json().data.status).toBe("success");
    await app.inject(authed({ method: "DELETE", url: `/api/sessions/${newSessionId}` }));
  });

  it("18. expired sessions are rejected and their metadata purged", async () => {
    const res = await app.inject(
      authed({ method: "POST", url: "/api/sessions", payload: { locale: "en" } })
    );
    const expiringId = res.json().data.sessionId as string;

    await app.store.updateSession(expiringId, {
      expiresAt: new Date(Date.now() - 1000).toISOString()
    });

    const get = await app.inject(authed({ method: "GET", url: `/api/sessions/${expiringId}` }));
    expect(get.statusCode).toBe(401);
    expect(get.json().error.code).toBe("SESSION_EXPIRED");
    expect(await app.store.getSession(expiringId)).toBeNull();
  });

  it("19. user isolation — a second account gets its own identity and sessions", async () => {
    const reg = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: "user-b@example.com", password: "another-password-9" }
    });
    expect(reg.statusCode).toBe(201);
    const userB = reg.json().data.userId as string;
    const cookieB = String(reg.headers["set-cookie"]).split(";")[0]!.split("=")[1]!;

    const meB = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      cookies: { qp_auth: cookieB }
    });
    expect(meB.json().data.userId).toBe(userB);
    expect(meB.json().data.userId).not.toBe(userId);

    const sessB = await app.inject({
      method: "POST",
      url: "/api/sessions",
      cookies: { qp_auth: cookieB },
      payload: { locale: "en" }
    });
    expect(sessB.json().data.userId).toBe(userB);

    // Authenticated sessions are owner-scoped (Phase 21): history requires
    // the owning account's cookie — the bare session UUID no longer suffices.
    const histB = await app.inject({
      method: "GET",
      url: `/api/history?sessionId=${sessB.json().data.sessionId}`,
      cookies: { qp_auth: cookieB }
    });
    expect(histB.statusCode).toBe(200);
    expect(histB.json().data.total).toBe(0);

    await app.inject({
      method: "DELETE",
      url: `/api/sessions/${sessB.json().data.sessionId}`
    });
  });

  it("20a. database failure — unreachable remote DB returns a clean error, not a crash", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/connections/test",
      payload: {
        config: {
          dialect: "postgresql",
          host: "127.0.0.1",
          port: 1,
          database: "nope",
          user: "nope",
          password: "nope",
          ssl: "disable"
        }
      }
    });
    expect(res.statusCode).toBe(502);
    expect(res.json().error.code).toBe("DB_CONNECTION_FAILED");
  });
});

describe("Production acceptance — provider failure", () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    process.env.LLM_PROVIDER = "openai_compatible";
    process.env.OPENAI_COMPATIBLE_BASE_URL = "http://127.0.0.1:9";
    process.env.OPENAI_COMPATIBLE_API_KEY = "test-key";
    process.env.OPENAI_COMPATIBLE_MODEL = "test-model";
    __resetEnvCacheForTests();
    app = await buildServer();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    delete process.env.LLM_PROVIDER;
    delete process.env.OPENAI_COMPATIBLE_BASE_URL;
    delete process.env.OPENAI_COMPATIBLE_API_KEY;
    delete process.env.OPENAI_COMPATIBLE_MODEL;
    __resetEnvCacheForTests();
  });

  it("20b. LLM provider outage surfaces PROVIDER_UNAVAILABLE and the API stays up", async () => {
    const session = await app.inject({
      method: "POST",
      url: "/api/sessions",
      payload: { locale: "en" }
    });
    const sessionId = session.json().data.sessionId as string;

    const gen = await app.inject({
      method: "POST",
      url: "/api/query/generate",
      payload: {
        sessionId,
        dialect: "sqlite",
        inputLanguage: "en",
        outputLanguage: "en",
        question: "Show all employees."
      }
    });
    expect(gen.statusCode).toBe(502);
    expect(gen.json().error.code).toBe("PROVIDER_UNAVAILABLE");

    // API remains healthy after the failure
    const health = await app.inject({ method: "GET", url: "/health" });
    expect(health.statusCode).toBe(200);
  });
});

function buildMultipartUpload(sessionId: string, filePath: string, filename: string) {
  const fileBuffer = readFileSync(filePath);
  const boundary = "----querypilotacceptanceboundary";
  const parts: Buffer[] = [
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="sessionId"\r\n\r\n${sessionId}\r\n`
    ),
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: application/octet-stream\r\n\r\n`
    ),
    fileBuffer,
    Buffer.from(`\r\n--${boundary}--\r\n`)
  ];
  return { boundary, body: Buffer.concat(parts) };
}
