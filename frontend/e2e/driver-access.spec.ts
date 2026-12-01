import { expect, test, type Page } from "@playwright/test";

import { approvedDriver, dialog, registerDispatcher, unique } from "./helpers";

const STOPS = [
  { stop_type: "pickup", address: "100 Main St", city: "Fresno", state: "CA" },
  { stop_type: "delivery", address: "5 Dock Rd", city: "Dallas", state: "TX" },
];

let fileCounter = 0;
function pdf(name: string) {
  fileCounter += 1;
  return {
    name,
    mimeType: "application/pdf",
    buffer: Buffer.from(`%PDF-1.4\n% ${name} ${Date.now()}-${fileCounter}\n%%EOF\n`),
  };
}

async function uploadOnLoad(page: Page, name: string, type: string, share: boolean) {
  await page.getByRole("button", { name: "Upload" }).click();
  await dialog(page).getByLabel("Type").click();
  await page.getByRole("option", { name: type }).click();
  const checkbox = dialog(page).getByRole("checkbox", { name: /Share with Drew Driver/ });
  if (share) await checkbox.check();
  await dialog(page).getByLabel(/Choose a file/).setInputFiles(pdf(name));
  await expect(page.getByText(new RegExp(`${name.replace(".", "\\.")} uploaded`))).toBeVisible();
}

test("a driver sees instructions and shared documents, never internal notes or rate confirmations", async ({
  page,
  browser,
}) => {
  await registerDispatcher(page);
  const driver = await approvedDriver(browser, page);
  const loadNumber = unique("DA");
  const created = await page.request.post("/api/loads", {
    data: {
      load_number: loadNumber,
      stops: STOPS,
      driver_id: driver.driverId,
      notes: "Broker pays slow, push for quick pay",
      driver_instructions: "Call the receiver one hour out",
    },
  });
  const loadId = (await created.json()).id;

  // The dispatcher uploads three documents on the load and shares one of them.
  await page.goto(`/loads/${loadId}`);
  await expect(page.getByText("Internal notes · dispatchers only")).toBeVisible();
  await uploadOnLoad(page, "pickup-instructions.pdf", "Other", true);
  await uploadOnLoad(page, "broker-email.pdf", "Other", false);
  await page.getByRole("button", { name: "Upload" }).click();
  await dialog(page).getByLabel("Type").click();
  await page.getByRole("option", { name: "Rate confirmation" }).click();
  await expect(dialog(page).getByRole("checkbox", { name: /Share with Drew Driver/ })).toBeDisabled();
  await expect(dialog(page).getByText("Rate confirmations show the rate")).toBeVisible();
  await dialog(page).getByLabel(/Choose a file/).setInputFiles(pdf("ratecon.pdf"));
  await expect(page.getByText(/ratecon\.pdf uploaded/)).toBeVisible();

  // The driver's view of the load.
  await driver.page.goto(`/loads/${loadId}`);
  await expect(driver.page.getByText("Call the receiver one hour out")).toBeVisible();
  await expect(driver.page.getByText("Broker pays slow")).toHaveCount(0);
  await expect(driver.page.getByText("Internal notes")).toHaveCount(0);
  const documents = driver.page.getByTestId("document");
  await expect(documents).toHaveCount(1);
  await expect(documents).toContainText("pickup-instructions.pdf");

  // The driver writes their notes; the dispatcher reads them.
  await driver.page.getByLabel("Your notes").fill("Dock 4, ask for Sam");
  await driver.page.getByRole("button", { name: "Save notes" }).click();
  await expect(driver.page.getByText("Your notes are saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Notes from the driver")).toBeVisible();
  await expect(page.getByText("Dock 4, ask for Sam")).toBeVisible();
  await expect(page.getByLabel("Your notes")).toHaveCount(0);

  // Sharing an existing document afterwards, then stopping.
  await page.getByRole("button", { name: "Actions for broker-email.pdf" }).click();
  await page.getByRole("menuitem", { name: "Share with Drew Driver" }).click();
  await expect(page.getByText(/Shared with Drew Driver/)).toBeVisible();
  await driver.page.reload();
  await expect(documents).toHaveCount(2);
  await page.getByRole("button", { name: "Actions for pickup-instructions.pdf" }).click();
  await page.getByRole("menuitem", { name: "Stop sharing with Drew Driver" }).click();
  await expect(page.getByText(/can no longer see pickup-instructions\.pdf/)).toBeVisible();
  await driver.page.reload();
  await expect(documents).toHaveCount(1);
  await expect(documents).toContainText("broker-email.pdf");
});
