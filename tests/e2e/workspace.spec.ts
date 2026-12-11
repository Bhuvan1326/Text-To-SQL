import { expect, test } from "@playwright/test";

/**
 * Core workspace flows: session creation, mode/dialect selection,
 * schema-free and schema-provided generation, dialect switching.
 * All against the real api-e2e (mock LLM, Postgres store).
 */

const DDL = `CREATE TABLE employees (
  id INTEGER PRIMARY KEY,
  name TEXT,
  salary NUMERIC,
  department_id INTEGER
);
CREATE TABLE departments (
  id INTEGER PRIMARY KEY,
  name TEXT
);`;

test.describe("workspace core flows", () => {
  test("landing page renders and links to workspace", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.getByRole("link", { name: /start/i }).first().click();
    await expect(page).toHaveURL(/\/workspace/);
  });

  test("workspace auto-creates a session and shows mode + dialect selectors", async ({ page }) => {
    await page.goto("/#/workspace");
    // Session auto-creation surfaces the workspace UI (no manual button).
    await expect(page.getByRole("heading", { name: "Mode" })).toBeVisible({
      timeout: 20_000
    });
    await expect(page.getByText("Query Generator").first()).toBeVisible();
    await expect(page.getByText("Schema-Only").first()).toBeVisible();
    await expect(page.getByText("Private Execution").first()).toBeVisible();
    // Dialect radiogroup
    const dialectGroup = page.getByRole("radiogroup", { name: "Dialect" });
    await expect(dialectGroup).toBeVisible();
    await expect(dialectGroup.getByRole("radio", { name: /SQLite/i })).toBeVisible();
    await expect(dialectGroup.getByRole("radio", { name: /PostgreSQL/i })).toBeVisible();
    await expect(dialectGroup.getByRole("radio", { name: /MongoDB/i })).toBeVisible();
  });

  test("schema-free generation returns a query marked unverified", async ({ page }) => {
    await page.goto("/#/workspace");
    await expect(page.getByRole("heading", { name: "Mode" })).toBeVisible({
      timeout: 20_000
    });

    const question = page.getByPlaceholder(/top 10 employees/i);
    await question.fill("Show all departments.");
    await page.getByRole("button", { name: "Generate", exact: true }).click();

    // Generated query panel appears with safety/validation info.
    await expect(page.getByText(/generated query/i).first()).toBeVisible({
      timeout: 30_000
    });
    // Schema-free warning is surfaced (inferred identifiers).
    await expect(page.getByText(/inferred|unverified|no schema/i).first()).toBeVisible();
  });

  test("schema-provided generation uses pasted DDL", async ({ page }) => {
    await page.goto("/#/workspace");
    await expect(page.getByRole("heading", { name: "Mode" })).toBeVisible({
      timeout: 20_000
    });

    // Switch to Schema section — "Paste DDL" tab is selected by default.
    await page.getByRole("button", { name: "Schema", exact: true }).click();
    await page.getByRole("textbox", { name: "Paste DDL" }).fill(DDL);
    await page.getByRole("button", { name: "Parse schema" }).click();

    // Schema explorer shows tables.
    await expect(page.getByText("employees").first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("departments").first()).toBeVisible();

    // Parse creates a pending schema — approve it before generation.
    const approveBtn = page.getByRole("button", { name: /approve inferred schema/i });
    if (await approveBtn.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await approveBtn.click();
      await expect(approveBtn).not.toBeVisible({ timeout: 15_000 });
    }

    // Back to Mode, generate against the schema.
    await page.getByRole("button", { name: "Mode", exact: true }).click();
    const question = page.getByPlaceholder(/top 10 employees/i);
    await question.fill("How many employees are there?");
    await page.getByRole("button", { name: "Generate", exact: true }).click();

    await expect(page.getByText(/generated query/i).first()).toBeVisible({
      timeout: 30_000
    });
    // Schema-provided runs should NOT show the schema-free warning
    // (the <p> warning element specifically — an <li> legend may also
    // reference the concept in the privacy panel).
    await expect(
      page.locator("p", { hasText: /No schema provided\. The query is generated using inferred/i })
    ).toHaveCount(0);
  });

  test("dialect switching updates the selector state", async ({ page }) => {
    await page.goto("/#/workspace");
    await expect(page.getByRole("heading", { name: "Mode" })).toBeVisible({
      timeout: 20_000
    });

    const group = page.getByRole("radiogroup", { name: "Dialect" });
    const pg = group.getByRole("radio", { name: /PostgreSQL/i });
    const mysql = group.getByRole("radio", { name: /MySQL/i });

    await pg.click();
    await expect(pg).toHaveAttribute("aria-checked", "true");
    await mysql.click();
    await expect(mysql).toHaveAttribute("aria-checked", "true");
    await expect(pg).toHaveAttribute("aria-checked", "false");
  });

  test("mode cards render with the derived active mode marked", async ({ page }) => {
    await page.goto("/#/workspace");
    await expect(page.getByRole("heading", { name: "Mode" })).toBeVisible({
      timeout: 20_000
    });

    // Mode is derived server-side (fresh session → query_generator).
    // Exactly one card carries aria-current="true".
    const activeCards = page.locator('[aria-current="true"]');
    await expect(activeCards).toHaveCount(1);
    await expect(activeCards.first()).toContainText("Query Generator");
    // The other two modes are displayed but inactive.
    await expect(page.getByText("Schema-Only").first()).toBeVisible();
    await expect(page.getByText("Private Execution").first()).toBeVisible();
    // Sidebar reflects the derived mode label.
    await expect(page.getByRole("complementary").getByText("Query Generator")).toBeVisible();
  });
});
