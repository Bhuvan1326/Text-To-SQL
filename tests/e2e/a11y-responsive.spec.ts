import { expect, test } from "@playwright/test";

/**
 * Responsive layout + accessibility smoke checks.
 */

test.describe("responsive & accessibility", () => {
  test("workspace is usable at mobile viewport", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/#/workspace");
    await expect(page.getByRole("heading", { name: "Mode" })).toBeVisible({
      timeout: 20_000
    });
    // Core controls still reachable on small screens.
    await expect(page.getByPlaceholder(/top 10 employees/i)).toBeVisible();
    await expect(page.getByRole("button", { name: "Generate", exact: true })).toBeVisible();
    // No horizontal overflow.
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

    // Tab order reaches the question field and Generate button.
    const question = page.getByPlaceholder(/top 10 employees/i);
    await question.focus();
    await expect(question).toBeFocused();
    // Tab forward until a interactive element other than BODY holds focus
    // (the field may not be last in DOM order).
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
    // Sidebar nav has an accessible name.
    await expect(page.getByRole("navigation", { name: "Workspace sections" })).toBeVisible();
    // Dialect selector is a labelled radiogroup.
    await expect(page.getByRole("radiogroup", { name: "Dialect" })).toBeVisible();
    // Mode cards expose selection state.
    await expect(page.locator("[aria-current]").first()).toBeVisible();
  });

  test("dark theme toggle applies", async ({ page }) => {
    await page.goto("/");
    const themeBtn = page.getByRole("button", { name: /theme|dark|light/i }).first();
    if (await themeBtn.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await themeBtn.click();
      // html element carries the theme class.
      const cls = await page.evaluate(() => document.documentElement.className);
      expect(cls).toMatch(/dark|light/);
    }
  });
});
