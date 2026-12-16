import { test, expect } from "@playwright/test";

const BACKEND_URL = "http://localhost:8000";
const RUN_ID = Date.now().toString().slice(-6);

async function registerAndLogin(page, { fullName, username, password }) {
  await page.goto("/auth");
  await page.getByRole("tab", { name: "Create account" }).click();
  await page.fill("#auth-fullname", fullName);
  await page.fill("#auth-username", username);
  await page.fill("#auth-password", password);
  await page.click(".login-submit-btn");

  // App shows success toast and switches to Sign in tab after ~1.4s
  await expect(page.getByRole("tab", { name: "Sign in" })).toHaveAttribute(
    "aria-selected",
    "true",
    { timeout: 10_000 },
  );

  await page.fill("#auth-username", username);
  await page.fill("#auth-password", password);
  await page.click(".login-submit-btn");
  await page.waitForURL("**/home", { timeout: 15_000 });
}

async function createInstantRoom(page) {
  await page.getByRole("button", { name: /New instant meeting/i }).click();
  const urlInput = page.locator(".share-url-input");
  await expect(urlInput).toBeVisible();
  const fullUrl = await urlInput.inputValue();
  const roomCode = fullUrl.split("/meeting/")[1].trim();
  await page.getByRole("button", { name: /Enter room now/i }).click();
  await page.waitForURL(`**/meeting/${roomCode}`);
  return { fullUrl, roomCode };
}

test.describe("NexusMeet Phase 1 — E2E, Security & Mobile QA", () => {
  test("TC-01: Guest joins via Landing Page without login wall & Host admits", async ({
    browser,
  }) => {
    const hostContext = await browser.newContext();
    const guestContext = await browser.newContext();
    const hostPage = await hostContext.newPage();
    const guestPage = await guestContext.newPage();

    const hostUser = `qa_host1_${RUN_ID}`;
    await registerAndLogin(hostPage, {
      fullName: "QA Host One",
      username: hostUser,
      password: "Password@123",
    });

    const { fullUrl, roomCode } = await createInstantRoom(hostPage);

    // Host enters room from Pre-Join Lobby
    await hostPage.fill("#display-name-input", "QA Host One");
    await hostPage.click(".vm-lobby-join-btn");
    await expect(hostPage.locator(".vm-control-dock")).toBeVisible();

    // Unauthenticated guest pastes full link on Landing Page
    await guestPage.goto("/");
    await guestPage.fill(".landing-join-input", fullUrl);
    await guestPage.click(".landing-join-btn");

    // Must land directly in Lobby, NEVER redirected to /auth
    await guestPage.waitForURL(`**/meeting/${roomCode}`);
    await expect(guestPage.locator("#display-name-input")).toBeVisible();

    await guestPage.fill("#display-name-input", "Anonymous Guest");
    await guestPage.click(".vm-lobby-join-btn");

    // Waiting Room flow -> Host admits
    await expect(hostPage.locator(".vm-admit-quick-btn")).toBeVisible();
    await hostPage.click(".vm-admit-quick-btn");

    // Both users see live controls and 2 video tiles
    await expect(guestPage.locator(".vm-control-dock")).toBeVisible();
    await expect(hostPage.locator(".vm-video-tile")).toHaveCount(2);
    await expect(guestPage.locator(".vm-video-tile")).toHaveCount(2);

    // Cleanly end for all
    await hostPage.locator(".vm-control-dock .leave-btn").click();
    await hostPage.click(".vm-end-btn-all");
    await expect(guestPage.getByText(/Meeting Ended/i)).toBeVisible();

    await hostContext.close();
    await guestContext.close();
  });

  test("TC-02: Full Host + Participant Call, Code Run, End-for-All & Vault Privacy (403 check)", async ({ browser }) => {
    const hostCtx = await browser.newContext();
    const partCtx = await browser.newContext();
    const intruderCtx = await browser.newContext();

    const hostPage = await hostCtx.newPage();
    const partPage = await partCtx.newPage();
    const intruderPage = await intruderCtx.newPage();

    const hostUser = `qa_host2_${RUN_ID}`;
    const partUser = `qa_part2_${RUN_ID}`;
    const intruderUser = `qa_ext2_${RUN_ID}`;

    await registerAndLogin(hostPage, {
      fullName: "QA Host Two",
      username: hostUser,
      password: "Password@123",
    });
    await registerAndLogin(partPage, {
      fullName: "QA Participant Two",
      username: partUser,
      password: "Password@123",
    });
    await registerAndLogin(intruderPage, {
      fullName: "QA Intruder",
      username: intruderUser,
      password: "Password@123",
    });

    const { roomCode } = await createInstantRoom(hostPage);

    // Host joins first
    await hostPage.fill("#display-name-input", "QA Host Two");
    await hostPage.click(".vm-lobby-join-btn");
    await expect(hostPage.locator(".vm-control-dock")).toBeVisible();

    // Logged-in Participant joins sequentially
    await partPage.goto(`/meeting/${roomCode}`);
    await partPage.fill("#display-name-input", "QA Participant Two");
    await partPage.click(".vm-lobby-join-btn");

    await expect(hostPage.locator(".vm-admit-quick-btn")).toBeVisible();
    await hostPage.click(".vm-admit-quick-btn");
    await expect(partPage.locator(".vm-control-dock")).toBeVisible();

    // Host opens Code Arena and waits for lazy Monaco + Yjs chunk to finish mounting
    await hostPage
      .locator(".vm-control-dock")
      .getByRole("button", { name: /^Code$/i })
      .click();

    const hostArena = hostPage.getByRole("region", {
      name: "Collaborative Code Arena",
    });
    const partArena = partPage.getByRole("region", {
      name: "Collaborative Code Arena",
    });

    await expect(hostArena).toBeVisible({ timeout: 30_000 });
    await expect(partArena).toBeVisible({ timeout: 30_000 });

    const runBtn = hostArena.getByRole("button", {
      name: "▶ Run",
      exact: true,
    });
    await expect(runBtn).toBeEnabled({ timeout: 20_000 });
    await runBtn.click();

    // Verify sandbox output broadcasts to participant
    await expect(partPage.locator(".ca-output-scroll")).toContainText(
      /Hello from NexusMeet/i,
      { timeout: 25_000 },
    );

    // Host ends meeting for all
    await hostPage.locator(".vm-control-dock .leave-btn").click();
    await hostPage.click(".vm-end-btn-all");

    await expect(hostPage.getByText(/Meeting Ended/i)).toBeVisible();
    await expect(partPage.getByText(/Meeting Ended/i)).toBeVisible();

    // Security Check 1: Participant Vault API strips host-only fields server-side
    const partToken = await partPage.evaluate(() =>
      localStorage.getItem("token"),
    );
    const partVaultRes = await partPage.request.get(
      `${BACKEND_URL}/api/vault/${roomCode}?token=${encodeURIComponent(partToken)}`,
    );
    expect(partVaultRes.status()).toBe(200);
    const partVaultBody = await partVaultRes.text();
    expect(partVaultBody).not.toContain("integrityEvents");
    expect(partVaultBody).not.toContain("hostPrivateNotes");

    // Security Check 2: Uninvited 3rd account gets 403 Forbidden
    const intruderToken = await intruderPage.evaluate(() =>
      localStorage.getItem("token"),
    );
    const intruderRes = await intruderPage.request.get(
      `${BACKEND_URL}/api/vault/${roomCode}?token=${encodeURIComponent(intruderToken)}`,
    );
    expect(intruderRes.status()).toBe(403);

    // History check: Completed meeting appears in Participant's /history
    await partPage.goto("/history");
    await expect(partPage.getByText(roomCode)).toBeVisible();

    await hostCtx.close();
    await partCtx.close();
    await intruderCtx.close();
  });

  test("TC-03: Mobile Viewport (390x844) Zero Overflow, 5-Button Dock & Code Output Auto-Switch", async ({
    browser,
  }) => {
    const mobileCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await mobileCtx.newPage();

    const checkNoHorizontalOverflow = async (label) => {
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow, `Horizontal overflow on ${label}`).toBeLessThanOrEqual(
        1,
      );
    };

    // Check public pages
    await page.goto("/");
    await checkNoHorizontalOverflow("Landing /");

    const mobUser = `qa_mob_${RUN_ID}`;
    await registerAndLogin(page, {
      fullName: "QA Mobile User",
      username: mobUser,
      password: "Password@123",
    });

    await checkNoHorizontalOverflow("Dashboard /home");

    await page.goto("/profile");
    await checkNoHorizontalOverflow("Profile /profile");

    await page.goto("/history");
    await checkNoHorizontalOverflow("History /history");

    // Enter a live meeting on mobile
    await page.goto("/home");
    await createInstantRoom(page);
    await page.fill("#display-name-input", "QA Mobile User");
    await page.click(".vm-lobby-join-btn");
    await expect(page.locator(".vm-control-dock")).toBeVisible();
    await checkNoHorizontalOverflow("Live Meeting Room");

    // Assert mobile dock shows ONLY 5 visible buttons (Mic, Cam, Code, More, End)
    const visibleDockButtons = await page
      .locator(".vm-control-dock > button")
      .evaluateAll(
        (btns) =>
          btns.filter((b) => window.getComputedStyle(b).display !== "none")
            .length,
      );
    expect(visibleDockButtons).toBe(5);

    // Open More sheet and verify it renders cleanly
    await page.locator(".vm-control-dock button", { hasText: "More" }).click();
    await expect(page.locator(".vm-more-sheet")).toBeVisible();
    await page.locator(".vm-more-sheet .vm-drawer-close").click();

    // Open Code Arena on mobile, run code, confirm auto-switch to Output tab
    await page.locator(".vm-control-dock button", { hasText: "Code" }).click();
    await expect(page.locator(".ca-shell")).toBeVisible();
    await expect(page.locator(".ca-shell")).toHaveAttribute(
      "data-mobile-tab",
      "code",
    );

    const runBtn = page.locator(".ca-btn-run");
    await expect(runBtn).toBeEnabled();
    await runBtn.click();

    await expect(page.locator(".ca-shell")).toHaveAttribute(
      "data-mobile-tab",
      "output",
    );
    await expect(page.locator(".ca-output-scroll")).toContainText(
      /Hello from NexusMeet/i,
      { timeout: 25_000 },
    );

    // Cleanly end meeting
    await page.locator(".vm-control-dock .leave-btn").click();
    await page.click(".vm-end-btn-all");

    await mobileCtx.close();
  });

  test("TC-04: Zero Uncaught Console Errors or Page Crashes on Core Routes", async ({
    page,
  }) => {
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto("/");
    await page.goto("/auth");
    expect(
      pageErrors,
      `Uncaught JS exceptions: ${pageErrors.join("; ")}`,
    ).toEqual([]);
  });
});
