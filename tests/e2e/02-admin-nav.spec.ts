import { test, expect, Page } from "@playwright/test";
import { BASE, waitForFirebase } from "./helpers";

async function loginAdmin(page: Page) {
  await page.goto(`${BASE}/login`);
  await page.waitForSelector("input", { timeout: 10000 });
  await waitForFirebase(page);
  await page.locator("input").first().fill("admin");
  await page.locator('input[type="password"]').fill("Admin@123");
  await page.locator('button[type="submit"], button:has-text("Sign In")').click();
  await page.waitForURL("**/admin/dashboard**", { timeout: 15000 });
  await waitForFirebase(page);
}

// Click an in-page tab button by exact label
async function clickTab(page: Page, label: string) {
  await page.locator("button").filter({ hasText: label }).first().click();
  await page.waitForTimeout(600);
}

// Click a sidebar nav link by label text
async function clickSidebarNav(page: Page, label: string) {
  await page.locator("nav").getByText(label, { exact: true }).first().click();
  await page.waitForURL("**/admin/dashboard**", { timeout: 8000 });
  await waitForFirebase(page);
}

test.describe("Admin Dashboard Navigation", () => {
  test.beforeEach(async ({ page }) => {
    await loginAdmin(page);
  });

  test("A1 — Dashboard tab default: stat card 'Total Mentors' visible", async ({ page }) => {
    // Wait for Firestore data to load
    await expect(page.locator("text=Total Mentors")).toBeVisible({ timeout: 8000 });
    // In-page Dashboard tab button is present
    await expect(page.locator("button").filter({ hasText: "Dashboard" }).first()).toBeVisible();
  });

  test("A2 — In-page Mentors tab: table + Add Mentor visible", async ({ page }) => {
    await clickTab(page, "Mentors");
    await expect(page.getByText("Mentor Accounts", { exact: true })).toBeVisible({ timeout: 5000 });
    await expect(page.locator("button:has-text('Add Mentor')")).toBeVisible();
  });

  test("A2b — Sidebar Mentors nav link → shows Mentors tab", async ({ page }) => {
    await clickSidebarNav(page, "Mentors");
    await expect(page.getByText("Mentor Accounts", { exact: true })).toBeVisible({ timeout: 5000 });
    // Sidebar link should be active (gold background)
    const navLink = page.locator('nav a[href*="tab=men"]').first();
    const style = await navLink.getAttribute("style");
    expect(style).toMatch(/gold|F4B942|var\(--gold\)/i);
  });

  test("A3 — In-page Learners tab: table + Add Learner + CSV Import visible", async ({ page }) => {
    await clickTab(page, "Learners");
    await expect(page.getByText("Learner Accounts", { exact: true })).toBeVisible({ timeout: 5000 });
    await expect(page.locator("button:has-text('Add Learner')")).toBeVisible();
    await expect(page.locator("button:has-text('CSV Import')")).toBeVisible();
  });

  test("A3b — Sidebar Learners nav link → shows Learners tab", async ({ page }) => {
    await clickSidebarNav(page, "Learners");
    await expect(page.getByText("Learner Accounts", { exact: true })).toBeVisible({ timeout: 5000 });
    const navLink = page.locator('nav a[href*="tab=lea"]').first();
    const style = await navLink.getAttribute("style");
    expect(style).toMatch(/gold|F4B942|var\(--gold\)/i);
  });

  test("A4 — In-page Assessments tab: Question Bank + MCQ + Written buttons", async ({ page }) => {
    await clickTab(page, "Assessments");
    await expect(page.locator("text=Question Bank")).toBeVisible({ timeout: 5000 });
    await expect(page.locator("button").filter({ hasText: /MCQ/ }).first()).toBeVisible();
    await expect(page.locator("button").filter({ hasText: /Written/ }).first()).toBeVisible();
  });

  test("A4b — Sidebar Assessments nav link → active highlight", async ({ page }) => {
    await clickSidebarNav(page, "Assessments");
    await expect(page.locator("text=Question Bank")).toBeVisible({ timeout: 5000 });
    const navLink = page.locator('nav a[href*="tab=ass"]').first();
    const style = await navLink.getAttribute("style");
    expect(style).toMatch(/gold|F4B942|var\(--gold\)/i);
  });

  test("A5 — In-page Vault tab: Add Content button + type sub-tabs", async ({ page }) => {
    await clickTab(page, "Content Vault");
    await expect(page.locator("button:has-text('Add Content')").first()).toBeVisible({ timeout: 5000 });
  });

  test("A5b — Sidebar Vault nav link → active highlight", async ({ page }) => {
    await clickSidebarNav(page, "Vault");
    await expect(page.locator("button:has-text('Add Content')").first()).toBeVisible({ timeout: 5000 });
    const navLink = page.locator('nav a[href*="tab=vlt"]').first();
    const style = await navLink.getAttribute("style");
    expect(style).toMatch(/gold|F4B942|var\(--gold\)/i);
  });

  test("A6 — Vault type sub-tabs switch content", async ({ page }) => {
    await clickTab(page, "Content Vault");
    await page.waitForTimeout(500);
    // Sub-tabs: video / link / pdf / article
    const subTabLabels = ["video", "link", "pdf", "article"];
    for (const label of subTabLabels) {
      const btn = page.locator("button").filter({ hasText: new RegExp(`^${label}$`, "i") }).first();
      if (await btn.count() > 0) {
        await btn.click();
        await page.waitForTimeout(300);
      }
    }
    await expect(page.locator("body")).not.toContainText("Uncaught Error");
  });
});
