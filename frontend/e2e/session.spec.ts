import { expect, test } from "@playwright/test";

import { registerDispatcher } from "./helpers";

test("an expired access token is refreshed silently", async ({ page, context }) => {
  await registerDispatcher(page);
  await page.goto("/drivers");
  await expect(page.getByRole("heading", { name: "Drivers" })).toBeVisible();

  // Simulate the 15-minute access token expiring.
  await context.clearCookies({ name: "access_token" });
  await page.reload();

  await expect(page).toHaveURL(/\/drivers$/);
  await expect(page.getByRole("heading", { name: "Drivers" })).toBeVisible();
  const cookies = await context.cookies();
  expect(cookies.some((cookie) => cookie.name === "access_token")).toBeTruthy();
});

test("concurrent 401s share one refresh, so the session survives", async ({ page, context }) => {
  // The backend treats a reused refresh token as theft and revokes every session,
  // so two refreshes racing would log the user out.
  await page.clock.install();
  await registerDispatcher(page);
  await page.goto("/drivers");
  await expect(page.getByRole("heading", { name: "Drivers" })).toBeVisible();

  const refreshes: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/api/auth/refresh")) refreshes.push(request.url());
  });

  // Make every cached query stale, drop the access token, then trigger TanStack
  // Query's refetch-on-focus: me, drivers, and join-requests refetch at once.
  await context.clearCookies({ name: "access_token" });
  await page.clock.fastForward("01:00");
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange", { bubbles: true })));

  await expect.poll(() => refreshes.length).toBe(1);
  await page.waitForLoadState("networkidle");
  expect(refreshes).toHaveLength(1);
  await expect(page).toHaveURL(/\/drivers$/);
  await expect(page.getByRole("heading", { name: "Drivers" })).toBeVisible();
});

test("a signed-out visitor is sent to login", async ({ page }) => {
  await page.goto("/drivers");
  await expect(page).toHaveURL(/\/login\?next=%2Fdrivers$/);
});
