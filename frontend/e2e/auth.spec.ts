import { expect, test } from "@playwright/test";

import { PASSWORD, formAlert, logIn, registerDispatcher, unique, uniqueUsdot } from "./helpers";

test("a dispatcher registers, logs out, and logs back in to the page they asked for", async ({ page }) => {
  const email = `${unique("owner")}@example.com`;

  await page.goto("/register");
  await page.locator("label").filter({ hasText: "Owner-operator" }).click();
  await expect(page.getByRole("radio", { name: /Owner-operator/ })).toBeChecked();
  await page.getByLabel("Your name").fill("Olive Owner");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByLabel("Company name").fill("Olive Trucking");
  await page.getByLabel("USDOT number").fill(uniqueUsdot());
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page).toHaveURL(/\/loads$/);
  await expect(page.getByRole("heading", { name: "Loads" })).toBeVisible();
  // "Both" accounts get their own driver record.
  await page.getByRole("link", { name: "Drivers" }).click();
  await expect(page.getByRole("cell", { name: "Olive Owner", exact: true })).toBeVisible();

  await page.getByRole("banner").getByRole("button", { name: "Olive Owner" }).click();
  await page.getByRole("menuitem", { name: "Log out", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);

  await page.goto("/trucks");
  await expect(page).toHaveURL(/\/login\?next=%2Ftrucks$/);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/trucks$/);
});

test("login with a wrong password shows an error", async ({ page, browser }) => {
  const other = await browser.newPage();
  const { email } = await registerDispatcher(other);

  await logIn(page, email, "not-the-password");
  await expect(formAlert(page)).toHaveText("Incorrect email or password.");
  await expect(page).toHaveURL(/\/login$/);
});

test("registration shows server errors on the right field", async ({ page, browser }) => {
  const other = await browser.newPage();
  const { email } = await registerDispatcher(other);

  await page.goto("/register");
  await page.getByLabel("Your name").fill("Second Person");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByLabel("Company name").fill("Another Fleet");
  await page.getByLabel("USDOT number").fill(uniqueUsdot());
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page.getByText("An account with this email already exists.")).toBeVisible();
  await expect(page).toHaveURL(/\/register$/);
});

test("client-side validation catches a short password before any request", async ({ page }) => {
  await page.goto("/register");
  await page.getByLabel("Password").fill("short");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Use at least 12 characters.")).toBeVisible();
});
