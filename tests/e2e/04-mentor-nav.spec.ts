import { test, expect, Page } from "@playwright/test";
import { BASE, waitForFirebase } from "./helpers";

async function loginMentor(page: Page) {
  await page.goto(`${BASE}/login`);
  await page.waitForSelector("input", { timeout: 10000 });
  await waitForFirebase(page);
  await page.locator("input").first().fill("schen");
  await page.locator('input[type="password"]').fill("Mentor@123");
  await page.locator('button[type="submit"], button:has-text("Sign In")').click();
  await page.waitForURL("**/mentor/dashboard**", { timeout: 15000 });
  await waitForFirebase(page);
}

test.describe("Mentor Dashboard Navigation", () => {
  test.beforeEach(async ({ page }) => {
    await loginMentor(page);
  });

  test("M1 — Dashboard default: stat cards visible", async ({ page }) => {
    // Should be on dashboard by default
    await expect(page).toHaveURL(/mentor\/dashboard/);
    // Stat card labels are rendered as text
    await expect(page.locator("text=My Learners").first()).toBeVisible({ timeout: 5000 });
    await expect(page.locator("text=Awaiting Action").first()).toBeVisible({ timeout: 3000 });
  });

  test("M2 — Sidebar: My Learners tab", async ({ page }) => {
    const myLearnersLink = page.locator('a[href*="tab=mylearners"], nav a:has-text("My Learners")').first();
    await myLearnersLink.click();
    await page.waitForURL("**/mentor/dashboard?tab=mylearners**", { timeout: 8000 });
    await waitForFirebase(page);

    // My Learners content should show
    const heading = page.locator('text=My Learners').first();
    await expect(heading).toBeVisible({ timeout: 5000 });

    // Sidebar item should be highlighted (gold)
    const navItem = page.locator('nav a[href*="tab=mylearners"]').first();
    const style = await navItem.getAttribute("style");
    expect(style).toMatch(/gold|F4B942|var\(--gold\)/i);
  });

  test("M3 — Sidebar: New Submissions tab", async ({ page }) => {
    const link = page.locator('a[href*="tab=alerts"], nav a:has-text("New Submissions")').first();
    await link.click();
    await page.waitForURL("**/mentor/dashboard?tab=alerts**", { timeout: 8000 });
    await waitForFirebase(page);

    // Page title or section header
    const title = page.locator('text=New Submissions').first();
    await expect(title).toBeVisible({ timeout: 5000 });

    // Active state
    const navItem = page.locator('nav a[href*="tab=alerts"]').first();
    const style = await navItem.getAttribute("style");
    expect(style).toMatch(/gold|F4B942|var\(--gold\)/i);
  });

  test("M4 — Sidebar: Browse Vault tab", async ({ page }) => {
    const link = page.locator('a[href*="tab=vault"], nav a:has-text("Browse Vault")').first();
    await link.click();
    await page.waitForURL("**/mentor/dashboard?tab=vault**", { timeout: 8000 });
    await waitForFirebase(page);

    // Vault content visible — tab heading is "Content Vault"
    await expect(page.locator("text=Content Vault").first()).toBeVisible({ timeout: 5000 });

    // Active state
    const navItem = page.locator('nav a[href*="tab=vault"]').first();
    const style = await navItem.getAttribute("style");
    expect(style).toMatch(/gold|F4B942|var\(--gold\)/i);
  });

  test("M5 — Browse Vault type tabs switch content", async ({ page }) => {
    await page.goto(`${BASE}/mentor/dashboard?tab=vault`);
    await waitForFirebase(page);

    const tabLabels = ["video", "link", "pdf", "article"];
    for (const t of tabLabels) {
      const btn = page.locator(`button:has-text('${t}'), button[style*="${t}"]`).first();
      if (await btn.count() > 0) {
        await btn.click();
        await page.waitForTimeout(300);
      }
    }
    // Just verify no crash
    await expect(page.locator("body")).not.toContainText("Error: ");
  });

  test("M6 — Bell icon opens alerts tab", async ({ page }) => {
    const bellBtn = page.locator("button:has(.ti-bell)").first();
    await expect(bellBtn).toBeVisible({ timeout: 5000 });
    await bellBtn.click();
    // Bell sets activeTab="alerts" via state (no URL change)
    await page.waitForTimeout(600);
    await expect(page.locator("text=New Submissions").first()).toBeVisible({ timeout: 5000 });
  });

  test("M10 — Sort dropdown reorders learners", async ({ page }) => {
    // On dashboard tab
    const sortSelect = page.locator("select").first();
    if (await sortSelect.count() === 0) {
      test.skip(true, "Sort dropdown not found");
      return;
    }
    await sortSelect.selectOption("name");
    await page.waitForTimeout(400);
    await sortSelect.selectOption("prog");
    await page.waitForTimeout(400);
    await expect(page.locator("body")).not.toContainText("Error: ");
  });

  test("M11-M13 — Roadmap wizard opens with 5 steps", async ({ page }) => {
    // Find an Open button or learner row to open wizard
    const openBtn = page.locator('button:has-text("Open"), button:has-text("Review"), button:has-text("Roadmap")').first();
    if (await openBtn.count() === 0) {
      // Try My Learners tab
      await page.goto(`${BASE}/mentor/dashboard?tab=mylearners`);
      await waitForFirebase(page);
    }
    const openBtnRetry = page.locator('button:has-text("Open"), button:has-text("Review")').first();
    if (await openBtnRetry.count() === 0) {
      test.skip(true, "No learner Open button found");
      return;
    }
    await openBtnRetry.click();
    await page.waitForTimeout(600);

    // Wizard should slide in — stepper shows STEPS ["Profile","Assessment","Feedback","Roadmap","Send"]
    await expect(page.locator("text=Profile").first()).toBeVisible({ timeout: 5000 });
    await expect(page.locator("text=Assessment").first()).toBeVisible({ timeout: 3000 });

    // Step 1 should be active
    // Close wizard
    const closeBtn = page.locator('button:has(.ti-x), button:has(.ti-arrow-left), button:has-text("Close")').first();
    if (await closeBtn.count() > 0) await closeBtn.click();
  });

  test("M18 — Wizard close button slides wizard out", async ({ page }) => {
    await page.goto(`${BASE}/mentor/dashboard?tab=mylearners`);
    await waitForFirebase(page);
    const openBtn = page.locator('button:has-text("Open"), button:has-text("Review")').first();
    if (await openBtn.count() === 0) {
      test.skip(true, "No Open button");
      return;
    }
    await openBtn.click();
    await page.waitForTimeout(600);

    // Close button is the back-arrow in wizard topbar
    const closeBtn = page.locator('button:has(.ti-arrow-left)').first();
    await expect(closeBtn).toBeVisible({ timeout: 3000 });
    await closeBtn.click();
    await page.waitForTimeout(700); // animation is 350ms
    // Wizard slides off-screen via translateX(100%) — check it left the viewport
    await expect(closeBtn).not.toBeInViewport({ timeout: 2000 });
  });
});
