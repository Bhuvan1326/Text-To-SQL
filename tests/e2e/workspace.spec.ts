import { expect, test } from "@playwright/test";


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
    await expect(page.getByRole("heading", { name: "Mode" })).toBeVisible({
      timeout: 20_000
    });
    await expect(page.getByText("Query Generator").first()).toBeVisible();
    await expect(page.getByText("Schema-Only").first()).toBeVisible();
    await expect(page.getByText("Private Execution").first()).toBeVisible();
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

    await expect(page.getByText(/generated query/i).first()).toBeVisible({
      timeout: 30_000
    });
    await expect(page.getByText(/inferred|unverified|no schema/i).first()).toBeVisible();
  });

  test("schema-provided generation uses pasted DDL", async ({ page }) => {
    await page.goto("/#/workspace");
    await expect(page.getByRole("heading", { name: "Mode" })).toBeVisible({
      timeout: 20_000
    });

    await page.getByRole("button", { name: "Schema", exact: true }).click();
    await page.getByRole("textbox", { name: "Paste DDL" }).fill(DDL);
    await page.getByRole("button", { name: "Parse schema" }).click();

    await expect(page.getByText("employees").first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("departments").first()).toBeVisible();

    const approveBtn = page.getByRole("button", { name: /approve inferred schema/i });
    if (await approveBtn.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await approveBtn.click();
      await expect(approveBtn).not.toBeVisible({ timeout: 15_000 });
    }

    await page.getByRole("button", { name: "Mode", exact: true }).click();
    const question = page.getByPlaceholder(/top 10 employees/i);
    await question.fill("How many employees are there?");
    await page.getByRole("button", { name: "Generate", exact: true }).click();

    await expect(page.getByText(/generated query/i).first()).toBeVisible({
      timeout: 30_000
    });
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

    const activeCards = page.locator('[aria-current="true"]');
    await expect(activeCards).toHaveCount(1);
    await expect(activeCards.first()).toContainText("Query Generator");
    await expect(page.getByText("Schema-Only").first()).toBeVisible();
    await expect(page.getByText("Private Execution").first()).toBeVisible();
    await expect(page.getByRole("complementary").getByText("Query Generator")).toBeVisible();
  });
});
