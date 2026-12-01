import { expect, test, type Page } from "@playwright/test";

import { approvedDriver, dialog, registerDispatcher, unique } from "./helpers";

const STOPS = [
  { stop_type: "pickup", address: "100 Main St", city: "Fresno", state: "CA" },
  { stop_type: "delivery", address: "5 Dock Rd", city: "Dallas", state: "TX" },
];

async function createLoad(page: Page, loadNumber: string, fields: Record<string, unknown> = {}) {
  const response = await page.request.post("/api/loads", { data: { load_number: loadNumber, stops: STOPS, ...fields } });
  expect(response.status()).toBe(201);
  return (await response.json()).id as number;
}

function panel(page: Page) {
  return page.getByRole("dialog", { name: "Search" });
}

test("the header search finds records as you type and opens them", async ({ page }) => {
  await registerDispatcher(page);
  const loadNumber = unique("SR");
  const loadId = await createLoad(page, loadNumber);
  const truck = await (await page.request.post("/api/trucks", { data: { unit_number: "88" } })).json();
  await page.request.post("/api/drivers", {
    data: { full_name: "Rosa Quintero", phone: "(559) 555-0177", current_truck_id: truck.id },
  });
  await page.goto("/loads");
  await expect(page.getByRole("heading", { name: "Loads" })).toBeVisible();

  // Ctrl+K opens the panel from anywhere; Enter shows all results, like a web search.
  await page.keyboard.press("ControlOrMeta+k");
  await panel(page).getByRole("combobox", { name: "Search" }).fill("fresno");
  await expect(panel(page).getByRole("group", { name: "Loads" }).locator("mark")).toHaveText(["Fresno"]);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/search\?q=fresno$/);
  await expect(page.getByRole("region", { name: "Loads" })).toContainText(loadNumber);

  // Arrow keys choose a result, and Enter opens it.
  await page.keyboard.press("ControlOrMeta+k");
  await panel(page).getByRole("combobox", { name: "Search" }).fill(loadNumber);
  const loads = panel(page).getByRole("group", { name: "Loads" });
  await expect(loads.getByRole("option")).toHaveCount(1);
  await expect(loads.getByRole("option")).toContainText("Fresno, CA → Dallas, TX");
  await page.keyboard.press("ArrowDown");
  await expect(loads.getByRole("option")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/loads/${loadId}$`));
  await expect(panel(page)).toHaveCount(0);

  // A driver result opens their details on the Drivers page.
  await page.getByRole("button", { name: "Search" }).first().click();
  const box = panel(page).getByRole("combobox", { name: "Search" });
  await box.fill("rosa");
  const driverOption = panel(page).getByRole("group", { name: "Drivers" }).getByRole("option");
  await expect(driverOption).toContainText("Rosa Quintero");
  await expect(driverOption).toContainText("Unit 88");
  await driverOption.click();
  await expect(page).toHaveURL(/\/drivers$/);
  await expect(dialog(page).getByRole("heading", { name: "Edit Rosa Quintero" })).toBeVisible();
});

test("documents are found by the words in them, and See all opens the results page", async ({ page }) => {
  await registerDispatcher(page);
  await page.goto("/documents");
  await page.getByRole("button", { name: "Upload" }).click();
  // Not a readable PDF: the fake transcriber reads it as a signed proof of delivery.
  await dialog(page).getByLabel(/Choose a file/).setInputFiles({
    name: "scan-0412.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(`%PDF-1.4\n% scan ${Date.now()}\n%%EOF\n`),
  });
  await expect(page.getByText("scan-0412.pdf uploaded.")).toBeVisible();
  // Indexing runs in the background after the upload.
  await expect
    .poll(async () => (await (await page.request.get("/api/search?q=receiver")).json()).documents.items.length)
    .toBe(1);

  await page.keyboard.press("ControlOrMeta+k");
  await panel(page).getByRole("combobox", { name: "Search" }).fill("signed receiver");
  const option = panel(page).getByRole("group", { name: "Documents" }).getByRole("option");
  await expect(option).toContainText("scan-0412.pdf");
  await expect(option.locator("mark")).toHaveText(["Received", "Signed", "Receiver"]) // Stemmed: receive(d|r).;

  await panel(page).getByRole("button", { name: /See all results/ }).click();
  await expect(page).toHaveURL(/\/search\?q=signed\+receiver|\/search\?q=signed%20receiver/);
  await expect(page.getByRole("heading", { name: "Documents" })).toBeVisible();
  await expect(page.getByText("Page 1 ·")).toBeVisible();

  // A document result opens the document itself.
  await page.getByRole("button", { name: /scan-0412\.pdf/ }).click();
  await expect(dialog(page).getByRole("heading", { name: "scan-0412.pdf" })).toBeVisible();
  await page.keyboard.press("Escape");

  // Typing on the results page updates the results and the URL.
  await page.getByRole("searchbox", { name: "Search" }).fill("no such thing anywhere");
  await expect(page.getByText(/No results for/)).toBeVisible();
  await expect(page).toHaveURL(/q=no(\+|%20)such/);
});

test("a driver only finds their own loads", async ({ page, browser }) => {
  await registerDispatcher(page);
  const driver = await approvedDriver(browser, page);
  const mine = unique("MINE");
  await createLoad(page, mine, { driver_id: driver.driverId });
  await createLoad(page, unique("OTHER"));

  await driver.page.goto("/search?q=Fresno");
  const loads = driver.page.getByRole("region", { name: "Loads" });
  await expect(loads.getByRole("link")).toHaveCount(1);
  await expect(loads.getByRole("link")).toContainText(mine);
  await expect(driver.page.getByRole("region", { name: "Drivers" })).toHaveCount(0);
});
