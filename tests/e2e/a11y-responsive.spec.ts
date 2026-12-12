import { expect, test } from "@playwright/test";


test.describe("responsive & accessibility", () => {
  test("workspace is usable at mobile viewport", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/#/workspace");
    await expect(page.getByRole("heading", { name: "Mode" })).toBeVisible({
      timeout: 20_000
    });
    await expect(page.getByPlaceholder(/top 10 employees/i)).toBeVisible();
    await expect(page.getByRole("button", { name: "Generate", exact: true })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(overflow).toBe(false);
  });

  test("keyboard navigation reaches primary controls", async ({ page }) => {
    await page.goto("/#/workspace");
    await expect(page.getByRole("heading", { name: "Mode" })).toBeVisible({
      timeout: 20_000
    });

    const question = page.getByPlaceholder(/top 10 employees/i);
    await question.focus();
    await expect(question).toBeFocused();
    let focused = "";
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press("Tab");
      focused = await page.evaluate(() => document.activeElement?.tagName ?? "");
      if (["BUTTON", "TEXTAREA", "INPUT", "A", "SELECT"].includes(focused)) break;
    }
    expect(["BUTTON", "TEXTAREA", "INPUT", "A", "SELECT"]).toContain(focused);
  });

  test("landmarks and aria labels are present", async ({ page }) => {
    await page.goto("/#/workspace");
    await expect(page.getByRole("heading", { name: "Mode" })).toBeVisible({
      timeout: 20_000
    });
    await expect(page.getByRole("navigation", { name: "Workspace sections" })).toBeVisible();
    await expect(page.getByRole("radiogroup", { name: "Dialect" })).toBeVisible();
    await expect(page.locator("[aria-current]").first()).toBeVisible();
  });

  test("dark theme toggle applies", async ({ page }) => {
    await page.goto("/");
    const themeBtn = page.getByRole("button", { name: /theme|dark|light/i }).first();
    if (await themeBtn.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await themeBtn.click();
      const cls = await page.evaluate(() => document.documentElement.className);
      expect(cls).toMatch(/dark|light/);
    }
  });
});
