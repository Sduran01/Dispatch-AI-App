import { expect, type Browser, type Page } from "@playwright/test";

export const PASSWORD = "correct-horse-battery";

let counter = 0;

/** Unique values, so tests never collide in the shared test database. */
export function unique(prefix: string): string {
  counter += 1;
  return `${prefix}-${Date.now().toString(36)}-${counter}`;
}

export function uniqueUsdot(): string {
  counter += 1;
  return String((Date.now() % 1_000_000) * 1000 + counter).slice(0, 10);
}

export type Account = { email: string; fullName: string };

/** Register a dispatcher through the API; the page's browser context gets the session cookies. */
export async function registerDispatcher(page: Page, fullName = "Dana Dispatcher"): Promise<Account> {
  const email = `${unique("dispatcher")}@example.com`;
  const response = await page.request.post("/api/auth/register", {
    data: {
      email,
      password: PASSWORD,
      full_name: fullName,
      account_type: "dispatcher",
      organization: { name: unique("Fleet"), usdot_number: uniqueUsdot() },
    },
  });
  expect(response.status()).toBe(201);
  return { email, fullName };
}

export async function joinCode(page: Page): Promise<string> {
  const response = await page.request.get("/api/organization/join-code");
  expect(response.ok()).toBeTruthy();
  return (await response.json()).join_code;
}

/**
 * Register a driver with the dispatcher's join code and approve them (through the
 * API), then log the driver in through the UI in a separate browser context.
 */
export async function approvedDriver(
  browser: Browser,
  dispatcherPage: Page,
  fullName = "Drew Driver",
): Promise<{ page: Page; account: Account; driverId: number }> {
  const email = `${unique("driver")}@example.com`;
  const context = await browser.newContext();
  const page = await context.newPage();
  const registered = await page.request.post("/api/auth/register", {
    data: {
      email,
      password: PASSWORD,
      full_name: fullName,
      account_type: "driver",
      join_code: await joinCode(dispatcherPage),
    },
  });
  expect(registered.status()).toBe(201);

  const requests = await (await dispatcherPage.request.get("/api/organization/join-requests")).json();
  const request = requests.find((r: { email: string }) => r.email === email);
  const approved = await dispatcherPage.request.post(
    `/api/organization/join-requests/${request.user_id}/approve`,
  );
  expect(approved.ok()).toBeTruthy();

  await logIn(page, email);
  await expect(page).toHaveURL(/\/loads$/);
  return { page, account: { email, fullName }, driverId: (await approved.json()).driver_id };
}

export async function logIn(page: Page, email: string, password = PASSWORD): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
}

export function dialog(page: Page) {
  return page.getByRole("dialog");
}

export function confirmDialog(page: Page) {
  return page.getByRole("alertdialog");
}

/** The form's error message. (Next.js also renders an empty role="alert" route announcer.) */
export function formAlert(page: Page) {
  return page.locator("form").getByRole("alert");
}
