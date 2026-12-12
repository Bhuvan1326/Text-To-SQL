import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { __resetEnvCacheForTests } from "../env.js";
import { buildServer } from "../server.js";

const PASSWORD = "correct-horse-battery";

function authCookieFrom(res: { cookies: Array<{ name: string; value: string }> }): string {
  const cookie = res.cookies.find((c) => c.name === "qp_auth");
  expect(cookie, "expected qp_auth cookie to be set").toBeDefined();
  return `${cookie!.name}=${cookie!.value}`;
}

describe("Auth accounts (enabled)", () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    process.env.LLM_PROVIDER = "mock";
    process.env.AUTH_ACCOUNTS_ENABLED = "true";
    __resetEnvCacheForTests();
    app = await buildServer();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    delete process.env.AUTH_ACCOUNTS_ENABLED;
    __resetEnvCacheForTests();
  });

  it("rejects /me without a cookie", async () => {
    const res = await app.inject({ method: "GET", url: "/api/auth/me" });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe("UNAUTHORIZED");
  });

  it("registers a user, sets a signed httpOnly cookie, and never exposes the hash", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: "Alice@Example.com", password: PASSWORD }
    });
    expect(res.statusCode).toBe(201);
    const user = res.json().data;
    expect(user.email).toBe("alice@example.com"); // normalized
    expect(user.userId).toBeTruthy();
    expect(user.passwordHash).toBeUndefined();

    const setCookie = res.headers["set-cookie"];
    expect(String(setCookie)).toContain("qp_auth=");
    expect(String(setCookie)).toContain("HttpOnly");
    expect(String(setCookie)).toContain("SameSite=Lax");
  });

  it("rejects duplicate registration", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: "alice@example.com", password: PASSWORD }
    });
    expect(res.statusCode).toBe(400);
  });

  it("rejects weak passwords and malformed emails", async () => {
    const short = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: "bob@example.com", password: "short" }
    });
    expect(short.statusCode).toBe(400);

    const badEmail = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: "not-an-email", password: PASSWORD }
    });
    expect(badEmail.statusCode).toBe(400);
  });

  it("logs in with correct credentials and rejects wrong ones generically", async () => {
    const okRes = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "alice@example.com", password: PASSWORD }
    });
    expect(okRes.statusCode).toBe(200);
    expect(okRes.json().data.email).toBe("alice@example.com");

    const wrongPw = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "alice@example.com", password: "wrong-password" }
    });
    expect(wrongPw.statusCode).toBe(401);
    expect(wrongPw.json().error.code).toBe("UNAUTHORIZED");

    const unknown = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "ghost@example.com", password: PASSWORD }
    });
    expect(unknown.statusCode).toBe(401);
    // Same status/message for unknown email vs wrong password (no enumeration).
    expect(unknown.json().error.message).toBe(wrongPw.json().error.message);
  });

  it("serves /me for a valid cookie and rejects tampered cookies", async () => {
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "alice@example.com", password: PASSWORD }
    });
    const cookie = authCookieFrom(login);

    const me = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      cookies: { qp_auth: cookie.split("=")[1]! }
    });
    expect(me.statusCode).toBe(200);
    expect(me.json().data.email).toBe("alice@example.com");

    const tampered = `${cookie.split("=")[0]}=${cookie.split("=")[1]!.slice(0, -2)}xx`;
    const bad = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      cookies: { qp_auth: tampered.split("=")[1]! }
    });
    expect(bad.statusCode).toBe(401);
  });

  it("stamps userId on sessions created while authenticated", async () => {
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "alice@example.com", password: PASSWORD }
    });
    const cookieValue = authCookieFrom(login).split("=")[1]!;

    const authed = await app.inject({
      method: "POST",
      url: "/api/sessions",
      cookies: { qp_auth: cookieValue },
      payload: { locale: "en" }
    });
    expect(authed.statusCode).toBe(201);
    const userId = authed.json().data.userId as string;
    expect(userId).toBeTruthy();

    const anon = await app.inject({
      method: "POST",
      url: "/api/sessions",
      payload: { locale: "en" }
    });
    expect(anon.statusCode).toBe(201);
    expect(anon.json().data.userId).toBeNull();
  });

  it("enforces session ownership: foreign users and anonymous callers get 401", async () => {
    const aliceLogin = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "alice@example.com", password: PASSWORD }
    });
    const aliceCookie = authCookieFrom(aliceLogin).split("=")[1]!;

    const aliceSession = await app.inject({
      method: "POST",
      url: "/api/sessions",
      cookies: { qp_auth: aliceCookie },
      payload: { locale: "en" }
    });
    expect(aliceSession.statusCode).toBe(201);
    const sessionId = aliceSession.json().data.sessionId as string;

    // Owner can still use it.
    const own = await app.inject({
      method: "GET",
      url: `/api/sessions/${sessionId}`,
      cookies: { qp_auth: aliceCookie }
    });
    expect(own.statusCode).toBe(200);

    // A different authenticated user cannot.
    await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: "carol@example.com", password: PASSWORD }
    });
    const carolLogin = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "carol@example.com", password: PASSWORD }
    });
    const carolCookie = authCookieFrom(carolLogin).split("=")[1]!;
    const foreign = await app.inject({
      method: "GET",
      url: `/api/sessions/${sessionId}`,
      cookies: { qp_auth: carolCookie }
    });
    expect(foreign.statusCode).toBe(401);

    // Neither can an anonymous caller holding only the UUID.
    const anon = await app.inject({ method: "GET", url: `/api/sessions/${sessionId}` });
    expect(anon.statusCode).toBe(401);

    // History is equally protected.
    const foreignHistory = await app.inject({
      method: "GET",
      url: `/api/history?sessionId=${sessionId}`,
      cookies: { qp_auth: carolCookie }
    });
    expect(foreignHistory.statusCode).toBe(401);
  });

  it("keeps anonymous sessions on the capability-UUID model", async () => {
    const anonSession = await app.inject({
      method: "POST",
      url: "/api/sessions",
      payload: { locale: "en" }
    });
    expect(anonSession.statusCode).toBe(201);
    const sessionId = anonSession.json().data.sessionId as string;
    expect(anonSession.json().data.userId).toBeNull();

    const read = await app.inject({ method: "GET", url: `/api/sessions/${sessionId}` });
    expect(read.statusCode).toBe(200);
  });

  it("logout clears the cookie", async () => {
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "alice@example.com", password: PASSWORD }
    });
    const cookieValue = authCookieFrom(login).split("=")[1]!;

    const out = await app.inject({
      method: "POST",
      url: "/api/auth/logout",
      cookies: { qp_auth: cookieValue }
    });
    expect(out.statusCode).toBe(200);
    expect(String(out.headers["set-cookie"])).toContain("qp_auth=;");
  });
});

describe("Auth accounts (disabled)", () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    process.env.LLM_PROVIDER = "mock";
    delete process.env.AUTH_ACCOUNTS_ENABLED;
    __resetEnvCacheForTests();
    app = await buildServer();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    __resetEnvCacheForTests();
  });

  it("does not expose auth endpoints when the feature flag is off", async () => {
    for (const [method, url] of [
      ["POST", "/api/auth/register"],
      ["POST", "/api/auth/login"],
      ["POST", "/api/auth/logout"],
      ["GET", "/api/auth/me"]
    ] as const) {
      const res = await app.inject({ method, url, payload: method === "POST" ? {} : undefined });
      expect(res.statusCode, `${method} ${url}`).toBe(404);
    }
  });
});
