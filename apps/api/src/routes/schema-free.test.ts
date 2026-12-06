import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildServer } from "../server.js";

const EMPLOYEES_DDL = `
CREATE TABLE employees (
  id INTEGER PRIMARY KEY,
  name TEXT,
  city TEXT,
  salary REAL
);
`;

describe("Schema-free query generation API", () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    process.env.LLM_PROVIDER = "mock";
    app = await buildServer();
    app.sqlEngine = {
      parseDdl: async () => ({
        tables: [
          {
            name: "employees",
            columns: [
              { name: "id", type: "INTEGER", nullable: false, primary_key: true },
              { name: "name", type: "TEXT", nullable: true, primary_key: false },
              { name: "city", type: "TEXT", nullable: true, primary_key: false },
              { name: "salary", type: "REAL", nullable: true, primary_key: false }
            ],
            foreign_keys: []
          }
        ],
        warnings: []
      }),
      validate: async (req: { sql: string }) => ({
        validated: true,
        read_only: true,
        issues: [],
        unauthorized_identifiers: [],
        tables_used: ["employees"],
        columns_used: [],
        normalized_query: req.sql
      }),
      format: async (sql: string) => ({ formatted: sql })
    } as never;
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    delete process.env.LLM_PROVIDER;
  });

  async function createSession(): Promise<string> {
    const res = await app.inject({
      method: "POST",
      url: "/api/sessions",
      payload: { locale: "en" }
    });
    expect(res.statusCode).toBe(201);
    return res.json().data.sessionId as string;
  }

  it("generates a query without a schemaId for a SQL dialect", async () => {
    const sessionId = await createSession();
    const res = await app.inject({
      method: "POST",
      url: "/api/query/generate",
      payload: {
        sessionId,
        dialect: "postgresql",
        question: "Show employees whose salary is less than 100000."
      }
    });
    expect(res.statusCode).toBe(200);
    const data = res.json().data;
    expect(data.schemaContext).toBe("none");
    expect(data.query).toContain("employees");
    expect(data.query).toContain("salary");
    expect(data.inferredIdentifiers).toEqual(expect.arrayContaining(["employees", "salary"]));
    expect(data.safety.identifierScope).toBe("syntax_only");
    expect(data.safety.validated).toBe(true);
    expect(data.warnings.join(" ")).toMatch(/No schema provided/i);
  });

  it("generates a MongoDB find spec without a schema", async () => {
    const sessionId = await createSession();
    const res = await app.inject({
      method: "POST",
      url: "/api/query/generate",
      payload: {
        sessionId,
        dialect: "mongodb",
        question: "Find employees working in Pune."
      }
    });
    expect(res.statusCode).toBe(200);
    const data = res.json().data;
    expect(data.queryLanguage).toBe("mongodb_pipeline");
    const spec = JSON.parse(data.query);
    expect(spec.operation).toBe("find");
    expect(spec.collection).toBe("employees");
  });

  it("still generates schema-grounded queries when a schemaId is supplied", async () => {
    const sessionId = await createSession();
    const parseRes = await app.inject({
      method: "POST",
      url: "/api/schema/parse",
      payload: {
        sessionId,
        dialect: "sqlite",
        input: { type: "ddl_text", content: EMPLOYEES_DDL }
      }
    });
    expect(parseRes.statusCode).toBe(200);
    const schemaId = parseRes.json().data.schemaId as string;

    const res = await app.inject({
      method: "POST",
      url: "/api/query/generate",
      payload: {
        sessionId,
        schemaId,
        dialect: "sqlite",
        question: "Show all employees in the Pune city."
      }
    });
    expect(res.statusCode).toBe(200);
    const data = res.json().data;
    expect(data.schemaContext).toBe("provided");
    expect(data.safety.identifierScope).toBe("schema");
  });

  it("preserves the schema across dialect switches", async () => {
    const sessionId = await createSession();
    const parseRes = await app.inject({
      method: "POST",
      url: "/api/schema/parse",
      payload: {
        sessionId,
        dialect: "sqlite",
        input: { type: "ddl_text", content: EMPLOYEES_DDL }
      }
    });
    const schemaId = parseRes.json().data.schemaId as string;

    for (const dialect of ["postgresql", "mysql", "oracle"] as const) {
      const res = await app.inject({
        method: "POST",
        url: "/api/query/generate",
        payload: {
          sessionId,
          schemaId,
          dialect,
          question: "Show all employees in the Pune city."
        }
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().data.schemaContext).toBe("provided");
      expect(res.json().data.dialect).toBe(dialect);
    }
  });

  it("validates a query without a schemaId (syntax-only)", async () => {
    const sessionId = await createSession();
    const res = await app.inject({
      method: "POST",
      url: "/api/query/validate",
      payload: {
        sessionId,
        dialect: "sqlite",
        query: "SELECT * FROM employees WHERE city = 'Pune' LIMIT 10;"
      }
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.validated).toBe(true);
  });

  it("rejects generation for an empty question even without a schema", async () => {
    const sessionId = await createSession();
    const res = await app.inject({
      method: "POST",
      url: "/api/query/generate",
      payload: { sessionId, dialect: "sqlite", question: "   " }
    });
    expect(res.statusCode).toBe(400);
  });
});
