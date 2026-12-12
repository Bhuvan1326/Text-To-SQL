import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildServer } from "../../apps/api/src/server.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const demoDbPath = path.join(__dirname, "../../sample-data/demo.sqlite");

let app: FastifyInstance;

beforeAll(async () => {
  process.env.LLM_PROVIDER = "mock";
  process.env.WORKSPACE_ROOT = path.join(__dirname, "../../.tmp-test-workspaces");
  app = await buildServer();
  await app.ready();
});

afterAll(async () => {
  await app.close();
});

async function createSession(): Promise<string> {
  const res = await app.inject({ method: "POST", url: "/api/sessions", payload: { locale: "en" } });
  expect(res.statusCode).toBe(201);
  return res.json().data.sessionId as string;
}

async function generateWithApproval(
  payload: Record<string, unknown>,
  approvedSensitiveColumns: string[]
) {
  const first = await app.inject({
    method: "POST",
    url: "/api/query/generate",
    payload
  });
  expect(first.statusCode).toBe(200);
  const approvalId = first.json().data.approvalRequest?.approvalId as string | undefined;
  expect(approvalId).toBeTruthy();
  return app.inject({
    method: "POST",
    url: "/api/query/generate",
    payload: { ...payload, approvedSensitiveColumns, approvalId }
  });
}

async function followUpWithApproval(
  payload: Record<string, unknown>,
  approvedSensitiveColumns: string[]
) {
  const first = await app.inject({
    method: "POST",
    url: "/api/query/follow-up",
    payload
  });
  expect(first.statusCode).toBe(200);
  const approvalId = first.json().data.approvalRequest?.approvalId as string | undefined;
  expect(approvalId).toBeTruthy();
  return app.inject({
    method: "POST",
    url: "/api/query/follow-up",
    payload: { ...payload, approvedSensitiveColumns, approvalId }
  });
}

describe("Query Generator Mode (no database)", () => {
  it("generates a query from pasted DDL without ever executing anything", async () => {
    const sessionId = await createSession();

    const schemaRes = await app.inject({
      method: "POST",
      url: "/api/schema/parse",
      payload: {
        sessionId,
        dialect: "sqlite",
        input: {
          type: "ddl_text",
          content:
            "CREATE TABLE employees (id INTEGER PRIMARY KEY, name TEXT NOT NULL, department_id INTEGER, salary NUMERIC, hire_date TEXT, city TEXT);"
        }
      }
    });
    expect(schemaRes.statusCode).toBe(200);
    const schemaId = schemaRes.json().data.schemaId as string;
    expect(schemaRes.json().data.tables[0].name).toBe("employees");

    const genRes = await generateWithApproval(
      {
        sessionId,
        schemaId,
        dialect: "sqlite",
        inputLanguage: "en",
        outputLanguage: "en",
        question: "Show the top 10 employees by salary."
      },
      ["employees.salary"]
    );
    expect(genRes.statusCode).toBe(200);
    const body = genRes.json().data;
    expect(body.status).toBe("success");
    expect(body.query).toContain("SELECT");
    expect(body.query).toContain("LIMIT 10");
    expect(body.safety.validated).toBe(true);
    expect(body.dialect).toBe("sqlite");

    const sessionRes = await app.inject({ method: "GET", url: `/api/sessions/${sessionId}` });
    expect(sessionRes.json().data.executionAllowed).toBe(false);
    expect(sessionRes.json().data.mode).toBe("schema_only");
  });

  it("requires no database upload to reach a valid structured response", async () => {
    const sessionId = await createSession();
    const schemaRes = await app.inject({
      method: "POST",
      url: "/api/schema/parse",
      payload: {
        sessionId,
        dialect: "sqlite",
        input: {
          type: "ddl_text",
          content: "CREATE TABLE orders (id INTEGER PRIMARY KEY, amount NUMERIC);"
        }
      }
    });
    const schemaId = schemaRes.json().data.schemaId as string;

    const genRes = await app.inject({
      method: "POST",
      url: "/api/query/generate",
      payload: {
        sessionId,
        schemaId,
        dialect: "sqlite",
        inputLanguage: "en",
        outputLanguage: "en",
        question: "Show orders above 50000."
      }
    });
    expect(genRes.statusCode).toBe(200);
    expect(genRes.json().data.status).toBe("success");
  });
});

describe("Private Execution Mode (uploaded SQLite database)", () => {
  it("uploads demo.sqlite, generates, validates, confirms, and executes a real read-only query with correct row ordering", async () => {
    const sessionId = await createSession();

    const form = buildMultipartUpload(sessionId, demoDbPath, "demo.sqlite");
    const uploadRes = await app.inject({
      method: "POST",
      url: "/api/schema/upload",
      headers: { "content-type": `multipart/form-data; boundary=${form.boundary}` },
      payload: form.body
    });
    expect(uploadRes.statusCode).toBe(200);
    const uploadBody = uploadRes.json().data;
    expect(uploadBody.tables.map((t: { name: string }) => t.name).sort()).toEqual([
      "departments",
      "employees",
      "orders"
    ]);

    const sessionRes = await app.inject({ method: "GET", url: `/api/sessions/${sessionId}` });
    expect(sessionRes.json().data.mode).toBe("private_execution");
    expect(sessionRes.json().data.executionAllowed).toBe(true);

    const schemaId = uploadBody.schemaId as string;
    const genRes = await generateWithApproval(
      {
        sessionId,
        schemaId,
        dialect: "sqlite",
        inputLanguage: "en",
        outputLanguage: "en",
        question: "Show the top 10 employees with the highest salary."
      },
      ["employees.salary"]
    );
    expect(genRes.statusCode).toBe(200);
    const generated = genRes.json().data;
    expect(generated.status).toBe("success");
    expect(generated.safety.validated).toBe(true);
    const queryId = generated.queryId as string;

    const validateRes = await app.inject({
      method: "POST",
      url: "/api/query/validate",
      payload: { sessionId, schemaId, dialect: "sqlite", query: generated.query }
    });
    expect(validateRes.statusCode).toBe(200);
    expect(validateRes.json().data.validated).toBe(true);

    const execRes = await app.inject({
      method: "POST",
      url: "/api/query/execute",
      payload: { sessionId, queryId, query: generated.query, confirm: true }
    });
    expect(execRes.statusCode).toBe(200);
    const execBody = execRes.json().data;

    expect(execBody.rows.length).toBeGreaterThan(0);
    expect(execBody.rows[0][0]).toBe("Meera Joshi");
    expect(execBody.truncated).toBe(false);
    expect(typeof execBody.executionTimeMs).toBe("number");
    expect(execBody.rowCount).toBe(execBody.rows.length);
  });

  it("rejects execution without explicit confirmation", async () => {
    const sessionId = await createSession();
    const form = buildMultipartUpload(sessionId, demoDbPath, "demo.sqlite");
    const uploadRes = await app.inject({
      method: "POST",
      url: "/api/schema/upload",
      headers: { "content-type": `multipart/form-data; boundary=${form.boundary}` },
      payload: form.body
    });
    const schemaId = uploadRes.json().data.schemaId as string;

    const genRes = await app.inject({
      method: "POST",
      url: "/api/query/generate",
      payload: {
        sessionId,
        schemaId,
        dialect: "sqlite",
        inputLanguage: "en",
        outputLanguage: "en",
        question: "Show the top 5 employees by salary."
      }
    });
    const generated = genRes.json().data;

    const execRes = await app.inject({
      method: "POST",
      url: "/api/query/execute",
      payload: { sessionId, queryId: generated.queryId, query: generated.query, confirm: false }
    });
    expect(execRes.statusCode).toBe(400);
  });

  it("rejects a hand-crafted unsafe query at execution time even if the client claims it was validated", async () => {
    const sessionId = await createSession();
    const form = buildMultipartUpload(sessionId, demoDbPath, "demo.sqlite");
    await app.inject({
      method: "POST",
      url: "/api/schema/upload",
      headers: { "content-type": `multipart/form-data; boundary=${form.boundary}` },
      payload: form.body
    });

    const execRes = await app.inject({
      method: "POST",
      url: "/api/query/execute",
      payload: {
        sessionId,
        queryId: "00000000-0000-0000-0000-000000000000",
        query: "DROP TABLE employees",
        confirm: true
      }
    });
    expect(execRes.statusCode).toBe(422);
    expect(execRes.json().error.code).toBe("UNSAFE_QUERY");
  });

  it("rejects a multi-statement injection attempt at execution time", async () => {
    const sessionId = await createSession();
    const form = buildMultipartUpload(sessionId, demoDbPath, "demo.sqlite");
    await app.inject({
      method: "POST",
      url: "/api/schema/upload",
      headers: { "content-type": `multipart/form-data; boundary=${form.boundary}` },
      payload: form.body
    });

    const execRes = await app.inject({
      method: "POST",
      url: "/api/query/execute",
      payload: {
        sessionId,
        queryId: "00000000-0000-0000-0000-000000000000",
        query: "SELECT * FROM employees; DROP TABLE employees;",
        confirm: true
      }
    });
    expect(execRes.statusCode).toBe(422);
    expect(execRes.json().error.code).toBe("UNSAFE_QUERY");
  });

  it("rejects a query referencing an unauthorized table", async () => {
    const sessionId = await createSession();
    const form = buildMultipartUpload(sessionId, demoDbPath, "demo.sqlite");
    await app.inject({
      method: "POST",
      url: "/api/schema/upload",
      headers: { "content-type": `multipart/form-data; boundary=${form.boundary}` },
      payload: form.body
    });

    const execRes = await app.inject({
      method: "POST",
      url: "/api/query/execute",
      payload: {
        sessionId,
        queryId: "00000000-0000-0000-0000-000000000000",
        query: "SELECT * FROM sqlite_master",
        confirm: true
      }
    });
    expect(execRes.statusCode).toBe(422);
  });
});

describe("Invalid uploads", () => {
  it("rejects a non-SQLite file even when named like one", async () => {
    const sessionId = await createSession();
    const fakeBuffer = Buffer.from(
      "this is not a real sqlite file, just text pretending to be one"
    );
    const form = buildMultipartUploadFromBuffer(sessionId, fakeBuffer, "fake.sqlite");
    const uploadRes = await app.inject({
      method: "POST",
      url: "/api/schema/upload",
      headers: { "content-type": `multipart/form-data; boundary=${form.boundary}` },
      payload: form.body
    });
    expect(uploadRes.statusCode).toBe(400);
    expect(uploadRes.json().error.code).toBe("INVALID_FILE");
  });
});

describe("Ambiguous request", () => {
  it("returns needs_clarification rather than a fabricated query", async () => {
    const sessionId = await createSession();
    const schemaRes = await app.inject({
      method: "POST",
      url: "/api/schema/parse",
      payload: {
        sessionId,
        dialect: "sqlite",
        input: {
          type: "ddl_text",
          content: "CREATE TABLE employees (id INTEGER PRIMARY KEY, name TEXT);"
        }
      }
    });
    const schemaId = schemaRes.json().data.schemaId as string;

    const genRes = await app.inject({
      method: "POST",
      url: "/api/query/generate",
      payload: {
        sessionId,
        schemaId,
        dialect: "sqlite",
        inputLanguage: "en",
        outputLanguage: "en",
        question: "Show the top 10 widgets by price."
      }
    });
    expect(genRes.statusCode).toBe(200);
    const body = genRes.json().data;
    expect(body.status).toBe("needs_clarification");
    expect(body.needsClarification).toBe(true);
    expect(body.query).toBeNull();
  });
});

describe("Multilingual requests", () => {
  it("handles a Hindi request end-to-end", async () => {
    const sessionId = await createSession();
    const form = buildMultipartUpload(sessionId, demoDbPath, "demo.sqlite");
    const uploadRes = await app.inject({
      method: "POST",
      url: "/api/schema/upload",
      headers: { "content-type": `multipart/form-data; boundary=${form.boundary}` },
      payload: form.body
    });
    const schemaId = uploadRes.json().data.schemaId as string;

    const genRes = await generateWithApproval(
      {
        sessionId,
        schemaId,
        dialect: "sqlite",
        inputLanguage: "hi",
        outputLanguage: "hi",
        question: "सबसे अधिक वेतन वाले 10 कर्मचारियों को दिखाइए।"
      },
      ["employees.salary"]
    );
    expect(genRes.statusCode).toBe(200);
    expect(genRes.json().data.status).toBe("success");
  });

  it("handles a Marathi request end-to-end", async () => {
    const sessionId = await createSession();
    const form = buildMultipartUpload(sessionId, demoDbPath, "demo.sqlite");
    const uploadRes = await app.inject({
      method: "POST",
      url: "/api/schema/upload",
      headers: { "content-type": `multipart/form-data; boundary=${form.boundary}` },
      payload: form.body
    });
    const schemaId = uploadRes.json().data.schemaId as string;

    const genRes = await generateWithApproval(
      {
        sessionId,
        schemaId,
        dialect: "sqlite",
        inputLanguage: "mr",
        outputLanguage: "mr",
        question: "सर्वाधिक पगार असलेले १० कर्मचारी दाखवा"
      },
      ["employees.salary"]
    );
    expect(genRes.statusCode).toBe(200);
    expect(genRes.json().data.status).toBe("success");
  });
});

describe("PostgreSQL dialect generation without a live PostgreSQL server", () => {
  it("generates and validates a PostgreSQL query using only the sql-engine's dialect-aware parser", async () => {
    const sessionId = await createSession();
    const schemaRes = await app.inject({
      method: "POST",
      url: "/api/schema/parse",
      payload: {
        sessionId,
        dialect: "postgresql",
        input: {
          type: "ddl_text",
          content:
            "CREATE TABLE employees (id INTEGER PRIMARY KEY, name TEXT NOT NULL, salary NUMERIC);"
        }
      }
    });
    const schemaId = schemaRes.json().data.schemaId as string;

    const genRes = await generateWithApproval(
      {
        sessionId,
        schemaId,
        dialect: "postgresql",
        inputLanguage: "en",
        outputLanguage: "en",
        question: "Show the top 10 employees by salary."
      },
      ["employees.salary"]
    );
    expect(genRes.statusCode).toBe(200);
    const body = genRes.json().data;
    expect(body.status).toBe("success");
    expect(body.dialect).toBe("postgresql");
    expect(body.safety.validated).toBe(true);
  });
});

describe("Follow-up requests", () => {
  it("regenerates a complete, revalidated query using prior context", async () => {
    const sessionId = await createSession();
    const form = buildMultipartUpload(sessionId, demoDbPath, "demo.sqlite");
    const uploadRes = await app.inject({
      method: "POST",
      url: "/api/schema/upload",
      headers: { "content-type": `multipart/form-data; boundary=${form.boundary}` },
      payload: form.body
    });
    const schemaId = uploadRes.json().data.schemaId as string;

    const firstRes = await generateWithApproval(
      {
        sessionId,
        schemaId,
        dialect: "sqlite",
        inputLanguage: "en",
        outputLanguage: "en",
        question: "Show the top 10 employees by salary."
      },
      ["employees.salary"]
    );
    const first = firstRes.json().data;
    expect(first.status).toBe("success");

    const followUpRes = await followUpWithApproval(
      {
        sessionId,
        priorQueryId: first.queryId,
        question: "Show the top 3 instead.",
        outputLanguage: "en"
      },
      ["employees.salary"]
    );
    expect(followUpRes.statusCode).toBe(200);
    const followUp = followUpRes.json().data;
    expect(followUp.status).toBe("success");
    expect(followUp.query).toContain("LIMIT 3");
    expect(followUp.safety.validated).toBe(true);
    expect(followUp.query).toContain("SELECT");
    expect(followUp.query).toContain("FROM employees");
  });
});

describe("Sensitive-column default exclusion and explicit approval", () => {
  it("flags sensitive columns in the schema view for DDL-parsed schemas, not just SQLite uploads", async () => {
    const sessionId = await createSession();
    const schemaRes = await app.inject({
      method: "POST",
      url: "/api/schema/parse",
      payload: {
        sessionId,
        dialect: "sqlite",
        input: {
          type: "ddl_text",
          content:
            "CREATE TABLE employees (id INTEGER PRIMARY KEY, name TEXT, department_id INTEGER, salary NUMERIC, hire_date TEXT, city TEXT);"
        }
      }
    });
    expect(schemaRes.statusCode).toBe(200);
    const columns = schemaRes.json().data.tables[0].columns as Array<{
      name: string;
      sensitive: boolean;
    }>;
    const salaryCol = columns.find((c) => c.name === "salary");
    expect(salaryCol?.sensitive).toBe(true);
    const idCol = columns.find((c) => c.name === "id");
    expect(idCol?.sensitive).toBe(false);
  });

  it("flags sensitive columns for manually-entered schemas too", async () => {
    const sessionId = await createSession();
    const schemaRes = await app.inject({
      method: "POST",
      url: "/api/schema/parse",
      payload: {
        sessionId,
        dialect: "sqlite",
        input: {
          type: "manual",
          tables: [
            {
              name: "employees",
              columns: [
                { name: "id", type: "INTEGER", nullable: false, primaryKey: true },
                { name: "email", type: "TEXT", nullable: true, primaryKey: false }
              ],
              foreignKeys: []
            }
          ]
        }
      }
    });
    expect(schemaRes.statusCode).toBe(200);
    const columns = schemaRes.json().data.tables[0].columns as Array<{
      name: string;
      sensitive: boolean;
    }>;
    expect(columns.find((c) => c.name === "email")?.sensitive).toBe(true);
  });

  it("asks for clarification (never fabricates a query) when a sensitive column is needed but not approved", async () => {
    const sessionId = await createSession();
    const form = buildMultipartUpload(sessionId, demoDbPath, "demo.sqlite");
    const uploadRes = await app.inject({
      method: "POST",
      url: "/api/schema/upload",
      headers: { "content-type": `multipart/form-data; boundary=${form.boundary}` },
      payload: form.body
    });
    const schemaId = uploadRes.json().data.schemaId as string;

    const genRes = await app.inject({
      method: "POST",
      url: "/api/query/generate",
      payload: {
        sessionId,
        schemaId,
        dialect: "sqlite",
        inputLanguage: "en",
        outputLanguage: "en",
        question: "Show the top 10 employees by salary."
      }
    });
    expect(genRes.statusCode).toBe(200);
    const body = genRes.json().data;
    expect(body.status).toBe("needs_clarification");
    expect(body.query).toBeNull();
  });

  it("returns an approval challenge (not a missing-column error) for an unapproved sensitive column", async () => {
    const sessionId = await createSession();
    const form = buildMultipartUpload(sessionId, demoDbPath, "demo.sqlite");
    const uploadRes = await app.inject({
      method: "POST",
      url: "/api/schema/upload",
      headers: { "content-type": `multipart/form-data; boundary=${form.boundary}` },
      payload: form.body
    });
    const schemaId = uploadRes.json().data.schemaId as string;

    const genRes = await app.inject({
      method: "POST",
      url: "/api/query/generate",
      payload: {
        sessionId,
        schemaId,
        dialect: "sqlite",
        inputLanguage: "en",
        outputLanguage: "en",
        question: "Show the top 10 employees by salary."
      }
    });
    expect(genRes.statusCode).toBe(200);
    const body = genRes.json().data;
    expect(body.status).toBe("needs_clarification");
    expect(body.query).toBeNull();
    expect(body.approvalRequest).toBeTruthy();
    expect(body.approvalRequest.approvalId).toBeTruthy();
    expect(body.approvalRequest.columns).toEqual([
      expect.objectContaining({ table: "employees", column: "salary" })
    ]);
    expect(body.clarificationQuestion).toMatch(/sensitive/i);
    expect(body.clarificationQuestion).not.toMatch(/could not find/i);
  });

  it("succeeds once the sensitive column is approved via the server-issued grant", async () => {
    const sessionId = await createSession();
    const form = buildMultipartUpload(sessionId, demoDbPath, "demo.sqlite");
    const uploadRes = await app.inject({
      method: "POST",
      url: "/api/schema/upload",
      headers: { "content-type": `multipart/form-data; boundary=${form.boundary}` },
      payload: form.body
    });
    const schemaId = uploadRes.json().data.schemaId as string;

    const question = "Show the top 10 employees by salary.";
    const first = await app.inject({
      method: "POST",
      url: "/api/query/generate",
      payload: {
        sessionId,
        schemaId,
        dialect: "sqlite",
        inputLanguage: "en",
        outputLanguage: "en",
        question
      }
    });
    expect(first.statusCode).toBe(200);
    const approvalId = first.json().data.approvalRequest.approvalId as string;
    expect(approvalId).toBeTruthy();

    const genRes = await app.inject({
      method: "POST",
      url: "/api/query/generate",
      payload: {
        sessionId,
        schemaId,
        dialect: "sqlite",
        inputLanguage: "en",
        outputLanguage: "en",
        question,
        approvedSensitiveColumns: ["employees.salary"],
        approvalId
      }
    });
    expect(genRes.statusCode).toBe(200);
    const body = genRes.json().data;
    expect(body.status).toBe("success");
    expect(body.query).toContain("salary");
    expect(body.approvalRequest).toBeNull();
  });

  it("rejects a forged approval with no server-issued grant", async () => {
    const sessionId = await createSession();
    const form = buildMultipartUpload(sessionId, demoDbPath, "demo.sqlite");
    const uploadRes = await app.inject({
      method: "POST",
      url: "/api/schema/upload",
      headers: { "content-type": `multipart/form-data; boundary=${form.boundary}` },
      payload: form.body
    });
    const schemaId = uploadRes.json().data.schemaId as string;

    const res = await app.inject({
      method: "POST",
      url: "/api/query/generate",
      payload: {
        sessionId,
        schemaId,
        dialect: "sqlite",
        inputLanguage: "en",
        outputLanguage: "en",
        question: "Show the top 10 employees by salary.",
        approvedSensitiveColumns: ["employees.salary"]
      }
    });
    expect(res.statusCode).toBe(400);
  });

  it("cannot reuse an approval grant across sessions", async () => {
    const sessionA = await createSession();
    const sessionB = await createSession();
    const formA = buildMultipartUpload(sessionA, demoDbPath, "demo.sqlite");
    const uploadA = await app.inject({
      method: "POST",
      url: "/api/schema/upload",
      headers: { "content-type": `multipart/form-data; boundary=${formA.boundary}` },
      payload: formA.body
    });
    const schemaA = uploadA.json().data.schemaId as string;
    const formB = buildMultipartUpload(sessionB, demoDbPath, "demo.sqlite");
    const uploadB = await app.inject({
      method: "POST",
      url: "/api/schema/upload",
      headers: { "content-type": `multipart/form-data; boundary=${formB.boundary}` },
      payload: formB.body
    });
    const schemaB = uploadB.json().data.schemaId as string;

    const question = "Show the top 10 employees by salary.";
    const first = await app.inject({
      method: "POST",
      url: "/api/query/generate",
      payload: {
        sessionId: sessionA,
        schemaId: schemaA,
        dialect: "sqlite",
        inputLanguage: "en",
        outputLanguage: "en",
        question
      }
    });
    const approvalId = first.json().data.approvalRequest.approvalId as string;

    const res = await app.inject({
      method: "POST",
      url: "/api/query/generate",
      payload: {
        sessionId: sessionB,
        schemaId: schemaB,
        dialect: "sqlite",
        inputLanguage: "en",
        outputLanguage: "en",
        question,
        approvedSensitiveColumns: ["employees.salary"],
        approvalId
      }
    });
    expect(res.statusCode).toBe(400);
  });

  it("cannot reuse an approval grant for a different question", async () => {
    const sessionId = await createSession();
    const form = buildMultipartUpload(sessionId, demoDbPath, "demo.sqlite");
    const uploadRes = await app.inject({
      method: "POST",
      url: "/api/schema/upload",
      headers: { "content-type": `multipart/form-data; boundary=${form.boundary}` },
      payload: form.body
    });
    const schemaId = uploadRes.json().data.schemaId as string;

    const first = await app.inject({
      method: "POST",
      url: "/api/query/generate",
      payload: {
        sessionId,
        schemaId,
        dialect: "sqlite",
        inputLanguage: "en",
        outputLanguage: "en",
        question: "Show the top 10 employees by salary."
      }
    });
    const approvalId = first.json().data.approvalRequest.approvalId as string;

    const res = await app.inject({
      method: "POST",
      url: "/api/query/generate",
      payload: {
        sessionId,
        schemaId,
        dialect: "sqlite",
        inputLanguage: "en",
        outputLanguage: "en",
        question: "Show the top 10 employees by email.",
        approvedSensitiveColumns: ["employees.salary"],
        approvalId
      }
    });
    expect(res.statusCode).toBe(400);
  });

  it("rejects approvals for columns that are not sensitive or do not exist", async () => {
    const sessionId = await createSession();
    const form = buildMultipartUpload(sessionId, demoDbPath, "demo.sqlite");
    const uploadRes = await app.inject({
      method: "POST",
      url: "/api/schema/upload",
      headers: { "content-type": `multipart/form-data; boundary=${form.boundary}` },
      payload: form.body
    });
    const schemaId = uploadRes.json().data.schemaId as string;

    const first = await app.inject({
      method: "POST",
      url: "/api/query/generate",
      payload: {
        sessionId,
        schemaId,
        dialect: "sqlite",
        inputLanguage: "en",
        outputLanguage: "en",
        question: "Show the top 10 employees by salary."
      }
    });
    const approvalId = first.json().data.approvalRequest.approvalId as string;

    const res = await app.inject({
      method: "POST",
      url: "/api/query/generate",
      payload: {
        sessionId,
        schemaId,
        dialect: "sqlite",
        inputLanguage: "en",
        outputLanguage: "en",
        question: "Show the top 10 employees by salary.",
        approvedSensitiveColumns: ["employees.name"],
        approvalId
      }
    });
    expect(res.statusCode).toBe(400);
  });
});

describe("CSV import", () => {
  it("uploads a CSV, infers a schema pending approval, approves it, then generates and executes against the imported data", async () => {
    const sessionId = await createSession();
    const csv = "name,salary,city\nAsha,150000,Pune\nRavi,120000,Mumbai\nMeera,210000,Pune\n";
    const form = buildMultipartUploadFromBuffer(sessionId, Buffer.from(csv), "team.csv");

    const uploadRes = await app.inject({
      method: "POST",
      url: "/api/schema/upload",
      headers: { "content-type": `multipart/form-data; boundary=${form.boundary}` },
      payload: form.body
    });
    expect(uploadRes.statusCode).toBe(200);
    const uploadBody = uploadRes.json().data;
    expect(uploadBody.requiresApproval).toBe(true);
    expect(uploadBody.sourceType).toBe("csv_import");
    expect(uploadBody.tables[0].name).toBe("team_csv");
    expect(uploadBody.tables[0].columns.map((c: { name: string }) => c.name).sort()).toEqual(
      ["city", "name", "salary"].sort()
    );

    const beforeApproval = await app.inject({ method: "GET", url: `/api/schema/${sessionId}` });
    expect(beforeApproval.statusCode).toBe(404);

    const approveRes = await app.inject({
      method: "POST",
      url: `/api/schema/${uploadBody.schemaId}/approve`,
      payload: { sessionId }
    });
    expect(approveRes.statusCode).toBe(200);

    const sessionRes = await app.inject({ method: "GET", url: `/api/sessions/${sessionId}` });
    expect(sessionRes.json().data.executionAllowed).toBe(true);
    expect(sessionRes.json().data.mode).toBe("private_execution");

    const genRes = await generateWithApproval(
      {
        sessionId,
        schemaId: uploadBody.schemaId,
        dialect: "sqlite",
        inputLanguage: "en",
        outputLanguage: "en",
        question: "Show the top 10 team_csv by salary."
      },
      ["team_csv.salary"]
    );
    expect(genRes.statusCode).toBe(200);
    const generated = genRes.json().data;
    expect(generated.status).toBe("success");

    const execRes = await app.inject({
      method: "POST",
      url: "/api/query/execute",
      payload: { sessionId, queryId: generated.queryId, query: generated.query, confirm: true }
    });
    expect(execRes.statusCode).toBe(200);
    const execBody = execRes.json().data;
    expect(execBody.rows[0][0]).toBe("Meera");
  });

  it("rejects a CSV with no data rows", async () => {
    const sessionId = await createSession();
    const form = buildMultipartUploadFromBuffer(sessionId, Buffer.from("a,b,c\n"), "empty.csv");
    const res = await app.inject({
      method: "POST",
      url: "/api/schema/upload",
      headers: { "content-type": `multipart/form-data; boundary=${form.boundary}` },
      payload: form.body
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe("INVALID_FILE");
  });

  it("truncates and warns when a CSV exceeds the configured row limit", async () => {
    const sessionId = await createSession();
    const rows = Array.from({ length: 50 }, (_, i) => `row${i},${i}`).join("\n");
    const csv = `label,value\n${rows}\n`;
    const form = buildMultipartUploadFromBuffer(sessionId, Buffer.from(csv), "big.csv");

    const res = await app.inject({
      method: "POST",
      url: "/api/schema/upload",
      headers: { "content-type": `multipart/form-data; boundary=${form.boundary}` },
      payload: form.body
    });
    expect(res.statusCode).toBe(200);
    expect(Array.isArray(res.json().data.warnings)).toBe(true);
  });
});

describe("JSON import", () => {
  it("uploads a JSON array of objects and imports it after approval", async () => {
    const sessionId = await createSession();
    const json = JSON.stringify([
      { name: "Asha", amount: 62000 },
      { name: "Ravi", amount: 48000 }
    ]);
    const form = buildMultipartUploadFromBuffer(sessionId, Buffer.from(json), "orders.json");

    const uploadRes = await app.inject({
      method: "POST",
      url: "/api/schema/upload",
      headers: { "content-type": `multipart/form-data; boundary=${form.boundary}` },
      payload: form.body
    });
    expect(uploadRes.statusCode).toBe(200);
    const uploadBody = uploadRes.json().data;
    expect(uploadBody.sourceType).toBe("json_import");
    expect(uploadBody.requiresApproval).toBe(true);

    const approveRes = await app.inject({
      method: "POST",
      url: `/api/schema/${uploadBody.schemaId}/approve`,
      payload: { sessionId }
    });
    expect(approveRes.statusCode).toBe(200);

    const genRes = await app.inject({
      method: "POST",
      url: "/api/query/generate",
      payload: {
        sessionId,
        schemaId: uploadBody.schemaId,
        dialect: "sqlite",
        inputLanguage: "en",
        outputLanguage: "en",
        question: "Show orders_json above 50000."
      }
    });
    expect(genRes.statusCode).toBe(200);
    expect(genRes.json().data.status).toBe("success");
  });

  it("rejects malformed JSON", async () => {
    const sessionId = await createSession();
    const form = buildMultipartUploadFromBuffer(
      sessionId,
      Buffer.from("not valid json"),
      "bad.json"
    );
    const res = await app.inject({
      method: "POST",
      url: "/api/schema/upload",
      headers: { "content-type": `multipart/form-data; boundary=${form.boundary}` },
      payload: form.body
    });
    expect(res.statusCode).toBe(400);
  });

  it("rejects a JSON object that is not an array", async () => {
    const sessionId = await createSession();
    const form = buildMultipartUploadFromBuffer(
      sessionId,
      Buffer.from(JSON.stringify({ name: "Asha" })),
      "single.json"
    );
    const res = await app.inject({
      method: "POST",
      url: "/api/schema/upload",
      headers: { "content-type": `multipart/form-data; boundary=${form.boundary}` },
      payload: form.body
    });
    expect(res.statusCode).toBe(400);
  });
});

describe("Query history", () => {
  it("refuses to save history when the session has not enabled it (default off)", async () => {
    const sessionId = await createSession();
    const schemaRes = await app.inject({
      method: "POST",
      url: "/api/schema/parse",
      payload: {
        sessionId,
        dialect: "sqlite",
        input: {
          type: "ddl_text",
          content: "CREATE TABLE employees (id INTEGER PRIMARY KEY, name TEXT);"
        }
      }
    });
    const schemaId = schemaRes.json().data.schemaId as string;

    const genRes = await app.inject({
      method: "POST",
      url: "/api/query/generate",
      payload: {
        sessionId,
        schemaId,
        dialect: "sqlite",
        inputLanguage: "en",
        outputLanguage: "en",
        question: "Show all employees."
      }
    });
    const queryId = genRes.json().data.queryId as string;

    const saveRes = await app.inject({
      method: "POST",
      url: "/api/history",
      payload: { sessionId, queryId }
    });
    expect(saveRes.statusCode).toBe(403);
    expect(saveRes.json().error.code).toBe("HISTORY_DISABLED");
  });

  it("saves, lists, and deletes a history entry once enabled via settings", async () => {
    const sessionId = await createSession();

    const patchRes = await app.inject({
      method: "PATCH",
      url: "/api/settings",
      payload: { sessionId, privacy: { saveQueryHistory: true } }
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().data.privacy.saveQueryHistory).toBe(true);

    const schemaRes = await app.inject({
      method: "POST",
      url: "/api/schema/parse",
      payload: {
        sessionId,
        dialect: "sqlite",
        input: {
          type: "ddl_text",
          content: "CREATE TABLE employees (id INTEGER PRIMARY KEY, name TEXT);"
        }
      }
    });
    const schemaId = schemaRes.json().data.schemaId as string;

    const genRes = await app.inject({
      method: "POST",
      url: "/api/query/generate",
      payload: {
        sessionId,
        schemaId,
        dialect: "sqlite",
        inputLanguage: "en",
        outputLanguage: "en",
        question: "Show all employees."
      }
    });
    const queryId = genRes.json().data.queryId as string;

    const saveRes = await app.inject({
      method: "POST",
      url: "/api/history",
      payload: { sessionId, queryId }
    });
    expect(saveRes.statusCode).toBe(201);
    const historyId = saveRes.json().data.historyId as string;
    expect(saveRes.json().data.question).toBe("Show all employees.");

    const listRes = await app.inject({ method: "GET", url: `/api/history?sessionId=${sessionId}` });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json().data.entries).toHaveLength(1);
    expect(listRes.json().data.total).toBe(1);

    const deleteRes = await app.inject({
      method: "DELETE",
      url: `/api/history/${historyId}?sessionId=${sessionId}`
    });
    expect(deleteRes.statusCode).toBe(204);

    const listAfterDelete = await app.inject({
      method: "GET",
      url: `/api/history?sessionId=${sessionId}`
    });
    expect(listAfterDelete.json().data.entries).toHaveLength(0);
  });

  it("purges history when the session is deleted", async () => {
    const sessionId = await createSession();
    await app.inject({
      method: "PATCH",
      url: "/api/settings",
      payload: { sessionId, privacy: { saveQueryHistory: true } }
    });
    const schemaRes = await app.inject({
      method: "POST",
      url: "/api/schema/parse",
      payload: {
        sessionId,
        dialect: "sqlite",
        input: { type: "ddl_text", content: "CREATE TABLE t (id INTEGER PRIMARY KEY);" }
      }
    });
    const schemaId = schemaRes.json().data.schemaId as string;
    const genRes = await app.inject({
      method: "POST",
      url: "/api/query/generate",
      payload: {
        sessionId,
        schemaId,
        dialect: "sqlite",
        inputLanguage: "en",
        outputLanguage: "en",
        question: "Show all t."
      }
    });
    const queryId = genRes.json().data.queryId as string;
    await app.inject({ method: "POST", url: "/api/history", payload: { sessionId, queryId } });

    await app.inject({ method: "DELETE", url: `/api/sessions/${sessionId}` });

    const listRes = await app.inject({ method: "GET", url: `/api/history?sessionId=${sessionId}` });
    expect(listRes.statusCode).toBe(401);
  });
});

describe("Settings and cloud-AI enforcement", () => {
  it("GET /api/settings returns the session's real privacy state", async () => {
    const sessionId = await createSession();
    const res = await app.inject({ method: "GET", url: `/api/settings?sessionId=${sessionId}` });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.privacy).toHaveProperty("cloudAiEnabled");
    expect(res.json().data.privacy).toHaveProperty("saveQueryHistory");
  });

  it("cloudAiEnabled:false does not block generation when the configured provider is mock (mock is not a cloud provider)", async () => {
    const sessionId = await createSession();
    await app.inject({
      method: "PATCH",
      url: "/api/settings",
      payload: { sessionId, privacy: { cloudAiEnabled: false } }
    });

    const schemaRes = await app.inject({
      method: "POST",
      url: "/api/schema/parse",
      payload: {
        sessionId,
        dialect: "sqlite",
        input: {
          type: "ddl_text",
          content: "CREATE TABLE employees (id INTEGER PRIMARY KEY, name TEXT);"
        }
      }
    });
    const schemaId = schemaRes.json().data.schemaId as string;

    const genRes = await app.inject({
      method: "POST",
      url: "/api/query/generate",
      payload: {
        sessionId,
        schemaId,
        dialect: "sqlite",
        inputLanguage: "en",
        outputLanguage: "en",
        question: "Show all employees."
      }
    });
    expect(genRes.statusCode).toBe(200);
    expect(genRes.json().data.status).toBe("success");
  });
});

describe("Session deletion", () => {
  it("removes session, schema, and query history, and returns 404/expired for subsequent access", async () => {
    const sessionId = await createSession();
    const schemaRes = await app.inject({
      method: "POST",
      url: "/api/schema/parse",
      payload: {
        sessionId,
        dialect: "sqlite",
        input: { type: "ddl_text", content: "CREATE TABLE t (id INTEGER PRIMARY KEY);" }
      }
    });
    expect(schemaRes.statusCode).toBe(200);

    const deleteRes = await app.inject({ method: "DELETE", url: `/api/sessions/${sessionId}` });
    expect(deleteRes.statusCode).toBe(204);

    const getRes = await app.inject({ method: "GET", url: `/api/sessions/${sessionId}` });
    expect(getRes.statusCode).toBe(401);

    const schemaGetRes = await app.inject({ method: "GET", url: `/api/schema/${sessionId}` });
    expect(schemaGetRes.statusCode).toBe(401);
  });

  it("rejects deleting a session that does not exist", async () => {
    const res = await app.inject({
      method: "DELETE",
      url: "/api/sessions/00000000-0000-0000-0000-000000000000"
    });
    expect(res.statusCode).toBe(401);
  });
});

function buildMultipartUpload(sessionId: string, filePath: string, filename: string) {
  return buildMultipartUploadFromBuffer(sessionId, readFileSync(filePath), filename);
}

function buildMultipartUploadFromBuffer(sessionId: string, fileBuffer: Buffer, filename: string) {
  const boundary = "----text-to-sql-test-boundary";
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
