import { createHash } from "node:crypto";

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

  // The preview collapses so the form gets the full width, and comes back; edits stay.
  const preview = page.locator("iframe[title='Rate confirmation: tql-48213.pdf']");
  const form = page.getByLabel("Load number");
  const halfWidth = (await form.boundingBox())!.width;
  await page.getByRole("button", { name: "Hide preview" }).click();
  await expect(preview).toBeHidden();
  await expect.poll(async () => (await form.boundingBox())!.width).toBeGreaterThan(halfWidth * 1.5);
  await page.getByRole("button", { name: "Show preview" }).click();
  await expect(preview).toBeVisible();
  await expect(page.getByRole("button", { name: "Show preview" })).toHaveCount(0);
  await expect(deliveryAddress).toHaveValue("5 Dock Road");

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

  // On the load tab the driver can only detach their upload, not delete it.
  await row.getByRole("button", { name: "Actions for pod-photo.png" }).click();
  await expect(driver.page.getByRole("menuitem", { name: "Delete" })).toHaveCount(0);
  await expect(driver.page.getByRole("menuitem", { name: "Remove from load MINE-1" })).toBeVisible();
  await driver.page.keyboard.press("Escape");

  // The dispatcher sees the driver's upload on the load.
  await page.goto(`/loads/${load.id}`);
  await expect(page.getByTestId("document").filter({ hasText: "pod-photo.png" })).toContainText("Dee Driver");

  // The driver's Documents page lists only their documents, not the W-9.
  await driver.page.getByRole("link", { name: "Documents" }).click();
  await expect(driver.page.getByTestId("document").filter({ hasText: "pod-photo.png" })).toBeVisible();
  await expect(driver.page.getByTestId("document").filter({ hasText: "w9-2026.pdf" })).toHaveCount(0);
  await expect(driver.page.getByRole("button", { name: "Upload" })).toHaveCount(0);
  const w9 = (await (await page.request.get("/api/documents?doc_type=w9")).json()).items[0];
  expect((await driver.page.request.get(`/api/documents/${w9.id}`)).status()).toBe(404);

  // There they detach their own upload from the load with the tag, then delete it.
  const myRow = driver.page.getByTestId("document").filter({ hasText: "pod-photo.png" });
  await myRow.getByRole("button", { name: "Detach from Load MINE-1" }).click();
  await confirmDialog(driver.page).getByRole("button", { name: "Remove" }).click();
  await expect(myRow.getByTestId("link-tag")).toHaveCount(0);
  await myRow.getByRole("button", { name: "Actions for pod-photo.png" }).click();
  await driver.page.getByRole("menuitem", { name: "Delete" }).click();
  await confirmDialog(driver.page).getByRole("button", { name: "Delete" }).click();
  await expect(driver.page.getByTestId("document").filter({ hasText: "pod-photo.png" })).toHaveCount(0);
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

test("on the Documents page, a dispatcher chooses what an upload is attached to", async ({ page }) => {
  await registerDispatcher(page);
  await page.request.post("/api/trucks", { data: { unit_number: "12" } });
  await page.request.post("/api/trucks", { data: { unit_number: "34" } });
  await page.goto("/documents");
  await page.getByRole("button", { name: "Upload" }).click();
  await expect(dialog(page).getByText("Not attached to anything")).toBeVisible();

  // Choose two trucks, then change your mind about one.
  for (const unit of ["Unit 12", "Unit 34"]) {
    await dialog(page).getByLabel("Attach to").click();
    await page.getByRole("option", { name: "Truck" }).click();
    await dialog(page).getByLabel("Record").click();
    await page.getByRole("option", { name: unit }).click();
    await dialog(page).getByRole("button", { name: "Attach" }).click();
  }
  await expect(dialog(page).getByText("Not attached to anything")).toHaveCount(0);
  await dialog(page).getByRole("button", { name: "Detach from Unit 34" }).click();
  await expect(dialog(page).getByTestId("link-tag")).toHaveText(["Unit 12"]);

  await dialog(page).getByLabel(/Choose a file/).setInputFiles(pdf("registration.pdf"));
  await expect(page.getByText("registration.pdf uploaded and attached to Unit 12.")).toBeVisible();
  const row = page.getByTestId("document").filter({ hasText: "registration.pdf" });
  await expect(row.getByTestId("link-tag")).toHaveText(["Unit 12"]);

  // The next upload starts unattached again.
  await page.getByRole("button", { name: "Upload" }).click();
  await expect(dialog(page).getByText("Not attached to anything")).toBeVisible();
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

  // Tags show the type and where it's attached; no Delete on a load tab.
  const bolRow = page.getByTestId("document").filter({ hasText: "bol.pdf" });
  await expect(bolRow.getByText("Bill of lading (BOL)")).toBeVisible();
  await expect(bolRow.getByTestId("link-tag")).toHaveText("Load BOL-LOAD");
  await page.getByRole("button", { name: "Actions for bol.pdf" }).click();
  await expect(page.getByRole("menuitem", { name: "Delete" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  // Remove from this load keeps the document.
  await page.getByRole("button", { name: "Actions for bol.pdf" }).click();
  await page.getByRole("menuitem", { name: "Remove from load BOL-LOAD" }).click();
  await confirmDialog(page).getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText("No documents yet.", { exact: false })).toBeVisible();
  await page.goto("/documents");
  await expect(page.getByTestId("document").filter({ hasText: "bol.pdf" })).toBeVisible();
});

test("the Documents page filters by what documents are attached to", async ({ page }) => {
  await registerDispatcher(page);
  const truck = await (await page.request.post("/api/trucks", { data: { unit_number: "88" } })).json();
  for (const [name, target] of [
    ["truck-reg.pdf", { truck_id: truck.id }],
    ["loose-w9.pdf", null],
  ] as const) {
    const file = pdf(name);
    const started = await (
      await page.request.post("/api/documents/uploads", {
        data: {
          filename: name,
          mime_type: "application/pdf",
          size_bytes: file.buffer.length,
          sha256: createHash("sha256").update(file.buffer).digest("hex"),
        },
      })
    ).json();
    const form = new FormData();
    for (const [key, value] of Object.entries(started.fields as Record<string, string>)) form.append(key, value);
    form.append("file", new Blob([file.buffer], { type: "application/pdf" }), name);
    expect((await fetch(started.url, { method: "POST", body: form })).ok).toBeTruthy();
    await page.request.post("/api/documents", {
      data: { upload_token: started.upload_token, doc_type: "other", links: target ? [target] : [] },
    });
  }

  await page.goto("/documents");
  await expect(page.getByTestId("document")).toHaveCount(2);
  await page.getByLabel("Filter by what it's attached to").click();
  await page.getByRole("option", { name: "Attached to trucks" }).click();
  await expect(page.getByTestId("document")).toHaveCount(1);
  await expect(page.getByTestId("document")).toContainText("truck-reg.pdf");
  await expect(page.getByTestId("link-tag")).toHaveText("Unit 88");
  // Then one specific truck.
  await page.getByLabel("Filter by truck").click();
  await page.getByRole("option", { name: "Unit 88" }).click();
  await expect(page.getByTestId("document")).toHaveCount(1);

  await page.getByLabel("Filter by what it's attached to").click();
  await page.getByRole("option", { name: "Not attached" }).click();
  await expect(page.getByTestId("document")).toHaveCount(1);
  await expect(page.getByTestId("document")).toContainText("loose-w9.pdf");
});
