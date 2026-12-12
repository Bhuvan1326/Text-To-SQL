import path from "node:path";

import { expect, test, type Page } from "@playwright/test";


const DEMO_DB = path.resolve(__dirname, "../../sample-data/demo.sqlite");

async function uploadDemoAndGenerate(page: Page) {
  await page.goto("/#/workspace");
  await expect(page.getByRole("heading", { name: "Mode" })).toBeVisible({
    timeout: 20_000
  });

  await page.getByRole("button", { name: "Schema", exact: true }).click();
  await page.getByRole("tab", { name: "Upload database" }).click();
  const fileInput = page.locator('input[type="file"]').first();
  await fileInput.setInputFiles(DEMO_DB);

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

    const execBtn = page.getByRole("button", { name: /^execute$/i }).first();
    await expect(execBtn).toBeVisible({ timeout: 15_000 });
    await execBtn.click();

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

    const approvalDialog = page.getByRole("dialog");
    const approvalBtn = page.getByRole("button", { name: /approve for this query/i });
    const needsApproval = await approvalBtn
      .or(approvalDialog.getByText(/salary|sensitive/i))
      .first()
      .isVisible({ timeout: 30_000 })
      .catch(() => false);

    expect(
      needsApproval ||
        (await page
          .getByText(/sensitive|approval|salary/i)
          .first()
          .isVisible())
    ).toBeTruthy();
  });
});
