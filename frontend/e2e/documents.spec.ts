import { expect, test, type Page } from "@playwright/test";

import { approvedDriver, confirmDialog, dialog, registerDispatcher } from "./helpers";

let fileCounter = 0;

/** A small PDF with unique contents (so it is not reported as a duplicate). */
function pdf(name = "ratecon.pdf", contents?: string) {
  fileCounter += 1;
  return {
    name,
    mimeType: "application/pdf",
    buffer: Buffer.from(contents ?? `%PDF-1.4\n% test file ${Date.now()}-${fileCounter}\n%%EOF\n`),
  };
}

function rateConDropZone(page: Page) {
  return page.getByLabel(/Choose the rate confirmation/);
}

async function fillMinimalLoad(page: Page, loadNumber: string) {
  await page.getByLabel("Load number").fill(loadNumber);
  const pickup = page.getByRole("group", { name: "Stop 1: Pickup 1" });
  await pickup.getByLabel("Address").fill("100 Main St");
  await pickup.getByLabel("City").fill("Fresno");
  await pickup.getByLabel("State").fill("CA");
  const delivery = page.getByRole("group", { name: "Stop 2: Delivery 1" });
  await delivery.getByLabel("Address").fill("5 Dock Rd");
  await delivery.getByLabel("City").fill("Dallas");
  await delivery.getByLabel("State").fill("TX");
}

test("a rate confirmation is read automatically, reviewed with flagged fields, and saved", async ({ page }) => {
  await registerDispatcher(page);
  await page.goto("/loads/new");
  await rateConDropZone(page).setInputFiles(pdf("tql-48213.pdf"));

  await expect(page).toHaveURL(/\/loads\/new\/review\/\d+$/);
  await expect(page.locator("iframe[title='Rate confirmation: tql-48213.pdf']")).toBeVisible();
  // The test server's fake reader fills in a load and flags one field.
  await expect(page.getByTestId("extraction-summary")).toContainText("1 field needs your attention");
  await expect(page.getByLabel("Load number")).toHaveValue("FAKE-48213");
  await expect(page.getByLabel("Rate (USD, optional)")).toHaveValue("2450.00");
  await expect(page.getByLabel("Broker name")).toHaveValue("Total Quality Logistics");
  await expect(page.getByLabel("MC number")).toHaveValue("411443");
  const pickup = page.getByRole("group", { name: "Stop 1: Pickup 1" });
  await expect(pickup.getByLabel("City")).toHaveValue("Fresno");
  await expect(pickup.getByLabel("Pickup appointment")).toHaveValue("2026-12-01T08:00");
  await expect(pickup.getByLabel("Time zone")).toContainText("America/Los_Angeles");

  // Flagged: the delivery address was unclear. Editing the field clears the flag.
  const deliveryAddress = page.getByRole("group", { name: "Stop 2: Delivery 1" }).getByLabel("Address");
  await expect(deliveryAddress).toHaveAccessibleDescription(/Unclear on the document/);
  await deliveryAddress.fill("5 Dock Road");
  await expect(page.getByText(/Unclear on the document/)).toHaveCount(0);

  await page.getByRole("button", { name: "Create load" }).click();
  await expect(page).toHaveURL(/\/loads\/\d+$/);
  await expect(page.getByRole("heading", { name: "Load FAKE-48213" })).toBeVisible();
  await expect(page.getByTestId("stop").first()).toContainText("Dec 1, 08:00 PST");
  await expect(page.getByTestId("document").first()).toContainText("tql-48213.pdf");

  // It's no longer an unfinished upload.
  await page.goto("/loads/new");
  await expect(page.getByTestId("unfinished-upload")).toHaveCount(0);
});

test("when reading fails, the dispatcher can retry or enter the load manually", async ({ page }) => {
  await registerDispatcher(page);
  await page.goto("/loads/new");
  await rateConDropZone(page).setInputFiles(pdf("fail.pdf")); // The fake reader fails on this name.

  await expect(page.getByText("Couldn't read the rate confirmation")).toBeVisible();
  await expect(page.getByText("The reading service could not be reached.")).toBeVisible();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Couldn't read the rate confirmation")).toBeVisible();

  await page.getByRole("button", { name: "Enter manually instead" }).click();
  await expect(page.getByLabel("Load number")).toHaveValue("");
  await fillMinimalLoad(page, "MANUAL-1");
  await page.getByRole("button", { name: "Create load" }).click();
  await expect(page.getByRole("heading", { name: "Load MANUAL-1" })).toBeVisible();
  await expect(page.getByTestId("document").first()).toContainText("fail.pdf");
});

test("a document that isn't a rate confirmation is reported", async ({ page }) => {
  await registerDispatcher(page);
  await page.goto("/loads/new");
  await rateConDropZone(page).setInputFiles(pdf("not-ratecon.pdf"));
  await expect(page.getByText("This doesn't look like a rate confirmation.")).toBeVisible();
});

test("unfinished rate confirmations can be resumed or discarded", async ({ page }) => {
  await registerDispatcher(page);
  for (const name of ["first.pdf", "second.pdf"]) {
    await page.goto("/loads/new");
    await rateConDropZone(page).setInputFiles(pdf(name));
    await expect(page).toHaveURL(/\/loads\/new\/review\/\d+$/);
  }

  await page.goto("/loads/new");
  const unfinished = page.getByTestId("unfinished-upload");
  await expect(unfinished).toHaveCount(2);
  await expect(unfinished.filter({ hasText: "second.pdf" })).toContainText("Ready to review");

  await unfinished.filter({ hasText: "first.pdf" }).getByRole("button", { name: "Discard" }).click();
  await confirmDialog(page).getByRole("button", { name: "Discard" }).click();
  await expect(unfinished).toHaveCount(1);

  await unfinished.getByRole("link", { name: "Resume" }).click();
  await expect(page).toHaveURL(/\/loads\/new\/review\/\d+$/);
  await expect(page.locator("iframe[title='Rate confirmation: second.pdf']")).toBeVisible();
  // The saved reading result is used; nothing is read again.
  await expect(page.getByLabel("Load number")).toHaveValue("FAKE-48213");
});

test("uploading the same file twice warns and offers the existing document", async ({ page }) => {
  await registerDispatcher(page);
  const file = pdf("same.pdf", "%PDF-1.4\n% always the same\n%%EOF\n");
  await page.goto("/loads/new");
  await rateConDropZone(page).setInputFiles(file);
  await expect(page).toHaveURL(/\/loads\/new\/review\/\d+$/);

  await page.goto("/loads/new");
  await rateConDropZone(page).setInputFiles(file);
  await expect(page.getByText("This file was already uploaded")).toBeVisible();
  await expect(page.getByRole("link", { name: "same.pdf" })).toBeVisible();
  await page.getByRole("button", { name: "Upload anyway" }).click();
  await expect(page).toHaveURL(/\/loads\/new\/review\/\d+$/);
});

test("a driver uploads a POD to their load and only sees their own documents", async ({ page, browser }) => {
  await registerDispatcher(page);
  const driver = await approvedDriver(browser, page, "Dee Driver");
  const truck = await (await page.request.post("/api/trucks", { data: { unit_number: "9" } })).json();
  const load = await (
    await page.request.post("/api/loads", {
      data: {
        load_number: "MINE-1",
        driver_id: driver.driverId,
        truck_id: truck.id,
        stops: [
          { stop_type: "pickup", address: "1 A St", city: "Fresno", state: "CA" },
          { stop_type: "delivery", address: "2 B St", city: "Dallas", state: "TX" },
        ],
      },
    })
  ).json();

  // The dispatcher has an organization-level W-9 the driver must not see.
  await page.goto("/documents");
  await page.getByRole("button", { name: "Upload" }).click();
  await dialog(page).getByLabel(/Choose a file/).setInputFiles(pdf("w9-2026.pdf"));
  await expect(page.getByText("w9-2026.pdf uploaded.")).toBeVisible();

  await driver.page.goto(`/loads/${load.id}`);
  await driver.page.getByRole("button", { name: "Upload" }).click();
  await dialog(driver.page).getByLabel("Type").click();
  await driver.page.getByRole("option", { name: "Proof of delivery (POD)" }).click();
  await dialog(driver.page).getByLabel(/Choose a file/).setInputFiles({
    name: "pod-photo.png",
    mimeType: "image/png",
    buffer: Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]),
  });
  await expect(driver.page.getByText("pod-photo.png uploaded.")).toBeVisible();
  const row = driver.page.getByTestId("document").filter({ hasText: "pod-photo.png" });
  await expect(row).toContainText("Proof of delivery (POD)");

  // The driver has no Documents page and can't open the W-9.
  await expect(driver.page.getByRole("link", { name: "Documents" })).toHaveCount(0);
  const w9 = (await (await page.request.get("/api/documents?doc_type=w9")).json()).items[0];
  expect((await driver.page.request.get(`/api/documents/${w9.id}`)).status()).toBe(404);

  // The dispatcher sees the driver's upload on the load.
  await page.goto(`/loads/${load.id}`);
  await expect(page.getByTestId("document").filter({ hasText: "pod-photo.png" })).toContainText("Dee Driver");
});

test("a dispatcher attaches a document to a truck and detaches it", async ({ page }) => {
  await registerDispatcher(page);
  await page.request.post("/api/trucks", { data: { unit_number: "77" } });
  await page.goto("/documents");
  await page.getByRole("button", { name: "Upload" }).click();
  await dialog(page).getByLabel(/Choose a file/).setInputFiles(pdf("insurance.pdf"));
  await expect(page.getByText("insurance.pdf uploaded.")).toBeVisible();

  await page.getByRole("button", { name: "Actions for insurance.pdf" }).click();
  await page.getByRole("menuitem", { name: "Manage" }).click();
  await dialog(page).getByLabel("Attach to").click();
  await page.getByRole("option", { name: "Truck" }).click();
  await dialog(page).getByLabel("Record").click();
  await page.getByRole("option", { name: "Unit 77" }).click();
  await dialog(page).getByRole("button", { name: "Attach" }).click();
  await expect(dialog(page).getByRole("button", { name: "Detach from Unit 77" })).toBeVisible();
  // Already-attached records aren't offered again.
  await dialog(page).getByLabel("Record").click();
  await expect(page.getByRole("option", { name: "Unit 77" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  // It shows up on the truck.
  await page.keyboard.press("Escape");
  await page.goto("/trucks");
  await page.getByRole("button", { name: "Actions for truck 77" }).click();
  await page.getByRole("menuitem", { name: "Documents" }).click();
  await expect(dialog(page).getByTestId("document")).toContainText("insurance.pdf");
  await page.keyboard.press("Escape");

  await page.goto("/documents");
  await page.getByRole("button", { name: "Actions for insurance.pdf" }).click();
  await page.getByRole("menuitem", { name: "Manage" }).click();
  await dialog(page).getByRole("button", { name: "Detach from Unit 77" }).click();
  await expect(dialog(page).getByText("organization-level document")).toBeVisible();
});

test("deleting a document hides it", async ({ page }) => {
  await registerDispatcher(page);
  await page.goto("/documents");
  await page.getByRole("button", { name: "Upload" }).click();
  await dialog(page).getByLabel(/Choose a file/).setInputFiles(pdf("mistake.pdf"));
  await expect(page.getByText("mistake.pdf uploaded.")).toBeVisible();

  await page.getByRole("button", { name: "Actions for mistake.pdf" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await confirmDialog(page).getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("No documents match.")).toBeVisible();
});

test("on a load, documents can be renamed or removed from the load, but not attached elsewhere", async ({ page }) => {
  await registerDispatcher(page);
  const load = await (
    await page.request.post("/api/loads", {
      data: {
        load_number: "BOL-LOAD",
        stops: [
          { stop_type: "pickup", address: "1 A St", city: "Fresno", state: "CA" },
          { stop_type: "delivery", address: "2 B St", city: "Dallas", state: "TX" },
        ],
      },
    })
  ).json();
  await page.goto(`/loads/${load.id}`);
  await page.getByRole("button", { name: "Upload" }).click();
  await dialog(page).getByLabel("Type").click();
  await page.getByRole("option", { name: "Bill of lading (BOL)" }).click();
  await dialog(page).getByLabel(/Choose a file/).setInputFiles(pdf("bol.pdf"));
  await expect(page.getByText("bol.pdf uploaded.")).toBeVisible();

  // Manage here: rename and type only; linking lives on the Documents page.
  await page.getByRole("button", { name: "Actions for bol.pdf" }).click();
  await page.getByRole("menuitem", { name: "Manage" }).click();
  await expect(dialog(page).getByText("Load BOL-LOAD")).toBeVisible();
  await expect(dialog(page).getByLabel("Attach to")).toHaveCount(0);
  await expect(dialog(page).getByLabel("Record")).toHaveCount(0);
  await expect(dialog(page).getByRole("button", { name: /Detach from/ })).toHaveCount(0);
  await expect(dialog(page).getByRole("link", { name: "Documents" })).toBeVisible();
  await page.keyboard.press("Escape");

  // Remove from this load keeps the document.
  await page.getByRole("button", { name: "Actions for bol.pdf" }).click();
  await page.getByRole("menuitem", { name: "Remove from load BOL-LOAD" }).click();
  await confirmDialog(page).getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText("No documents yet.", { exact: false })).toBeVisible();
  await page.goto("/documents");
  await expect(page.getByTestId("document").filter({ hasText: "bol.pdf" })).toBeVisible();
});
