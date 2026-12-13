import { test, expect } from "@playwright/test";
import { BASE, waitForFirebase } from "./helpers";

test.beforeEach(async ({ page }) => {
  await page.goto(`${BASE}/login`);
  await page.waitForSelector("input", { timeout: 10000 });
  await waitForFirebase(page);
});

test("L1.1 — Username field focus and input", async ({ page }) => {
  const input = page.locator("input").first();
  await input.click();
  await input.fill("admin");
  await expect(input).toHaveValue("admin");
});

test("L1.2 — Password field shows dots", async ({ page }) => {
  const passInput = page.locator('input[type="password"]');
  await expect(passInput).toBeVisible();
  await passInput.fill("Admin@123");
  await expect(passInput).toHaveValue("Admin@123");
  await expect(passInput).toHaveAttribute("type", "password");
});

test("L1.3 — Show/hide password toggle", async ({ page }) => {
  // Password input starts as type="password"
  const passInput = page.locator('input[type="password"]');
  await passInput.fill("Admin@123");

  // Toggle button has ti-eye icon
  const toggleBtn = page.locator('button:has(.ti-eye)').first();
  await expect(toggleBtn).toBeVisible();
  await toggleBtn.click();

  // After click: type="text", icon switches to ti-eye-off
  // The input is now type="text" — re-select by placeholder
  const inputVisible = page.locator('input[placeholder="••••••••••"]');
  await expect(inputVisible).toHaveAttribute("type", "text");
  await expect(page.locator('.ti-eye-off')).toBeVisible();

  // Click again → back to password
  const toggleBtn2 = page.locator('button:has(.ti-eye-off)').first();
  await toggleBtn2.click();
  await expect(inputVisible).toHaveAttribute("type", "password");
  await expect(page.locator('.ti-eye')).toBeVisible();
});

test("L1.4 — Sign In button click → redirect to /admin/dashboard", async ({ page }) => {
  await page.locator("input").first().fill("admin");
  await page.locator('input[type="password"]').fill("Admin@123");
  await page.locator('button[type="submit"], button:has-text("Sign In")').click();

  // Expect loading state (text changes briefly)
  // Then redirect
  await page.waitForURL("**/admin/dashboard**", { timeout: 15000 });
  await expect(page).toHaveURL(/admin\/dashboard/);
});

test("L1.5 — Enter key in password submits form", async ({ page }) => {
  await page.locator("input").first().fill("admin");
  const passInput = page.locator('input[type="password"]');
  await passInput.fill("Admin@123");
  await passInput.press("Enter");
  await page.waitForURL("**/admin/dashboard**", { timeout: 15000 });
  await expect(page).toHaveURL(/admin\/dashboard/);
});

test("L1.6 — Wrong credentials show error, no redirect", async ({ page }) => {
  await page.locator("input").first().fill("admin");
  await page.locator('input[type="password"]').fill("wrongpass");
  await page.locator('button[type="submit"], button:has-text("Sign In")').click();

  // Error should appear
  await page.waitForSelector('[style*="red"], [style*="var(--red)"], [style*="rp"], .error, [class*="error"]', { timeout: 8000 });
  await expect(page).not.toHaveURL(/dashboard/);
});
