import { expect, test } from "@playwright/test";

import { confirmDialog, logIn, PASSWORD, registerDispatcher } from "./helpers";

test("dark mode is chosen in Settings, survives a reload, and the header toggles it", async ({ page }) => {
  await registerDispatcher(page);
  await page.goto("/loads");
  await page.getByRole("button", { name: "Dana Dispatcher" }).click();
  await page.getByRole("menuitem", { name: "Settings" }).click();
  await expect(page).toHaveURL(/\/settings$/);

  const html = page.locator("html");
  await expect(page.getByRole("radio", { name: "System" })).toBeChecked();
  await page.getByRole("radio", { name: "Dark" }).click();
  await expect(html).toHaveClass(/\bdark\b/);
  await expect(page.getByRole("radio", { name: "Dark" })).toBeChecked();

  // Applied before the page paints on the next load.
  await page.reload();
  await expect(html).toHaveClass(/\bdark\b/);
  await expect(page.getByRole("radio", { name: "Dark" })).toBeChecked();

  await page.getByRole("button", { name: "Toggle dark mode" }).click();
  await expect(html).not.toHaveClass(/\bdark\b/);
  await expect(page.getByRole("radio", { name: "Light" })).toBeChecked();
});

test("system theme follows the device setting", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await registerDispatcher(page);
  await page.goto("/settings");
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
});

test("a user renames themselves and changes their password", async ({ page, browser }) => {
  const account = await registerDispatcher(page);
  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await logIn(otherPage, account.email);
  await expect(otherPage).not.toHaveURL(/\/login/);

  await page.goto("/settings");
  await expect(page.getByText(account.email)).toBeVisible();
  await expect(page.getByText("Dispatcher", { exact: true })).toBeVisible();

  await page.getByLabel("Full name").fill("Dana D. Dispatcher");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Name updated.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Dana D. Dispatcher" })).toBeVisible(); // The header.

  // Mistakes are caught next to the field.
  await page.getByLabel("Current password").fill("not-my-password");
  await page.getByLabel("New password", { exact: true }).fill("a-brand-new-passphrase");
  await page.getByLabel("Confirm new password").fill("a-different-passphrase");
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByText("The passwords don't match.")).toBeVisible();
  await page.getByLabel("Confirm new password").fill("a-brand-new-passphrase");
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByText("That isn't your current password.")).toBeVisible();

  await page.getByLabel("Current password").fill(PASSWORD);
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByText("Password changed. Your other devices were signed out.")).toBeVisible();
  await expect(page.getByLabel("Current password")).toHaveValue("");

  // Still signed in here; the other device can't refresh its session.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  expect((await otherPage.request.post("/api/auth/refresh")).status()).toBe(401);
  await other.close();
});

test("sign out everywhere ends this session too", async ({ page }) => {
  await registerDispatcher(page);
  await page.goto("/settings");
  await page.getByRole("button", { name: "Sign out everywhere" }).click();
  await confirmDialog(page).getByRole("button", { name: "Sign out everywhere" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/settings");
  await expect(page).toHaveURL(/\/login/);
});
