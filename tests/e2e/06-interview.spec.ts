import { test, expect, Page } from "@playwright/test";
import { AUTH_API, BASE, waitForFirebase } from "./helpers";

const FS_BASE = "http://localhost:8080/v1/projects/mentorpath-dev/databases/(default)/documents";

async function signInRest(email: string, password: string): Promise<{ localId: string; idToken: string }> {
  const res = await fetch(AUTH_API, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  const data = (await res.json()) as { localId?: string; idToken?: string; error?: { message: string } };
  if (!res.ok || !data.localId || !data.idToken) {
    throw new Error(`Auth sign-in failed for ${email}: ${data.error?.message ?? res.status}`);
  }
  return { localId: data.localId, idToken: data.idToken };
}

async function clearLearnerInterviewsAsOwner(learnerUid: string) {
  const listRes = await fetch(`${FS_BASE}/interviews`, {
    headers: { Authorization: "Bearer owner" },
  });
  if (!listRes.ok) return;
  const body = (await listRes.json()) as {
    documents?: Array<{ name: string; fields?: { learnerId?: { stringValue?: string } } }>;
  };
  for (const d of body.documents ?? []) {
    if (d.fields?.learnerId?.stringValue === learnerUid) {
      await fetch(`http://localhost:8080/v1/${d.name}`, {
        method: "DELETE",
        headers: { Authorization: "Bearer owner" },
      });
    }
  }
}

async function resetTbrownForFlow(tbrownUid: string) {
  await fetch(`${FS_BASE}/roadmaps/${tbrownUid}`, {
    method: "DELETE",
    headers: { Authorization: "Bearer owner" },
  });
  await fetch(`${FS_BASE}/learners/${tbrownUid}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: "Bearer owner" },
    body: JSON.stringify({
      fields: {
        firstName: { stringValue: "Tom" },
        lastName: { stringValue: "Brown" },
        username: { stringValue: "tbrown" },
        email: { stringValue: "tbrown@mentorpath.com" },
        goal: { stringValue: "Become a UX Designer" },
        skills: { arrayValue: { values: [{ stringValue: "Figma" }, { stringValue: "HTML" }, { stringValue: "CSS" }] } },
        status: { stringValue: "awaiting-mentor" },
        progress: { integerValue: "0" },
        onboardingComplete: { booleanValue: true },
        assessmentSubmitted: { booleanValue: true },
      },
    }),
  });
  await clearLearnerInterviewsAsOwner(tbrownUid);
}

async function signOutUI(page: Page) {
  const mobileSignOut = page.locator('header.app-mobile-topbar button[aria-label="Sign out"]');
  if (await mobileSignOut.isVisible()) {
    await mobileSignOut.click();
  } else {
    await page.locator("button.app-drawer-signout").first().click();
  }
  await page.waitForURL("**/login/**", { timeout: 10000 });
  await waitForFirebase(page);
}

async function loginUI(page: Page, username: string, password: string, expectedPath: string) {
  await page.goto(`${BASE}/login`);
  await page.waitForSelector("input", { timeout: 10000 });
  await waitForFirebase(page);
  await page.locator("input").first().fill(username);
  await page.locator('input[type="password"]').fill(password);
  await page.locator('button[type="submit"], button:has-text("Sign In")').click();
  await page.waitForURL(`**${expectedPath}**`, { timeout: 15000 });
  await waitForFirebase(page);
}

function futureLocalDatetime(daysAhead: number): string {
  const d = new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

test.describe.serial("Online Interview + Interview-First Roadmap + Progress Review", () => {
  let akumarUid = "";
  let tbrownUid = "";
  let asinghUid = "";
  let psharmaToken = "";

  test.beforeAll(async () => {
    const akumar = await signInRest("akumar@mentorpath.com", "Learner@123");
    akumarUid = akumar.localId;
    const tbrown = await signInRest("tbrown@mentorpath.com", "Learner@123");
    tbrownUid = tbrown.localId;
    const asingh = await signInRest("asingh@mentorpath.com", "Learner@123");
    asinghUid = asingh.localId;
    const psharma = await signInRest("psharma@mentorpath.com", "Learner@123");
    psharmaToken = psharma.idToken;
    await clearLearnerInterviewsAsOwner(akumarUid);
    await clearLearnerInterviewsAsOwner(asinghUid);
    await fetch(`${FS_BASE}/learners/${akumarUid}?updateMask.fieldPaths=status&updateMask.fieldPaths=progress`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: "Bearer owner" },
      body: JSON.stringify({
        fields: {
          status: { stringValue: "roadmap" },
          progress: { integerValue: "50" },
        },
      }),
    });
    await resetTbrownForFlow(tbrownUid);
  });

  test("1) Any mentor can schedule interviews on active/completed learners; cross-mentor progress visible", async ({ page }) => {
    await loginUI(page, "schen", "Mentor@123", "/mentor/dashboard");
    await page.goto(`${BASE}/mentor/dashboard?tab=mylearners`);
    await waitForFirebase(page);

    // Ananya Singh ("completed") and Aditya Kumar ("roadmap") -> Schedule interview enabled
    const ananyaRow = page.locator("div", { hasText: "Ananya Singh" }).filter({ has: page.locator('button:has-text("Schedule interview")') }).last();
    await expect(ananyaRow.locator('button:has-text("Schedule interview")').first()).toBeEnabled({ timeout: 5000 });

    const adityaRow = page.locator("div", { hasText: "Aditya Kumar" }).filter({ has: page.locator('button:has-text("Schedule interview")') }).last();
    await expect(adityaRow.locator('button:has-text("Schedule interview")').first()).toBeEnabled({ timeout: 5000 });
  });

  test("2) Feedback required before interview; roadmap blocked before interview; enabled after interview completed; assigned once + View Progress works", async ({ page }) => {
    await loginUI(page, "schen", "Mentor@123", "/mentor/dashboard");

    // Connect Tom Brown (awaiting-mentor -> awaiting-feedback)
    const tbrownConnect = page.locator("div", { hasText: "Tom Brown" }).filter({ has: page.locator('button:has-text("Connect")') }).last();
    await tbrownConnect.locator('button:has-text("Connect")').first().click();
    await waitForFirebase(page);

    // Go to My Learners: Schedule interview is disabled until feedback is saved
    await page.goto(`${BASE}/mentor/dashboard?tab=mylearners`);
    await waitForFirebase(page);
    const tbrownRow = page.locator("div", { hasText: "Tom Brown" }).filter({ has: page.locator('button:has-text("Open")') }).filter({ has: page.locator('button:has-text("Schedule interview")') }).last();
    await expect(tbrownRow.locator('button:has-text("Schedule interview")').first()).toBeDisabled({ timeout: 5000 });
    await tbrownRow.locator('button:has-text("Open")').first().click();

    await expect(page.locator("text=Learner Profile")).toBeVisible({ timeout: 5000 });
    await page.locator('button:has-text("Next")').click();
    await page.locator('button:has-text("Next")').click();

    // Step 3 (Feedback): Next disabled when empty; filling feedback and clicking Next saves & opens Step 4 (Interview)
    await expect(page.locator('button:has-text("Next")')).toBeDisabled({ timeout: 3000 });
    await page.locator(".mentor-wizard textarea").first().fill("Great UX foundation.");
    await expect(page.locator('button:has-text("Next")')).toBeEnabled({ timeout: 2000 });
    await page.locator('button:has-text("Next")').click();

    // Step 4 (Interview): Schedule interview option appears right in the wizard, Next is blocked until completed
    await expect(page.locator('.mentor-wizard button:has-text("Schedule Interview")')).toBeVisible({ timeout: 5000 });
    await expect(page.locator('button:has-text("Next")')).toBeDisabled();

    // Click Schedule Interview inside Step 4 -> modal opens on top of the wizard
    await page.locator('.mentor-wizard button:has-text("Schedule Interview")').click();
    await expect(page.locator("text=Schedule Online Interview")).toBeVisible({ timeout: 3000 });

    // Reject invalid links first
    await page.locator("#iv-datetime").fill(futureLocalDatetime(2));
    await page.locator("#iv-link").fill("javascript:alert(1)");
    await page.locator('button[type="submit"]').click();
    const formAlert = page.locator('form [role="alert"]');
    await expect(formAlert).toBeVisible({ timeout: 2000 });
    await expect(formAlert).toContainText(/https/i);

    await page.locator("#iv-link").fill("http://evil.com/abc-defg-hij");
    await page.locator('button[type="submit"]').click();
    await expect(formAlert).toBeVisible({ timeout: 2000 });

    // Submit valid Meet link -> wizard Step 4 immediately shows scheduled session + Mark Completed
    await page.locator("#iv-link").fill("https://meet.google.com/xyz-abcd-efg");
    await page.locator('button[type="submit"]').click();
    await expect(page.locator("text=Schedule Online Interview")).not.toBeVisible({ timeout: 5000 });
    await expect(page.locator('.mentor-wizard button:has-text("Mark Completed")')).toBeVisible({ timeout: 5000 });

    // Complete interview directly inside Step 4 -> unlocks Next to Step 5 (Roadmap)
    await page.locator('.mentor-wizard button:has-text("Mark Completed")').click();
    await expect(page.locator("text=Online Interview Completed")).toBeVisible({ timeout: 5000 });
    await expect(page.locator('button:has-text("Next")')).toBeEnabled({ timeout: 3000 });

    // Close and re-open via Assign Roadmap -> jumps straight to Step 5 (Build the Roadmap)
    await page.locator('.mentor-wizard button:has-text("Next")').click();
    await expect(page.getByText("Build the Roadmap", { exact: true })).toBeVisible({ timeout: 5000 });
    await page.locator("text=Intro to Product Management").first().click();
    await page.locator('button:has-text("Next")').click();

    const sendBtn = page.locator('button:has-text("Send to Learner")');
    await expect(sendBtn).toBeEnabled({ timeout: 3000 });
    await sendBtn.click();
    await expect(page.locator("text=Roadmap sent successfully!")).toBeVisible({ timeout: 5000 });
    await page.locator('button:has-text("Done")').click();

    // Clicking View now opens read-only Roadmap Progress Review
    await page.goto(`${BASE}/mentor/dashboard`);
    await waitForFirebase(page);
    const viewBtn = page.locator("div", { hasText: "Aditya Kumar" }).filter({ has: page.locator('button:has-text("View Progress")') }).last().locator('button:has-text("View Progress")').first();
    await viewBtn.click();
    await expect(page.locator("text=Roadmap Progress Review")).toBeVisible({ timeout: 5000 });
    await expect(page.locator("text=Assigned once (read-only)")).toBeVisible({ timeout: 3000 });
    await expect(page.locator("text=Intro to Product Management").last()).toBeVisible({ timeout: 3000 });
  });

  test("3) Mentor can schedule follow-up interview after learner completes roadmap, and akumar confirms/receives notifications", async ({ page }) => {
    test.setTimeout(60000);
    const consoleErrors: string[] = [];
    page.on("pageerror", (err) => consoleErrors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    // Schedule interview for Ananya Singh (completed learner)
    await loginUI(page, "schen", "Mentor@123", "/mentor/dashboard");
    await page.goto(`${BASE}/mentor/dashboard?tab=mylearners`);
    await waitForFirebase(page);
    const asinghRow = page.locator("div", { hasText: "Ananya Singh" }).filter({ has: page.locator('button:has-text("Schedule interview")') }).last();
    await asinghRow.locator('button:has-text("Schedule interview")').first().click();
    await page.locator("#iv-link").fill("https://meet.google.com/abc-defg-hij");
    await page.locator("#iv-datetime").fill(futureLocalDatetime(2));
    await page.locator('button[type="submit"]').click();
    await expect(page.locator("text=Schedule Online Interview")).not.toBeVisible({ timeout: 5000 });

    // Schedule interview for Aditya Kumar after marking his roadmap complete via UI
    await signOutUI(page);
    await loginUI(page, "akumar", "Learner@123", "/learner/dashboard");

    // Mark remaining items Done ✓ in akumar's My Roadmap tab
    await page.locator('button:has-text("My Roadmap")').first().click();
    const selects = page.locator("select");
    const count = await selects.count();
    for (let i = 0; i < count; i++) {
      await selects.nth(i).selectOption("done");
      await page.waitForTimeout(300);
    }
    await expect(page.locator("text=100%").first()).toBeVisible({ timeout: 5000 });
    await expect(page.locator("text=All roadmap items completed!").first()).toBeVisible({ timeout: 5000 });

    // Log back in as schen -> Aditya Kumar is now Completed -> Schedule interview is enabled!
    await signOutUI(page);
    await loginUI(page, "schen", "Mentor@123", "/mentor/dashboard");
    await page.goto(`${BASE}/mentor/dashboard?tab=mylearners`);
    await waitForFirebase(page);
    const adityaRow = page.locator("div", { hasText: "Aditya Kumar" }).filter({ has: page.locator('button:has-text("Schedule interview")') }).last();
    const schedBtn = adityaRow.locator('button:has-text("Schedule interview")').first();
    await expect(schedBtn).toBeEnabled({ timeout: 5000 });
    await schedBtn.click();
    await page.locator("#iv-link").fill("https://meet.google.com/def-ghij-klm");
    await page.locator("#iv-datetime").fill(futureLocalDatetime(2));
    await page.locator('button[type="submit"]').click();
    await expect(page.locator("text=Schedule Online Interview")).not.toBeVisible({ timeout: 5000 });

    // akumar sees notification + interview card + confirms attendance
    await signOutUI(page);
    await loginUI(page, "akumar", "Learner@123", "/learner/dashboard");
    const bellBtn = page.locator('button[aria-label="Open notifications"]');
    await expect(bellBtn).toContainText(/\d+/, { timeout: 8000 });
    await expect(page.locator("text=My Interview").first()).toBeVisible({ timeout: 5000 });
    await expect(page.locator("text=Starts in").first()).toBeVisible({ timeout: 3000 });
    await page.locator('button:has-text("Confirm attendance")').click();
    await expect(page.locator("text=Attendance confirmed").first()).toBeVisible({ timeout: 5000 });

    await bellBtn.click();
    await expect(page.locator("text=Interview scheduled").first()).toBeVisible({ timeout: 5000 });

    // schen cancels -> akumar gets cancellation notification
    await signOutUI(page);
    await loginUI(page, "schen", "Mentor@123", "/mentor/dashboard");
    await page.goto(`${BASE}/mentor/dashboard?tab=interviews`);
    await waitForFirebase(page);
    const adityaIvCard = page.locator("div", { hasText: "Aditya Kumar" }).filter({ has: page.locator('button:has-text("Cancel")') }).last();
    await adityaIvCard.locator('button:has-text("Cancel")').first().click();
    await adityaIvCard.locator('button:has-text("Confirm")').first().click();
    await expect(page.locator("text=Cancelled").first()).toBeVisible({ timeout: 5000 });

    await signOutUI(page);
    await loginUI(page, "akumar", "Learner@123", "/learner/dashboard");
    await expect(page.locator("text=This interview was cancelled by your mentor.").first()).toBeVisible({ timeout: 8000 });
    await page.locator('button:has-text("Notifications")').first().click();
    await expect(page.locator("text=Interview cancelled").first()).toBeVisible({ timeout: 5000 });
    expect(consoleErrors).toEqual([]);
  });

  test("4) a learner cannot read another learner's interviews/notifications (rules)", async () => {
    const ivQueryRes = await fetch(`${FS_BASE}:runQuery`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${psharmaToken}`,
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: "interviews" }],
          where: {
            fieldFilter: {
              field: { fieldPath: "learnerId" },
              op: "EQUAL",
              value: { stringValue: akumarUid },
            },
          },
        },
      }),
    });
    expect(ivQueryRes.status).toBe(403);

    const notifQueryRes = await fetch(`${FS_BASE}:runQuery`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${psharmaToken}`,
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: "notifications" }],
          where: {
            fieldFilter: {
              field: { fieldPath: "userId" },
              op: "EQUAL",
              value: { stringValue: akumarUid },
            },
          },
        },
      }),
    });
    expect(notifQueryRes.status).toBe(403);
  });

  test("5) Cross-mentor progress visibility, interview scheduling, adding vault resource, and completion notification", async ({ page }) => {
    test.setTimeout(60000);

    // 1) Secondary mentor rpatel logs in and sees Aditya Kumar's progress
    await loginUI(page, "rpatel", "Mentor@123", "/mentor/dashboard");
    await page.goto(`${BASE}/mentor/dashboard?tab=mylearners`);
    await waitForFirebase(page);

    await expect(page.getByText("All Learners Progress", { exact: true })).toBeVisible({ timeout: 5000 });
    const adityaAllRow = page.locator("div", { hasText: "Aditya Kumar" }).filter({ has: page.locator('button:has-text("View / Add Resource")') }).last();
    await expect(adityaAllRow).toBeVisible({ timeout: 5000 });

    // 2) rpatel schedules an interview with Aditya Kumar (whose primary mentor is Sarah Chen)
    await adityaAllRow.locator('button:has-text("Schedule interview")').first().click();
    await expect(page.locator("text=Schedule Online Interview")).toBeVisible({ timeout: 3000 });
    await page.locator("#iv-datetime").fill(futureLocalDatetime(2));
    await page.locator("#iv-link").fill("https://meet.google.com/mno-pqrs-tuv");
    await page.locator('button[type="submit"]').click();
    await expect(page.locator("text=Schedule Online Interview")).not.toBeVisible({ timeout: 5000 });

    // 3) rpatel opens View / Add Resource and adds a new vault resource to Aditya Kumar's roadmap
    await adityaAllRow.locator('button:has-text("View / Add Resource")').first().click();
    await expect(page.locator("text=Roadmap Progress Review")).toBeVisible({ timeout: 5000 });
    const vaultSelect = page.locator('select[aria-label="Choose vault resource"]');
    const firstOptionVal = await vaultSelect.locator("option").nth(1).getAttribute("value");
    expect(firstOptionVal).toBeTruthy();
    await vaultSelect.selectOption(firstOptionVal!);
    const addedTitle = (await vaultSelect.locator(`option[value="${firstOptionVal}"]`).innerText()).replace(/^\[[^\]]+\]\s*/, "").trim();
    await page.locator('button[type="submit"]:has-text("Add Resource")').click();
    await expect(page.locator("text=Added by Raj Patel").first()).toBeVisible({ timeout: 5000 });
    await page.locator('button:has-text("Close")').first().click();

    // 4) Aditya Kumar sees Raj Patel's interview + added resource, marks it Done ✓
    await signOutUI(page);
    await loginUI(page, "akumar", "Learner@123", "/learner/dashboard");
    await expect(page.locator("text=Raj Patel").first()).toBeVisible({ timeout: 5000 });
    await page.locator('button:has-text("My Roadmap")').first().click();
    await expect(page.locator("text=Added by Raj Patel").first()).toBeVisible({ timeout: 5000 });

    const addedItemRow = page.locator("div", { hasText: addedTitle }).filter({ has: page.locator("select") }).last();
    await addedItemRow.locator("select").selectOption("done");
    await expect(page.locator("text=All roadmap items completed!").first()).toBeVisible({ timeout: 5000 });

    // 5) rpatel receives the resource_completed notification in Notifications tab
    await signOutUI(page);
    await loginUI(page, "rpatel", "Mentor@123", "/mentor/dashboard");
    await page.goto(`${BASE}/mentor/dashboard?tab=notifications`);
    await waitForFirebase(page);
    await expect(page.locator("text=Resource completed").first()).toBeVisible({ timeout: 5000 });
    await expect(page.locator(`text=Aditya Kumar completed "${addedTitle}"`).first()).toBeVisible({ timeout: 5000 });
  });
});
