import { expect, test, type Page } from "@playwright/test";

import { approvedDriver, confirmDialog, registerDispatcher } from "./helpers";

const STOPS = [
  {
    stop_type: "pickup",
    address: "100 Main St",
    city: "Fresno",
    state: "CA",
    timezone: "America/Los_Angeles",
    window_start: "2026-12-01T16:00:00Z",
  },
  { stop_type: "delivery", address: "5 Dock Rd", city: "Dallas", state: "TX" },
];

async function createLoadViaApi(page: Page, fields: Record<string, unknown> = {}): Promise<number> {
  const response = await page.request.post("/api/loads", {
    data: { load_number: "API-1", stops: STOPS, ...fields },
  });
  expect(response.status()).toBe(201);
  return (await response.json()).id;
}

async function driverWithTruck(page: Page, name: string, unit: string) {
  const truck = await (await page.request.post("/api/trucks", { data: { unit_number: unit } })).json();
  const driver = await (
    await page.request.post("/api/drivers", { data: { full_name: name, current_truck_id: truck.id } })
  ).json();
  return { driverId: driver.id as number, truckId: truck.id as number };
}

test("a dispatcher enters a load in facility local time, assigns it, and moves it along", async ({ page }) => {
  await registerDispatcher(page);
  const { driverId, truckId } = await driverWithTruck(page, "Alex Driver", "7");
  await createLoadViaApi(page, { load_number: "EARLIER", driver_id: driverId, truck_id: truckId });

  await page.goto("/loads");
  await page.getByRole("link", { name: "New load" }).click();
  await page.getByRole("link", { name: "Enter load details" }).click();
  await expect(page).toHaveURL(/\/loads\/new\/manual$/);
  await page.getByLabel("Load number").fill("LD-1001");
  await page.getByLabel("Rate (USD, optional)").fill("2450.50");
  await page.getByLabel("Broker name").fill("TQL");
  await page.getByLabel("MC number").fill("411443");

  const pickup = page.getByRole("group", { name: "Stop 1: Pickup 1" });
  await pickup.getByLabel("Address").fill("100 Main St");
  await pickup.getByLabel("City").fill("Fresno");
  await pickup.getByLabel("State").fill("ca");
  await expect(pickup.getByLabel("Time zone")).toContainText("America/Los_Angeles"); // From the state.
  await pickup.getByLabel("Pickup appointment").fill("2026-12-01T08:00");

  const delivery = page.getByRole("group", { name: "Stop 2: Delivery 1" });
  await delivery.getByLabel("Address").fill("5 Dock Rd");
  await delivery.getByLabel("City").fill("Dallas");
  await delivery.getByLabel("State").fill("TX");
  await delivery.getByLabel("Delivery appointment").fill("2026-12-03T14:30");

  await page.getByLabel("Driver", { exact: true }).click();
  await page.getByRole("option", { name: "Alex Driver" }).click();
  await expect(page.getByLabel("Truck")).toContainText("Unit 7"); // The driver's current truck.
  await expect(page.getByText("Alex Driver already has 1 active load: EARLIER.")).toBeVisible();

  await page.getByRole("button", { name: "Create load" }).click();
  await expect(page).toHaveURL(/\/loads\/\d+$/);
  await expect(page.getByRole("heading", { name: "Load LD-1001" })).toBeVisible();
  const stops = page.getByTestId("stop");
  await expect(stops.nth(0)).toContainText("Dec 1, 08:00 PST");
  await expect(stops.nth(1)).toContainText("Dec 3, 14:30 CST");
  await expect(page.getByText("$2,450.50")).toBeVisible();

  // Stored as UTC: 08:00 in Los Angeles is 16:00Z.
  const id = page.url().split("/").pop();
  const stored = await (await page.request.get(`/api/loads/${id}`)).json();
  expect(stored.stops[0].window_start).toBe("2026-12-01T16:00:00Z");
  expect(stored.stops[1].timezone).toBe("America/Chicago");

  await page.getByRole("button", { name: "Mark dispatched" }).click();
  await expect(page.getByText("Load LD-1001 is now dispatched.")).toBeVisible();
  await page.getByRole("button", { name: "Mark in transit" }).click();
  await expect(page.getByText("Load LD-1001 is now in transit.")).toBeVisible();

  await page.goto("/loads");
  const row = page.getByRole("row", { name: /LD-1001/ });
  await expect(row).toContainText("In transit");
  await expect(row).toContainText("Fresno, CA");
  await expect(row).toContainText("$2,450.50");
});

test("the form warns, without blocking, when the truck is busy or another driver's usual truck", async ({ page }) => {
  await registerDispatcher(page);
  const { driverId, truckId } = await driverWithTruck(page, "Alex Driver", "7");
  await createLoadViaApi(page, { load_number: "L-4821", driver_id: driverId, truck_id: truckId });
  await page.request.post("/api/drivers", { data: { full_name: "Bo Free" } });

  await page.goto("/loads/new/manual");
  await page.getByLabel("Load number").fill("SWAP-1");
  const pickup = page.getByRole("group", { name: "Stop 1: Pickup 1" });
  await pickup.getByLabel("Address").fill("100 Main St");
  await pickup.getByLabel("City").fill("Fresno");
  await pickup.getByLabel("State").fill("CA");
  const delivery = page.getByRole("group", { name: "Stop 2: Delivery 1" });
  await delivery.getByLabel("Address").fill("5 Dock Rd");
  await delivery.getByLabel("City").fill("Dallas");
  await delivery.getByLabel("State").fill("TX");

  await page.getByLabel("Driver", { exact: true }).click();
  await page.getByRole("option", { name: "Bo Free" }).click();
  await expect(page.getByText("Truck already in use")).toHaveCount(0);
  await page.getByLabel("Truck").click();
  await page.getByRole("option", { name: "Unit 7" }).click();
  await expect(page.getByText("Unit 7 is already on load L-4821 (Alex Driver).")).toBeVisible();
  await expect(page.getByText("Unit 7 is Alex Driver's usual truck.")).toBeVisible();

  // A warning, not a block.
  await page.getByRole("button", { name: "Create load" }).click();
  await expect(page.getByRole("heading", { name: "Load SWAP-1" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Driver", exact: true })).toHaveText("Bo Free");
  await expect(page.getByRole("button", { name: "Truck", exact: true })).toHaveText("Unit 7");
});

test("a dispatcher assigns a driver in place from the load page, sees who is free, and can undo", async ({ page }) => {
  await registerDispatcher(page);
  const { driverId, truckId } = await driverWithTruck(page, "Alex Driver", "7");
  await createLoadViaApi(page, { load_number: "EARLIER", driver_id: driverId, truck_id: truckId });
  await page.request.post("/api/drivers", { data: { full_name: "Bo Free" } });
  const id = await createLoadViaApi(page, { load_number: "NEXT-1" });
  await page.goto(`/loads/${id}`);

  // Unassigned: the next step is assigning, not a dispatch that would fail.
  await expect(page.getByRole("button", { name: "Mark dispatched" })).toHaveCount(0);
  await page.getByRole("button", { name: "Assign driver" }).click();
  const options = page.getByRole("option");
  await expect(options.filter({ hasText: "Bo Free" })).toContainText("Free");
  await expect(options.filter({ hasText: "Alex Driver" })).toContainText("Unit 7");
  await expect(options.filter({ hasText: "Alex Driver" })).toContainText("1 active");
  await page.getByRole("combobox", { name: "Choose a driver" }).fill("alex");
  await expect(options).toHaveCount(1);
  await page.keyboard.press("Enter");

  // One pick: the driver and their truck.
  await expect(page.getByText("Load NEXT-1 assigned to Alex Driver · Unit 7.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Driver", exact: true })).toHaveText("Alex Driver");
  await expect(page.getByRole("button", { name: "Truck", exact: true })).toHaveText("Unit 7");
  await expect(page.getByRole("button", { name: "Mark dispatched" })).toBeVisible();

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("Load NEXT-1 assignment restored.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Driver", exact: true })).toHaveText("Assign driver");
  await expect(page.getByRole("button", { name: "Assign driver" })).toBeVisible();
});

test("a dispatcher assigns a driver and a truck from the loads list", async ({ page }) => {
  await registerDispatcher(page);
  await page.request.post("/api/trucks", { data: { unit_number: "9" } });
  await page.request.post("/api/drivers", { data: { full_name: "Bo Free" } });
  await createLoadViaApi(page, { load_number: "LIST-1" });
  await page.goto("/loads");

  await page.getByRole("button", { name: "Driver for load LIST-1" }).click();
  await page.getByRole("option", { name: /Bo Free/ }).click();
  // Bo has no truck yet, so the truck comes next.
  await expect(page.getByText("Load LIST-1 assigned to Bo Free. Choose a truck next.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Driver for load LIST-1" })).toHaveText("Bo Free");

  await page.getByRole("button", { name: "Truck for load LIST-1" }).click();
  await page.getByRole("option", { name: /Unit 9/ }).click();
  await expect(page.getByText("Load LIST-1 assigned to Unit 9.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Truck for load LIST-1" })).toHaveText("Unit 9");

  // Unassigning is offered while the load is booked.
  await page.getByRole("button", { name: "Driver for load LIST-1" }).click();
  await page.getByRole("button", { name: "Unassign driver" }).click();
  await expect(page.getByRole("button", { name: "Driver for load LIST-1" })).toHaveText("Assign");
});

test("the form warns about a likely duplicate load number", async ({ page }) => {
  await registerDispatcher(page);
  await createLoadViaApi(page, { load_number: "DUP-1", broker: { name: "TQL", mc_number: "411443" } });

  await page.goto("/loads/new/manual");
  await page.getByLabel("Broker name").fill("TQL");
  await page.getByLabel("MC number").fill("411443");
  await page.getByLabel("Load number").fill("DUP-1");
  await page.getByLabel("Rate (USD, optional)").click(); // Leave the load number field.
  await expect(page.getByText("Possible duplicate load")).toBeVisible();
  // Matched by MC number; the message names the broker as stored (brokers are shared, so an
  // earlier load may have created it under its full name).
  await expect(page.getByText(/^You already have load DUP-1 from .+\.$/)).toBeVisible();
});

test("a driver sees their loads without the rate and cannot change them", async ({ page, browser }) => {
  await registerDispatcher(page);
  const driver = await approvedDriver(browser, page, "Dee Driver");
  const truck = await (await page.request.post("/api/trucks", { data: { unit_number: "9" } })).json();
  const id = await createLoadViaApi(page, {
    load_number: "MINE-1",
    rate: "3100",
    driver_id: driver.driverId,
    truck_id: truck.id,
  });
  await createLoadViaApi(page, { load_number: "NOT-MINE" });

  await driver.page.goto("/loads");
  await expect(driver.page.getByRole("heading", { name: "My loads" })).toBeVisible();
  await expect(driver.page.getByRole("row", { name: /MINE-1/ })).toBeVisible();
  await expect(driver.page.getByRole("row", { name: /NOT-MINE/ })).toHaveCount(0);
  await expect(driver.page.getByRole("columnheader", { name: "Rate" })).toHaveCount(0);
  await expect(driver.page.getByRole("link", { name: "New load" })).toHaveCount(0);

  await driver.page.getByRole("link", { name: "MINE-1" }).click();
  await expect(driver.page).toHaveURL(new RegExp(`/loads/${id}$`));
  await expect(driver.page.getByTestId("stop").first()).toContainText("Fresno");
  await expect(driver.page.getByText("$3,100.00")).toHaveCount(0);
  await expect(driver.page.getByRole("button", { name: /Mark|Edit|More/ })).toHaveCount(0);
});

test("a booked load entered by mistake can be deleted", async ({ page }) => {
  await registerDispatcher(page);
  const id = await createLoadViaApi(page, { load_number: "OOPS-1" });
  await page.goto(`/loads/${id}`);
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Delete load" }).click();
  await confirmDialog(page).getByRole("button", { name: "Delete" }).click();
  await expect(page).toHaveURL(/\/loads$/);
  await expect(page.getByText("Load OOPS-1 deleted.")).toBeVisible();
  await expect(page.getByRole("row", { name: /OOPS-1/ })).toHaveCount(0);
});

test("stops are color-coded by type, toggle between types, and new pickups go after the last pickup", async ({
  page,
}) => {
  await registerDispatcher(page);
  await page.goto("/loads/new/manual");
  await expect(page.getByRole("group", { name: "Stop 1: Pickup 1" })).toHaveAttribute("data-stop-type", "pickup");
  await expect(page.getByRole("group", { name: "Stop 2: Delivery 1" })).toHaveAttribute("data-stop-type", "delivery");

  await page.getByRole("button", { name: "Add delivery" }).click();
  await page.getByRole("button", { name: "Add pickup" }).click();
  // The new pickup is inserted after the existing pickup, before the deliveries.
  await expect(page.getByRole("group", { name: "Stop 2: Pickup 2" })).toBeVisible();
  await expect(page.getByRole("group", { name: "Stop 3: Delivery 1" })).toBeVisible();
  await expect(page.getByRole("group", { name: "Stop 4: Delivery 2" })).toBeVisible();

  await page.getByRole("radiogroup", { name: "Stop 4: Delivery 2 type" }).getByRole("radio", { name: "Pickup" }).click();
  await expect(page.getByRole("group", { name: "Stop 4: Pickup 3" })).toHaveAttribute("data-stop-type", "pickup");
  await expect(page.getByRole("group", { name: "Stop 4: Pickup 3" }).getByLabel("Shipper (optional)")).toBeVisible();
});

test("a load can be saved without a broker, and the broker added later", async ({ page }) => {
  await registerDispatcher(page);
  await page.goto("/loads/new/manual");
  await page.getByLabel("Load number").fill("NO-BROKER-1");
  await page.getByLabel("Broker name").fill("Someone Unsure");
  await expect(page.getByTestId("broker-not-linked")).toBeVisible();
  const pickup = page.getByRole("group", { name: "Stop 1: Pickup 1" });
  await pickup.getByLabel("Address").fill("1 A St");
  await pickup.getByLabel("City").fill("Fresno");
  await pickup.getByLabel("State").fill("CA");
  const delivery = page.getByRole("group", { name: "Stop 2: Delivery 1" });
  await delivery.getByLabel("Address").fill("2 B St");
  await delivery.getByLabel("City").fill("Dallas");
  await delivery.getByLabel("State").fill("TX");
  await page.getByRole("button", { name: "Create load" }).click();

  await expect(page.getByRole("heading", { name: "Load NO-BROKER-1" })).toBeVisible();
  await page.getByRole("link", { name: "Add one" }).click();
  await page.getByLabel("Broker name").fill("Coyote Logistics");
  await page.getByLabel("DOT number").fill("2242");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { name: "Load NO-BROKER-1" })).toBeVisible();
  await expect(page.getByText("DOT 2242")).toBeVisible();
});
