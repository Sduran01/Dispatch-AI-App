import { expect, test } from "@playwright/test";

import { PASSWORD, confirmDialog, formAlert, logIn, registerDispatcher, unique } from "./helpers";

test("a driver joins with the invite link and the dispatcher approves them", async ({ page, browser }) => {
  await registerDispatcher(page);

  // Dispatcher shares the invite link.
  await page.goto("/organization");
  const code = (await page.getByTestId("join-code").textContent())!.trim();
  await expect(page.getByText(`/join?code=${code}`)).toBeVisible();

  // Driver opens it in their own browser; the code is pre-filled.
  const driverEmail = `${unique("driver")}@example.com`;
  const driver = await (await browser.newContext()).newPage();
  await driver.goto(`/join?code=${code}`);
  await expect(driver.getByLabel("Join code")).toHaveValue(code);
  await driver.getByLabel("Your name").fill("Drew Driver");
  await driver.getByLabel("Email").fill(driverEmail);
  await driver.getByLabel("Password").fill(PASSWORD);
  await driver.getByRole("button", { name: "Request to join" }).click();
  await expect(driver.getByText("Request sent")).toBeVisible();

  // Not approved yet.
  await logIn(driver, driverEmail);
  await expect(formAlert(driver)).toContainText("waiting for your dispatcher's approval");

  // Dispatcher sees the request (with a count in the nav) and approves it.
  await page.goto("/join-requests");
  await expect(page.getByRole("link", { name: /Join requests\s*1/ })).toBeVisible();
  const row = page.getByRole("row", { name: /Drew Driver/ });
  await row.getByRole("button", { name: "Approve" }).click();
  await confirmDialog(page).getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText("Drew Driver approved.")).toBeVisible();
  await expect(page.getByText("No pending requests.")).toBeVisible();

  // The driver can now log in: their loads and profile, nothing else.
  await logIn(driver, driverEmail);
  await expect(driver).toHaveURL(/\/loads$/);
  await expect(driver.getByRole("heading", { name: "My loads" })).toBeVisible();
  await expect(driver.getByRole("link", { name: "Drivers" })).toHaveCount(0);
  await driver.getByRole("link", { name: "My profile" }).click();
  await expect(driver.getByRole("main").getByText("Drew Driver", { exact: true })).toBeVisible();

  await driver.goto("/drivers");
  await expect(driver).toHaveURL(/\/loads$/);
});

test("a wrong join code is shown on the field", async ({ page }) => {
  await page.goto("/join?code=AAAAAAAA");
  await page.getByLabel("Your name").fill("Lost Driver");
  await page.getByLabel("Email").fill(`${unique("lost")}@example.com`);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Request to join" }).click();
  await expect(page.getByText("The join code is not valid.")).toBeVisible();
});

test("a dispatcher rejects a request and regenerating the code invalidates it", async ({ page, browser }) => {
  await registerDispatcher(page);
  await page.goto("/organization");
  const oldCode = (await page.getByTestId("join-code").textContent())!.trim();

  const driver = await (await browser.newContext()).newPage();
  const response = await driver.request.post("/api/auth/register", {
    data: {
      email: `${unique("driver")}@example.com`,
      password: PASSWORD,
      full_name: "Rita Rejected",
      account_type: "driver",
      join_code: oldCode,
    },
  });
  expect(response.status()).toBe(201);

  await page.goto("/join-requests");
  await page.getByRole("row", { name: /Rita Rejected/ }).getByRole("button", { name: "Reject" }).click();
  await confirmDialog(page).getByRole("button", { name: "Reject" }).click();
  await expect(page.getByText("No pending requests.")).toBeVisible();

  await page.goto("/organization");
  await page.getByRole("button", { name: "Regenerate code" }).click();
  await confirmDialog(page).getByRole("button", { name: "Regenerate" }).click();
  await expect(page.getByTestId("join-code")).not.toHaveText(oldCode);
});
