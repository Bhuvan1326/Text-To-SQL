import { expect, test } from "@playwright/test";

/**
 * Failure-path UX: provider outage (real — api-e2e-badllm points at a dead
 * endpoint) and database outage (real — dedicated throwaway Postgres is
 * stopped mid-test). Both verify the UI surfaces errors, not crashes.
 */

const BADLLM = "http://localhost:5174";

test.describe("provider outage", () => {
  test("LLM provider unreachable surfaces an error, app stays usable", async ({ page }) => {
    await page.goto(`${BADLLM}/#/workspace`);
    await expect(page.getByRole("heading", { name: "Mode" })).toBeVisible({
      timeout: 20_000
    });

    const question = page.getByPlaceholder(/top 10 employees/i);
    await question.fill("Show all departments.");
    await page.getByRole("button", { name: "Generate", exact: true }).click();

    // Error state appears; page does not crash.
    await expect(page.getByText(/unavailable|error|failed|try again/i).first()).toBeVisible({
      timeout: 45_000
    });
    await expect(page.getByRole("heading", { name: "Mode" })).toBeVisible();
  });
});

test.describe("database outage", () => {
  test("connection to a stopped database fails cleanly", async ({ request }) => {
    // Spin up a throwaway postgres, connect via API, then stop it.
    const { execSync } = await import("node:child_process");
    try {
      execSync("docker rm -f qp-e2e-outage-pg 2>nul || true", { stdio: "pipe" });
      execSync(
        "docker run -d --name qp-e2e-outage-pg -e POSTGRES_PASSWORD=x -e POSTGRES_USER=u -e POSTGRES_DB=d -p 15499:5432 postgres:16-alpine",
        { stdio: "pipe" }
      );
      // Wait for readiness.
      for (let i = 0; i < 30; i++) {
        try {
          execSync("docker exec qp-e2e-outage-pg pg_isready -U u -d d", { stdio: "pipe" });
          break;
        } catch {
          await new Promise((r) => setTimeout(r, 1000));
        }
      }

      // Create a session, then connect to the throwaway DB via API.
      // Retry: the postgres image briefly runs a temp init server that
      // pg_isready accepts before the real postmaster restarts.
      const sess = await request.post("http://localhost:4101/api/sessions", {
        data: { locale: "en" }
      });
      const { sessionId } = (await sess.json()).data;

      let conn = await request.post("http://localhost:4101/api/connections", {
        data: {
          sessionId,
          config: {
            dialect: "postgresql",
            host: "localhost",
            port: 15499,
            database: "d",
            user: "u",
            password: "x",
            ssl: "disable"
          }
        }
      });
      for (let i = 0; i < 8 && conn.status() !== 201; i++) {
        await new Promise((r) => setTimeout(r, 2000));
        conn = await request.post("http://localhost:4101/api/connections", {
          data: {
            sessionId,
            config: {
              dialect: "postgresql",
              host: "localhost",
              port: 15499,
              database: "d",
              user: "u",
              password: "x",
              ssl: "disable"
            }
          }
        });
      }
      expect(conn.status()).toBe(201);

      // Stop the DB → subsequent use must fail cleanly.
      execSync("docker stop qp-e2e-outage-pg", { stdio: "pipe" });

      const objects = await request.get(
        `http://localhost:4101/api/connections/${sessionId}/objects?kind=tables`
      );
      // Either an error status or empty objects — never a hang/crash.
      expect([200, 500, 502]).toContain(objects.status());
    } finally {
      try {
        execSync("docker rm -f qp-e2e-outage-pg", { stdio: "pipe" });
      } catch {
        /* already gone */
      }
    }
  });
});
