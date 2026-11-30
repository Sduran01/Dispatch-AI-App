import { expect, test } from "@playwright/test";

import { PASSWORD, approvedDriver, confirmDialog, dialog, formAlert, logIn, registerDispatcher } from "./helpers";

test("trucks: add, reject a duplicate unit, edit, deactivate, and reactivate", async ({ page }) => {
  await registerDispatcher(page);
  await page.goto("/trucks");
  await expect(page.getByText("No trucks yet.")).toBeVisible();

  await page.getByRole("button", { name: "Add truck" }).click();
  await dialog(page).getByLabel("Unit number").fill("101");
  await dialog(page).getByLabel("VIN (optional)").fill("1fujgldr5csbm1234");
  await dialog(page).getByLabel("Equipment").click();
  await page.getByRole("option", { name: "Reefer" }).click();
  await dialog(page).getByRole("button", { name: "Add truck" }).click();
  const row = page.getByRole("row", { name: /101/ });
  await expect(row).toContainText("Reefer");
  await expect(row).toContainText("1FUJGLDR5CSBM1234"); // Uppercased.

  await page.getByRole("button", { name: "Add truck" }).click();
  await dialog(page).getByLabel("Unit number").fill("101");
  await dialog(page).getByRole("button", { name: "Add truck" }).click();
  await expect(dialog(page)).toContainText("already exists");
  await dialog(page).getByRole("button", { name: "Cancel" }).click();

  await page.getByRole("button", { name: "Actions for truck 101" }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await dialog(page).getByLabel("Plate (optional)").fill("TX-1234");
  await dialog(page).getByRole("button", { name: "Save changes" }).click();
  await expect(row).toContainText("TX-1234");

  await page.getByRole("button", { name: "Actions for truck 101" }).click();
  await page.getByRole("menuitem", { name: "Deactivate" }).click();
  await confirmDialog(page).getByRole("button", { name: "Deactivate" }).click();
  await expect(page.getByText("Truck 101 deactivated.")).toBeVisible();
  await expect(page.getByRole("row", { name: /101/ })).toHaveCount(0);

  await page.getByRole("tab", { name: "Inactive" }).click();
  await page.getByRole("button", { name: "Actions for truck 101" }).click();
  await page.getByRole("menuitem", { name: "Reactivate" }).click();
  await confirmDialog(page).getByRole("button", { name: "Reactivate" }).click();
  await expect(page.getByText("No inactive trucks.")).toBeVisible();
});

test("drivers: assign a truck, and deactivating the truck unassigns it", async ({ page }) => {
  await registerDispatcher(page);
  const truck = await page.request.post("/api/trucks", { data: { unit_number: "7" } });
  const truckId = (await truck.json()).id;

  await page.goto("/drivers");
  await page.getByRole("button", { name: "Add driver" }).click();
  await dialog(page).getByLabel("Name").fill("Alex Driver");
  await dialog(page).getByLabel("Current truck").click();
  await page.getByRole("option", { name: "Unit 7" }).click();
  await dialog(page).getByRole("button", { name: "Add driver" }).click();
  await expect(page.getByRole("row", { name: /Alex Driver/ })).toContainText("Unit 7");

  await page.goto("/trucks");
  await page.getByRole("button", { name: "Actions for truck 7" }).click();
  await page.getByRole("menuitem", { name: "Deactivate" }).click();
  await confirmDialog(page).getByRole("button", { name: "Deactivate" }).click();
  await expect(page.getByText("Truck 7 deactivated.")).toBeVisible();

  await page.goto("/drivers");
  const row = page.getByRole("row", { name: /Alex Driver/ });
  await expect(row).toBeVisible();
  await expect(row).not.toContainText("Unit 7");
  expect(truckId).toBeGreaterThan(0);
});

test("deactivating a driver with a login signs them out", async ({ page, browser }) => {
  await registerDispatcher(page);
  const driver = await approvedDriver(browser, page, "Lee Leaving");

  await page.goto("/drivers");
  await page.getByRole("button", { name: "Actions for Lee Leaving" }).click();
  await page.getByRole("menuitem", { name: "Deactivate" }).click();
  await expect(confirmDialog(page)).toContainText("Their login is also disabled");
  await confirmDialog(page).getByRole("button", { name: "Deactivate" }).click();
  await expect(page.getByText("Lee Leaving deactivated.")).toBeVisible();

  await driver.page.reload();
  await expect(driver.page).toHaveURL(/\/login/);
  await logIn(driver.page, driver.account.email, PASSWORD);
  await expect(formAlert(driver.page)).toContainText("deactivated");
});
