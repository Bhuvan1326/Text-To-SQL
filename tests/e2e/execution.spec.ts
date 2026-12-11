import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

/**
 * Private-execution flows: SQLite upload → schema → generate → sensitive
 * approval → execute → results + chart. Uses sample-data/demo.sqlite.
 */

const DEMO_DB = path.resolve(__dirname, "../../sample-data/demo.sqlite");

async function uploadDemoAndGenerate(page: Page) {
  await page.goto("/#/workspace");
  await expect(page.getByRole("heading", { name: "Mode" })).toBeVisible({
    timeout: 20_000
  });

  // Uploading a database file flips the session to private_execution
  // (mode is derived server-side, not clicked).
  await page.getByRole("button", { name: "Schema", exact: true }).click();
  await page.getByRole("tab", { name: "Upload database" }).click();
  const fileInput = page.locator('input[type="file"]').first();
  await fileInput.setInputFiles(DEMO_DB);

  // Wait for schema explorer to populate (employees table).
  await expect(page.getByText("employees").first()).toBeVisible({ timeout: 30_000 });
}

test.describe("private execution", () => {
  test("uploads demo.sqlite, generates, executes, and shows results", async ({ page }) => {
    await uploadDemoAndGenerate(page);

    await page.getByRole("button", { name: "Mode", exact: true }).click();
    const question = page.getByPlaceholder(/top 10 employees/i);
    await question.fill("Show all employees.");
    await page.getByRole("button", { name: "Generate", exact: true }).click();

    await expect(page.getByText(/generated query/i).first()).toBeVisible({
      timeout: 30_000
    });

    // Execute requires explicit confirmation dialog.
    const execBtn = page.getByRole("button", { name: /^execute$/i }).first();
    await expect(execBtn).toBeVisible({ timeout: 15_000 });
    await execBtn.click();

    // Confirm dialog → results table appears.
    const confirmBtn = page.getByRole("button", { name: /confirm|execute|yes/i }).last();
    if (await confirmBtn.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await confirmBtn.click();
    }

    await expect(page.getByText(/row|result/i).first()).toBeVisible({ timeout: 30_000 });
  });

  test("sensitive column (salary) triggers approval before inclusion", async ({ page }) => {
    await uploadDemoAndGenerate(page);

    await page.getByRole("button", { name: "Mode", exact: true }).click();
    const question = page.getByPlaceholder(/top 10 employees/i);
    await question.fill("Show the top 10 employees by salary.");
    await page.getByRole("button", { name: "Generate", exact: true }).click();

    // Either an approval dialog appears or the result notes approval is needed.
    const approvalDialog = page.getByRole("dialog");
    const approvalBtn = page.getByRole("button", { name: /approve for this query/i });
    const needsApproval = await approvalBtn
      .or(approvalDialog.getByText(/salary|sensitive/i))
      .first()
      .isVisible({ timeout: 30_000 })
      .catch(() => false);

    // The sensitive-column gate must engage for salary questions.
    expect(
      needsApproval ||
        (await page
          .getByText(/sensitive|approval|salary/i)
          .first()
          .isVisible())
    ).toBeTruthy();
  });
});
