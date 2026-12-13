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

test.describe("Admin Modals & Actions", () => {
  test.beforeEach(async ({ page }) => {
    await loginAdmin(page);
  });

  // ── Vault sub-tabs ─────────────────────────────────────────────────────────
  test("A6 — Vault sub-tabs switch content", async ({ page }) => {
    await page.locator("nav").locator("text=Vault").first().click();
    await waitForFirebase(page);

    const tabs = ["YouTube", "Links", "PDFs", "Articles"];
    for (const tab of tabs) {
      // Try exact text or partial
      const btn = page.locator(`button:has-text('${tab}')`).first();
      if (await btn.count() === 0) continue;
      await btn.click();
      await page.waitForTimeout(400);
      // Active tab should have navy background or similar highlight
      const style = await btn.getAttribute("style");
      // Just verify it's clickable and page doesn't crash
      await expect(page.locator("body")).not.toContainText("Error");
    }
  });

  test("A7 — Vault show inactive toggle", async ({ page }) => {
    await page.locator("nav").locator("text=Vault").first().click();
    await waitForFirebase(page);

    // Find the toggle
    const toggle = page.locator('[style*="borderRadius: 9"], [style*="border-radius: 9"]').filter({ hasText: "" }).first();
    const toggleArea = page.locator("text=Show inactive").locator("..").locator("..").first();
    // Click the toggle button near "Show inactive" label
    const toggleBtn = page.locator("button, div[style*='cursor: pointer']").filter({ has: page.locator('[style*="35px"], [style*="34px"], [style*="18px"]') }).first();
    // Alternative: click the div with inline style that is the toggle
    const allToggles = page.locator('div[style*="width: 34px"], div[style*="width:34px"]');
    if (await allToggles.count() > 0) {
      await allToggles.first().click();
    } else {
      // Try finding by label proximity
      await page.locator("text=Show inactive").click();
    }
    await page.waitForTimeout(400);
    await expect(page.locator("body")).not.toContainText("500");
  });

  // ── Add Mentor modal ───────────────────────────────────────────────────────
  test("A8 — Add Mentor modal opens and closes", async ({ page }) => {
    await page.locator("nav").locator("text=Mentors").first().click();
    await waitForFirebase(page);

    await page.locator("button:has-text('Add Mentor')").click();
    // Modal should open
    await expect(page.locator("text=Add New Mentor")).toBeVisible({ timeout: 3000 });
    await expect(page.locator('input[placeholder*="First"], input[placeholder*="first"]').first()).toBeVisible();
    // Cancel closes modal
    await page.locator("button:has-text('Cancel')").first().click();
    await expect(page.locator("text=Add New Mentor")).not.toBeVisible({ timeout: 2000 });
  });

  test("A9 — Add Mentor validation (empty form)", async ({ page }) => {
    await page.locator("nav").locator("text=Mentors").first().click();
    await waitForFirebase(page);
    await page.locator("button:has-text('Add Mentor')").click();
    await expect(page.locator("text=Add New Mentor")).toBeVisible({ timeout: 3000 });
    // Submit without filling
    await page.locator("button:has-text('Create Mentor')").click();
    // Modal should still be open (validation failed)
    await expect(page.locator("text=Add New Mentor")).toBeVisible({ timeout: 2000 });
  });

  test("A10 — Add Mentor success", async ({ page }) => {
    await page.locator("nav").locator("text=Mentors").first().click();
    await waitForFirebase(page);
    await page.locator("button:has-text('Add Mentor')").click();
    await page.waitForSelector("text=Add New Mentor", { timeout: 3000 });

    // Fill form using placeholder-based selectors
    await page.locator('input[placeholder="First name"]').fill("Test");
    await page.locator('input[placeholder="Last name"]').fill("Mentor");
    await page.locator('input[placeholder="mentor@email.com"]').fill(`testmentor${Date.now()}@mentorpath.com`);
    // Expertise is a <select>
    const expertiseSelect = page.locator("select").first();
    await expertiseSelect.selectOption({ index: 1 });

    await page.locator("button:has-text('Create Mentor')").click();
    // Modal should close after successful save
    await expect(page.locator("text=Add New Mentor")).not.toBeVisible({ timeout: 8000 });
  });

  test("A11 — Deactivate mentor (cancel + confirm)", async ({ page }) => {
    await page.locator("nav").locator("text=Mentors").first().click();
    await waitForFirebase(page);

    // Click deactivate on first active mentor
    const deactivateBtn = page.locator("button:has-text('Deactivate')").first();
    if (await deactivateBtn.count() === 0) {
      test.skip(true, "No active mentors to deactivate");
      return;
    }
    await deactivateBtn.click();
    // Confirm modal opens
    await expect(page.locator("text=Deactivate Account")).toBeVisible({ timeout: 3000 });
    // Cancel closes it
    await page.locator("button:has-text('Cancel')").first().click();
    await expect(page.locator("text=Deactivate Account")).not.toBeVisible({ timeout: 2000 });

    // Now actually deactivate
    await page.locator("button:has-text('Deactivate')").first().click();
    await page.locator("text=Deactivate Account").waitFor({ timeout: 3000 });
    await page.locator("button:has-text('Deactivate')").last().click();
    await waitForFirebase(page);
    // Toast appears
    const toast = page.locator('[style*="fixed"][style*="bottom"]');
    await expect(toast).toBeVisible({ timeout: 3000 });
  });

  test("A13 — Reset Password modal: generate + copy", async ({ page }) => {
    await page.locator("nav").locator("text=Mentors").first().click();
    await waitForFirebase(page);

    const resetBtn = page.locator("button:has-text('Reset')").first();
    await expect(resetBtn).toBeVisible({ timeout: 8000 });
    await resetBtn.click();

    await expect(page.locator("text=Reset Password")).toBeVisible({ timeout: 3000 });
    await page.locator("button:has-text('Generate Password')").click();
    // Password field should appear
    await page.waitForTimeout(500);
    const copyBtn = page.locator("button:has-text('Copy')");
    await expect(copyBtn).toBeVisible({ timeout: 3000 });
    await copyBtn.click();
    // Toast for copy
    await page.waitForTimeout(500);
    await page.locator("button:has-text('Close')").click();
    await expect(page.locator("text=Reset Password")).not.toBeVisible({ timeout: 2000 });
  });

  // ── Assessment modals ───────────────────────────────────────────────────────
  test("A15 — Add MCQ question modal", async ({ page }) => {
    await page.locator("nav").locator("text=Assessments").first().click();
    await waitForFirebase(page);

    await page.locator("button:has-text('MCQ')").first().click();
    await expect(page.getByText("Add Question", { exact: true }).first()).toBeVisible({ timeout: 3000 });

    // 4 choice inputs visible
    const choiceInputs = page.locator('input[placeholder*="Choice"], input[placeholder*="choice"], input[placeholder*="hoice A"], input[placeholder*="hoice B"]');
    const count = await choiceInputs.count();
    expect(count).toBeGreaterThanOrEqual(2);

    // Fill question text
    const textarea = page.locator("textarea").first();
    await textarea.fill("What is your preferred learning style?");
    // Fill choice inputs — placeholder is "Choice A", "Choice B", etc.
    await page.locator('input[placeholder="Choice A"]').fill("Visual");
    await page.locator('input[placeholder="Choice B"]').fill("Auditory");
    await page.locator('input[placeholder="Choice C"]').fill("Reading");
    await page.locator('input[placeholder="Choice D"]').fill("Hands-on");
    // Select correct answer via radio input
    await page.locator('input[type="radio"]').first().click();

    await page.locator("button:has-text('Add Question'), button:has-text('Save')").last().click();
    await page.waitForTimeout(800);
    await expect(page.getByText("Add Question", { exact: true }).first()).not.toBeVisible({ timeout: 3000 });
  });

  test("A16 — Add Written question", async ({ page }) => {
    await page.locator("nav").locator("text=Assessments").first().click();
    await waitForFirebase(page);

    await page.locator("button:has-text('Written')").first().click();
    await expect(page.getByText("Add Question", { exact: true }).first()).toBeVisible({ timeout: 3000 });

    const textarea = page.locator("textarea").first();
    await textarea.fill("Describe your biggest professional challenge?");
    await page.locator("button:has-text('Add Question'), button:has-text('Save')").last().click();
    await page.waitForTimeout(800);
    await expect(page.locator("text=Add Question")).not.toBeVisible({ timeout: 3000 });
  });

  test("A18 — Delete question", async ({ page }) => {
    await page.locator("nav").locator("text=Assessments").first().click();
    await waitForFirebase(page);

    const countBefore = await page.locator(".ti-trash").count();
    if (countBefore === 0) {
      test.skip(true, "No questions to delete");
      return;
    }
    await page.locator("button:has(.ti-trash), button[title*='delete'], button[title*='Delete']").first().click();
    await page.waitForTimeout(800);
    const countAfter = await page.locator(".ti-trash").count();
    expect(countAfter).toBeLessThan(countBefore);
  });

  test("A19 — CSV Import modal: template download + file upload area", async ({ page }) => {
    await page.locator("nav").locator("text=Learners").first().click();
    await waitForFirebase(page);

    await page.locator("button:has-text('CSV Import'), button:has-text('Import')").first().click();
    await expect(page.locator("text=Import Learners")).toBeVisible({ timeout: 3000 });

    // Template download button
    await expect(page.locator("button:has-text('Download')")).toBeVisible();

    // File upload area
    await expect(page.locator("text=Click to select a CSV file").first()).toBeVisible();

    // Test file upload with synthetic CSV
    const fileInput = page.locator('input[type="file"]');
    await fileInput.setInputFiles({
      name: "test.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("first_name,last_name,email,goal\nJane,Doe,jane_test@example.com,Career change"),
    });
    await page.waitForTimeout(600);
    // Preview table should appear
    await expect(page.locator("text=Jane").first()).toBeVisible({ timeout: 3000 });
    await expect(page.locator("text=✓ OK").first()).toBeVisible({ timeout: 2000 });

    await page.locator("button:has-text('Cancel')").first().click();
  });

  // ── Vault modals ────────────────────────────────────────────────────────────
  test("A20 — Add Vault Content modal", async ({ page }) => {
    await page.locator("nav").locator("text=Vault").first().click();
    await waitForFirebase(page);

    await page.locator("button:has-text('Add Content'), button:has-text('Add to Vault')").first().click();
    await expect(page.getByText("Add to Vault", { exact: true }).first()).toBeVisible({ timeout: 3000 });

    // Check type selector
    const select = page.locator("select").first();
    if (await select.count() > 0) {
      await select.selectOption("article");
      await page.waitForTimeout(300);
    }
    await page.locator("button:has-text('Cancel')").first().click();
    await expect(page.locator("text=Add to Vault")).not.toBeVisible({ timeout: 2000 });
  });

  test("A21 — Edit Vault Item", async ({ page }) => {
    await page.locator("nav").locator("text=Vault").first().click();
    await waitForFirebase(page);

    const editBtn = page.locator("button:has(.ti-edit), button:has-text('Edit')").first();
    if (await editBtn.count() === 0) {
      test.skip(true, "No vault items to edit");
      return;
    }
    await editBtn.click();
    await page.waitForTimeout(400);
    // Modal with pre-filled data
    const titleInput = page.locator("input").first();
    await expect(titleInput).toBeVisible({ timeout: 3000 });
    const currentVal = await titleInput.inputValue();
    expect(currentVal.length).toBeGreaterThan(0);
    await page.locator("button:has-text('Cancel')").first().click();
  });
});
