import { Page } from "@playwright/test";

export const BASE = "http://localhost:3001";
export const AUTH_API = "http://localhost:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key";

export async function loginAs(page: Page, username: string, password: string) {
  await page.goto(`${BASE}/login`);
  await page.waitForSelector('input[type="text"], input[placeholder*="sername"], input[placeholder*="mail"]', { timeout: 10000 });
  const userInput = page.locator('input').first();
  await userInput.fill(username);
  const passInput = page.locator('input[type="password"]');
  await passInput.fill(password);
  await page.locator('button[type="submit"], button:has-text("Sign In")').click();
}

export async function waitForNav(page: Page, path: string) {
  await page.waitForURL(`**${path}**`, { timeout: 15000 });
}

export async function waitForFirebase(page: Page) {
  // Give Firebase auth + Firestore data a moment to settle
  await page.waitForTimeout(1500);
}
