import { expect, test } from "@playwright/test";

/**
 * Query history lifecycle against the real API + Postgres store:
 * opt-in privacy flag → generate → save → list → disabled-gate error.
 */

const API = "http://localhost:4101/api";

test.describe("query history", () => {
  test("history is disabled by default and gated", async ({ request }) => {
    const sess = await request.post(`${API}/sessions`, { data: { locale: "en" } });
    const { sessionId } = (await sess.json()).data;

    // Generate a query first so a queryId exists.
    const gen = await request.post(`${API}/query/generate`, {
      data: { sessionId, question: "Show all departments.", dialect: "sqlite" }
    });
    expect(gen.status()).toBe(200);
    const { queryId } = (await gen.json()).data;

    // Saving history while the flag is off → HISTORY_DISABLED.
    const save = await request.post(`${API}/history`, {
      data: { sessionId, queryId }
    });
    expect(save.status()).toBe(403);
    expect((await save.json()).error.code).toBe("HISTORY_DISABLED");
  });

  test("enabled history records and lists generated queries", async ({ request }) => {
    const sess = await request.post(`${API}/sessions`, { data: { locale: "en" } });
    const { sessionId } = (await sess.json()).data;

    // Opt in via the same settings endpoint the Privacy panel uses.
    const patch = await request.patch(`${API}/settings`, {
      data: { sessionId, privacy: { saveQueryHistory: true } }
    });
    expect(patch.status()).toBe(200);

    const gen = await request.post(`${API}/query/generate`, {
      data: { sessionId, question: "List all departments.", dialect: "sqlite" }
    });
    expect(gen.status()).toBe(200);
    const { queryId } = (await gen.json()).data;

    const save = await request.post(`${API}/history`, {
      data: { sessionId, queryId }
    });
    expect(save.status()).toBe(201);

    const list = await request.get(`${API}/history?sessionId=${sessionId}`);
    expect(list.status()).toBe(200);
    const body = await list.json();
    expect(body.data.total).toBe(1);
    expect(body.data.entries[0].question).toBe("List all departments.");
    expect(body.data.entries[0].dialect).toBe("sqlite");
    expect(body.data.entries[0].query).toBeTruthy();
  });
});
