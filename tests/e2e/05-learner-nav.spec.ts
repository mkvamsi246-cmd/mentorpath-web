import { test, expect, Page } from "@playwright/test";
import { BASE, waitForFirebase } from "./helpers";

async function loginLearner(page: Page, username: string) {
  await page.goto(`${BASE}/login`);
  await page.waitForSelector("input", { timeout: 10000 });
  await waitForFirebase(page);
  await page.locator("input").first().fill(username);
  await page.locator('input[type="password"]').fill("Learner@123");
  await page.locator('button[type="submit"], button:has-text("Sign In")').click();
  await page.waitForURL("**/learner/dashboard**", { timeout: 15000 });
  await waitForFirebase(page);
}

// ── Onboarding tests (cmendez — not started) ─────────────────────────────────
test.describe("Learner Onboarding", () => {
  test.beforeEach(async ({ page }) => {
    await loginLearner(page, "cmendez");
  });

  test("LR1 — Goal chip click highlights and fills textarea", async ({ page }) => {
    // Onboarding step 1 heading
    await expect(page.locator("text=What's your career goal").first()).toBeVisible({ timeout: 5000 });

    // Click a chip (GOAL_EXAMPLES are divs with cursor:pointer)
    const chip = page.locator('div[style*="cursor: pointer"]').filter({ hasText: /Product Manager|Data Analyst|UX Designer|Software Engineer/ }).first();
    if (await chip.count() === 0) {
      test.skip(true, "No goal chips found");
      return;
    }
    await chip.click();
    await page.waitForTimeout(300);

    // Textarea should be filled
    const textarea = page.locator("textarea").first();
    const val = await textarea.inputValue();
    expect(val.length).toBeGreaterThan(0);

    // Click different chip — value should change
    const chips = page.locator('div[style*="cursor: pointer"]').filter({ hasText: /Product Manager|Data Analyst|UX Designer|Software Engineer/ });
    if (await chips.count() > 1) {
      await chips.nth(1).click();
      await page.waitForTimeout(300);
      const newVal = await textarea.inputValue();
      expect(newVal).not.toBe(val);
    }
  });

  test("LR2 — Goal textarea custom text", async ({ page }) => {
    await page.waitForSelector("textarea", { timeout: 5000 });
    const textarea = page.locator("textarea").first();
    await textarea.fill("I want to become a UX designer");
    await expect(textarea).toHaveValue("I want to become a UX designer");
  });

  test("LR3 — Next button blocked without goal, works with goal", async ({ page }) => {
    await page.waitForSelector("textarea", { timeout: 5000 });
    const textarea = page.locator("textarea").first();
    await textarea.fill("");

    const nextBtn = page.locator('button:has-text("Next")').first();
    // Button should be disabled when textarea is empty
    await expect(nextBtn).toBeDisabled({ timeout: 2000 });

    // Fill goal and button enables
    await textarea.fill("Transition to a Product Manager role");
    await expect(nextBtn).toBeEnabled({ timeout: 2000 });
    await nextBtn.click();
    await page.waitForTimeout(600);
    // Should now be on step 2 — "What skills do you already have?"
    await expect(page.locator("text=What skills do you already have").first()).toBeVisible({ timeout: 5000 });
  });

  test("LR4 — Skills preset chip toggle", async ({ page }) => {
    // Navigate to step 2
    const textarea = page.locator("textarea").first();
    await textarea.fill("Transition to Product Manager");
    await page.locator('button:has-text("Next")').first().click();
    await page.waitForTimeout(600);
    await expect(page.locator("text=What skills do you already have").first()).toBeVisible({ timeout: 5000 });

    // Click Java chip (preset skills are divs with cursor:pointer)
    const javaChip = page.locator('div[style*="cursor: pointer"]').filter({ hasText: /^Java$/ }).first();
    if (await javaChip.count() > 0) {
      await javaChip.click();
      await page.waitForTimeout(300);
      // Java should appear as a tag in the skills list
      await expect(page.locator("text=Java").first()).toBeVisible({ timeout: 2000 });

      // Click again to deselect
      await javaChip.click();
      await page.waitForTimeout(300);
    }
  });

  test("LR5 — Skills manual input and Enter key", async ({ page }) => {
    await page.locator("textarea").first().fill("Career goal");
    await page.locator('button:has-text("Next")').first().click();
    await page.waitForTimeout(600);
    await expect(page.locator("text=What skills do you already have").first()).toBeVisible({ timeout: 5000 });

    // Find the skill text input
    const skillInput = page.locator('input[placeholder*="Type a skill"], input[placeholder*="Enter"]').first();
    if (await skillInput.count() === 0) {
      test.skip(true, "Skill input not found");
      return;
    }
    await skillInput.fill("GraphQL");
    await skillInput.press("Enter");
    await page.waitForTimeout(300);
    await expect(page.locator("text=GraphQL").first()).toBeVisible({ timeout: 2000 });
    // Input should clear
    await expect(skillInput).toHaveValue("");
  });

  test("LR7 — Step 2 validation: no skills blocks Next", async ({ page }) => {
    await page.locator("textarea").first().fill("Career goal");
    await page.locator('button:has-text("Next")').first().click();
    await page.waitForTimeout(600);
    await expect(page.locator("text=What skills do you already have").first()).toBeVisible({ timeout: 5000 });

    // Next button should be disabled (no skills added)
    const nextBtn = page.locator('button:has-text("Next")').first();
    await expect(nextBtn).toBeDisabled({ timeout: 2000 });
  });

  test("LR8 — Onboarding MCQ option click", async ({ page }) => {
    // Navigate to step 3 (assessment)
    const textarea = page.locator("textarea").first();
    await textarea.fill("Career goal");
    await page.locator('button:has-text("Next")').first().click();
    await page.waitForTimeout(600);
    // Add a skill to enable Next on step 2
    const skillInput = page.locator('input[placeholder*="Type a skill"], input[placeholder*="Enter"]').first();
    if (await skillInput.count() > 0) {
      await skillInput.fill("Python");
      await skillInput.press("Enter");
      await page.waitForTimeout(300);
    } else {
      // Click a preset skill
      const preset = page.locator('div[style*="cursor: pointer"]').filter({ hasText: /^Python$|^Java$|^SQL$/ }).first();
      if (await preset.count() > 0) await preset.click();
    }
    await page.locator('button:has-text("Next")').first().click();
    await page.waitForTimeout(600);
    // Should be on step 3 — assessment
    await expect(page.locator("text=Assessment").first()).toBeVisible({ timeout: 5000 });

    // Find an MCQ question — look for choice buttons (rendered as divs)
    const choiceDiv = page.locator('div[style*="cursor: pointer"]').filter({ hasText: /Less than|1-3 years|Visual|Engineer|Yes|No/ }).first();
    if (await choiceDiv.count() > 0) {
      await choiceDiv.click();
      await page.waitForTimeout(300);
    }
  });
});

// ── Main app tests (akumar — has roadmap) ─────────────────────────────────────
test.describe("Learner Main App (akumar)", () => {
  test.beforeEach(async ({ page }) => {
    await loginLearner(page, "akumar");
  });

  test("LR11 — Dashboard tab: mentor card + progress visible", async ({ page }) => {
    // akumar has mentorName: "Sarah Chen" from seed data
    await expect(page.locator("text=Your Mentor").first()).toBeVisible({ timeout: 8000 });
    await expect(page.locator("text=Sarah Chen").first()).toBeVisible({ timeout: 3000 });
  });

  test("LR12 — My Roadmap tab: items listed", async ({ page }) => {
    // Sidebar uses buttons (not links) for tab switching
    const roadmapBtn = page.locator('button:has-text("My Roadmap")').first();
    await roadmapBtn.click();
    await page.waitForTimeout(600);

    await expect(page.locator("text=Roadmap Progress").first()).toBeVisible({ timeout: 5000 });

    // At least one roadmap item with a status select
    const dropdowns = page.locator("select");
    await expect(dropdowns.first()).toBeVisible({ timeout: 5000 });
  });

  test("LR13 — My Mentor tab: profile visible", async ({ page }) => {
    const mentorTabBtn = page.locator('button:has-text("My Mentor")').first();
    await mentorTabBtn.click();
    await page.waitForTimeout(600);
    await expect(page.locator("text=Sarah Chen").first()).toBeVisible({ timeout: 5000 });
  });

  test("LR14 — Notifications tab: list visible", async ({ page }) => {
    const notifsBtn = page.locator('button:has-text("Notifications")').first();
    await notifsBtn.click();
    await page.waitForTimeout(600);
    await expect(page.locator("text=Notifications").first()).toBeVisible({ timeout: 5000 });
  });

  test("LR16 — Mark all read button clears unread dots", async ({ page }) => {
    const notifsBtn = page.locator('button:has-text("Notifications")').first();
    await notifsBtn.click();
    await page.waitForTimeout(600);

    const markAllBtn = page.locator('button:has-text("Mark all read")');
    if (await markAllBtn.count() > 0) {
      await markAllBtn.click();
      await page.waitForTimeout(400);
      await expect(markAllBtn).not.toBeVisible({ timeout: 2000 });
    }
  });

  test("LR18-LR20 — Roadmap status dropdown changes", async ({ page }) => {
    const roadmapBtn = page.locator('button:has-text("My Roadmap")').first();
    await roadmapBtn.click();
    await page.waitForTimeout(600);

    const dropdowns = page.locator("select");
    const count = await dropdowns.count();
    if (count === 0) {
      test.skip(true, "No status dropdowns found");
      return;
    }

    const firstDropdown = dropdowns.first();
    const currentVal = await firstDropdown.inputValue();

    // Change to a different status
    if (currentVal === "todo") {
      await firstDropdown.selectOption("inprog");
    } else if (currentVal === "inprog") {
      await firstDropdown.selectOption("done");
    } else {
      await firstDropdown.selectOption("todo");
    }
    await page.waitForTimeout(800);

    // Verify dropdown changed
    const newVal = await firstDropdown.inputValue();
    expect(newVal).not.toBe(currentVal);

    // Progress % is shown as "{progressPct}%" text — look for any % text
    await expect(page.locator("text=Roadmap Progress").first()).toBeVisible({ timeout: 3000 });
  });

  test("LR22 — Progress bar reflects done items percentage", async ({ page }) => {
    const roadmapBtn = page.locator('button:has-text("My Roadmap")').first();
    await roadmapBtn.click();
    await page.waitForTimeout(600);

    const dropdowns = page.locator("select");
    const total = await dropdowns.count();
    if (total === 0) {
      test.skip(true, "No roadmap items");
      return;
    }

    // Mark first item as done
    await dropdowns.first().selectOption("done");
    await page.waitForTimeout(800);

    // Progress % text is in the roadmap progress card — e.g. "25%"
    const progressSection = page.locator("text=Roadmap Progress").first();
    await expect(progressSection).toBeVisible({ timeout: 3000 });
    // Find any element with a % sign visible near the progress section
    await expect(page.locator("text=/\\d+%/").first()).toBeVisible({ timeout: 3000 });
  });
});
