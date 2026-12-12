import { expect, test } from "@playwright/test";

const API = "http://localhost:4101/api";

test.describe("auth & session lifecycle", () => {
  test("register → login → me → logout round-trip via API", async ({ request }) => {
    const email = `e2e-${Date.now()}@example.com`;
    const password = "E2ePass123!";

    const reg = await request.post(`${API}/auth/register`, {
      data: { email, password }
    });
    expect(reg.status()).toBe(201);
    const regBody = await reg.json();
    expect(regBody.data.email).toBe(email);
    expect(regBody.data.userId).toBeTruthy();
    const cookies = await request.storageState();
    expect(JSON.stringify(cookies)).toContain("qp_auth");

    const me = await request.get(`${API}/auth/me`);
    expect(me.status()).toBe(200);
    expect((await me.json()).data.email).toBe(email);

    const bad = await request.post(`${API}/auth/login`, {
      data: { email, password: "wrong-password" }
    });
    expect(bad.status()).toBe(401);

    const logout = await request.post(`${API}/auth/logout`);
    expect(logout.status()).toBe(200);
    const meAfter = await request.get(`${API}/auth/me`);
    expect(meAfter.status()).toBe(401);
  });

  test("duplicate registration is rejected", async ({ request }) => {
    const email = `dup-${Date.now()}@example.com`;
    await request.post(`${API}/auth/register`, { data: { email, password: "Pass12345!" } });
    const dup = await request.post(`${API}/auth/register`, {
      data: { email, password: "Pass12345!" }
    });
    expect(dup.status()).toBe(400);
  });

  test("session created with auth cookie carries userId", async ({ request }) => {
    const email = `sess-${Date.now()}@example.com`;
    await request.post(`${API}/auth/register`, {
      data: { email, password: "Pass12345!" }
    });
    const res = await request.post(`${API}/sessions`, { data: { locale: "en" } });
    expect(res.status()).toBe(201);
    const body = await res.json();
    expect(body.data.userId).toBeTruthy();
  });

  test("expired session is rejected by the API", async ({ request }) => {
    const res = await request.post(`${API}/sessions`, { data: { locale: "en" } });
    const { sessionId } = (await res.json()).data;

    const { execFileSync } = await import("node:child_process");
    // eslint-disable-next-line no-restricted-syntax
    const expirySql = `UPDATE sessions SET expires_at = now() - interval '1 hour' WHERE session_id = '${sessionId}'`;
    execFileSync(
      "docker",
      ["exec", "qp-eval-pg", "psql", "-U", "text_to_sql", "-d", "text_to_sql_e2e", "-c", expirySql],
      { stdio: "pipe" }
    );

    const get = await request.get(`${API}/sessions/${sessionId}`);
    expect(get.status()).toBe(401);
    const body = await get.json();
    expect(body.error.code).toBe("SESSION_EXPIRED");
  });
});
