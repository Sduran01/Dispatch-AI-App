import { expect, test, type Page } from "@playwright/test";

import { approvedDriver, registerDispatcher, unique } from "./helpers";

// Phone-sized screen: navigation is a menu, lists are cards, and no page scrolls sideways.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

const STOPS = [
  { stop_type: "pickup", facility_name: "Fresno Farms Cold Storage", address: "100 Main St", city: "Fresno", state: "CA" },
  { stop_type: "delivery", facility_name: "Dallas Distribution Center", address: "5 Dock Rd", city: "Dallas", state: "TX" },
];

async function expectNoSidewaysScroll(page: Page, url: string) {
  await page.goto(url);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `${url} is wider than the screen`).toBeLessThanOrEqual(0);
}

test("the menu replaces the header tabs and every page fits the screen", async ({ page, browser }) => {
  await registerDispatcher(page, "Alexandra Montgomery-Rodriguez");
  const driver = await approvedDriver(browser, page);
  await page.request.post("/api/trucks", { data: { unit_number: "4821", vin: "1FUJGLDR12LM12345" } });
  const loadNumber = unique("MOB");
  const load = await (
    await page.request.post("/api/loads", {
      data: { load_number: loadNumber, rate: "2450.50", stops: STOPS, broker: { name: "Total Quality Logistics", mc_number: "411443" } },
    })
  ).json();

  await page.goto("/loads");
  // No tabs in the header: they are in the menu.
  await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
  await page.getByRole("button", { name: "Open menu" }).click();
  const menu = page.getByRole("dialog");
  await expect(menu.getByRole("link", { name: "Trucks" })).toBeVisible();
  await menu.getByRole("link", { name: "Trucks" }).click();
  await expect(page).toHaveURL(/\/trucks$/);
  await expect(menu).toBeHidden();
  await expect(page.getByRole("list", { name: "Trucks" })).toContainText("Unit 4821");

  // Loads are cards, with assignment right on them.
  await page.goto("/loads");
  const card = page.getByTestId("load-card").filter({ hasText: loadNumber });
  await expect(card).toContainText("Fresno, CA");
  await expect(card).toContainText("$2,450.50");
  await expect(page.getByRole("table")).toBeHidden();
  await card.getByRole("button", { name: `Truck for load ${loadNumber}` }).click();
  await page.getByRole("option", { name: /Unit 4821/ }).click();
  await expect(card).toContainText("Unit 4821");

  for (const url of [
    "/loads",
    `/loads/${load.id}`,
    `/loads/${load.id}/edit`,
    "/loads/new",
    "/loads/new/manual",
    "/documents",
    "/drivers",
    "/trucks",
    "/join-requests",
    "/organization",
    "/settings",
    `/search?q=${loadNumber}`,
  ]) {
    await expectNoSidewaysScroll(page, url);
  }
  await driver.page.setViewportSize({ width: 390, height: 844 }); // Its own browser context.
  for (const url of ["/loads", "/me", "/documents", "/settings"]) {
    await expectNoSidewaysScroll(driver.page, url);
  }
});
