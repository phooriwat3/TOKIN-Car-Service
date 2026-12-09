import { expect, test, type Page } from "@playwright/test";
import type { AppData } from "../lib/types";

const serviceDate = "2031-06-20";

async function openPlanner(page: Page, withHistory = false) {
  await page.goto("/admin/login");
  await page.getByRole("button", { name: "Continue as administrator" }).click();
  await expect(page).toHaveURL(/\/admin\/bookings$/);
  await page.evaluate(({ date, withHistory }) => {
    const data: AppData = JSON.parse(localStorage.getItem("csrs-mvp-data")!);
    const template = data.bookings.find(booking => booking.id === "b2")!;
    data.bookings.push(...[["PL-101", "Anne Rivers", "Lee Lake"], ["PL-102", "Sam Hill"]].map(([reference, ...names]) => ({
      ...template, id: reference, bookingNo: reference, usingDate: date, requesterName: names[0], passengerList: names,
      numPassengers: names.length, pickupLocation: "TOKIN Main Office", destination: withHistory && reference === "PL-102" ? "Bang Na North" : "Bang Na",
      startTime: "08:00", endTime: "09:00",
    })));
    if (withHistory) {
      const van = data.vehicles.find(v => v.id === "v1")!;
      van.providerId = "eastern";
      data.serviceProviders = [...(data.serviceProviders ?? []), { id: "eastern", companyName: "Eastern Transport", contactNumber: null, active: true }];
      data.bookings.push({ ...template, id: "previous-trip", status: "completed", usingDate: "2020-01-02",
        pickupLocation: "TOKIN Main Office", destination: "Bang Na", assignment: { assignedAt: "2020-01-02", accepted: true,
          manualTransportUnits: [{ unitId: "trip", vehicleId: van.id, licensePlate: van.licensePlate, brand: van.brand, vehicleType: van.type,
            driverName: "", driverPhone: "", employeeIds: ["passenger:0"] }] } });
    }
    localStorage.setItem("csrs-mvp-data", JSON.stringify(data));
  }, { date: serviceDate, withHistory });
  await page.goto("/admin/planning");
  await expect(page.getByRole("region", { name: "Vehicle runs" })).toBeVisible();
  await page.getByLabel("Service date").fill(serviceDate);
  await expect(page.getByText("3 unassigned · 0 planned")).toBeVisible();
}

test.beforeEach(() => test.skip(Boolean(process.env.BASE_URL), "Uses isolated local demo records."));

test("desktop pools bookings by dragging, splits passengers and reassigns a saved run", async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 950 });
  await openPlanner(page);
  const pool = page.getByRole("region", { name: "Unassigned passengers" });
  const morningGroup = pool.getByRole("region", { name: "Bang Na departures 08:00" });
  await expect(morningGroup.getByLabel("Select booking PL-101")).toBeVisible();
  await expect(morningGroup.getByLabel("Select booking PL-102")).toBeVisible();
  await page.getByRole("button", { name: "Add run", exact: true }).click();
  const run = page.getByRole("region", { name: "Run 1", exact: true });
  await run.getByLabel("Fleet vehicle").selectOption("v2");
  const grip = { sourcePosition: { x: 16, y: 12 }, steps: 12 };
  const runHeading = run.getByRole("heading", { name: "Run 1" });
  await pool.getByRole("listitem").filter({ hasText: "Anne Rivers" }).dragTo(runHeading, grip);
  await expect(run.getByRole("checkbox", { name: /Anne Rivers/ })).toBeVisible();
  await pool.getByRole("listitem").filter({ hasText: "Sam Hill" }).dragTo(runHeading, grip);
  await expect(run).toContainText("2 occupied · 2 seats remaining");
  await expect(run).toContainText("PL-101");
  await expect(run).toContainText("PL-102");
  await expect(pool.getByLabel("Lee Lake")).toBeVisible();
  await page.getByRole("button", { name: "Save plan" }).click();
  await expect(page.getByText("Transport plan saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("region", { name: "Vehicle runs" })).toBeVisible();
  await page.getByLabel("Service date").fill(serviceDate);
  await expect(run).toContainText("2 occupied · 2 seats remaining");
  await page.getByRole("button", { name: "Add run", exact: true }).click();
  const second = page.getByRole("region", { name: "Run 2", exact: true });
  await second.getByLabel("Fleet vehicle").selectOption("v1");
  await run.getByRole("listitem").filter({ hasText: "Sam Hill" }).dragTo(second.getByRole("heading", { name: "Run 2" }), grip);
  await expect(second).toContainText("Sam Hill");
  await run.getByRole("button", { name: "Remove Anne Rivers from run" }).click();
  await expect(pool.getByLabel("Anne Rivers")).toBeVisible();
  await run.getByRole("button", { name: "Remove run" }).click();
  await expect(run).toContainText("Sam Hill");
  await run.getByLabel("Driver name (optional)").fill("Mali W.");
  await page.getByRole("button", { name: "Save plan" }).click();
  await expect(page.getByText("Transport plan saved.")).toBeVisible();
  await page.screenshot({ path: info.outputPath("planning-desktop.png"), fullPage: true, animations: "disabled", style: "nextjs-portal { display:none!important; }" });
});

test("phone multi-selects passengers, creates an additional vehicle and resolves a full run", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openPlanner(page);
  const pool = page.getByRole("region", { name: "Unassigned passengers" });
  await pool.getByLabel("Select booking PL-101").check();
  await pool.getByLabel("Sam Hill").check();
  await page.getByRole("button", { name: "New run with selected" }).click();
  const run = page.getByRole("region", { name: "Run 1", exact: true });
  await run.getByRole("button", { name: "Add vehicle" }).click();
  const editor = page.getByRole("dialog");
  await editor.getByLabel("License plate").fill("PLAN-2");
  await editor.getByLabel("Passenger seats").fill("2");
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect(run).toContainText("Over capacity by 1. Add another vehicle run");
  await expect(page.getByRole("button", { name: "Save plan" })).toBeDisabled();
  await run.getByRole("checkbox", { name: /Sam Hill/ }).check();
  await page.getByRole("button", { name: "New run with selected" }).click();
  const second = page.getByRole("region", { name: "Run 2", exact: true });
  await second.getByLabel("Fleet vehicle").selectOption("v2");
  await expect(run).toContainText("2 occupied · 0 seats remaining");
  await expect(second).toContainText("1 occupied · 3 seats remaining");
  await page.getByRole("button", { name: "Save plan" }).click();
  await expect(page.getByText("Transport plan saved.")).toBeVisible();
  await page.screenshot({ path: info.outputPath("planning-mobile.png"), fullPage: true, animations: "disabled", style: "nextjs-portal { display:none!important; }" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

for (const [device, width] of [["desktop", 1440], ["mobile", 390]] as const) {
  test(`${device} verifies compatible stops and edits a history-based suggestion before saving`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 950 });
    await openPlanner(page, true);
    const panel = page.getByRole("region", { name: "Recommendations" });
    const options = panel.getByRole("list", { name: "Suggested runs" }).getByRole("button", { name: "Use suggestion" });
    await expect(options).toHaveCount(2);
    await expect(panel).toContainText("Eastern Transport");
    await expect(panel).toContainText("1 past trip");
    await expect(page.getByRole("button", { name: "Save plan" })).toBeDisabled();
    await panel.getByText("Manage verified routes").click();
    await panel.getByLabel("Shared pickup").fill("TOKIN Main Office");
    await panel.getByLabel("First destination").fill("Bang Na");
    await panel.getByLabel("Second destination").fill("Bang Na North");
    await panel.getByRole("button", { name: "Verify route" }).click();
    await expect(options).toHaveCount(1);
    await expect(panel).toContainText("Verified compatible stops");
    await panel.getByText("Manage verified routes").click();
    await panel.getByText("3 passengers", { exact: true }).click();
    await expect(panel).toContainText("Anne Rivers");
    await expect(panel).toContainText("Sam Hill");
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.screenshot({ path: info.outputPath("recommendations-" + device + ".png"), fullPage: true,
      animations: "disabled", style: "nextjs-portal { display:none!important; }" });
    await options.click();
    const run = page.getByRole("region", { name: "Run 1", exact: true });
    await expect(run.getByLabel("Fleet vehicle")).toHaveValue("v1");
    await expect(run).toContainText("3 occupied");
    expect(await page.evaluate(date => JSON.parse(localStorage.getItem("csrs-mvp-data")!).planningDays?.[date]?.runs ?? [], serviceDate)).toHaveLength(0);
    await run.getByLabel("Fleet vehicle").selectOption("v2");
    await page.getByRole("button", { name: "Save plan" }).click();
    await expect(page.getByText("Transport plan saved.")).toBeVisible();
    await page.reload();
    await expect(page.getByRole("region", { name: "Vehicle runs" })).toBeVisible();
    await page.getByLabel("Service date").fill(serviceDate);
    await expect(run.getByLabel("Fleet vehicle")).toHaveValue("v2");
    await panel.getByText("Manage verified routes").click();
    await panel.getByRole("button", { name: "Remove verified route Bang Na and Bang Na North" }).click();
    await expect(panel.getByRole("list", { name: "Verified routes" })).toHaveCount(0);
    await expect(run).toContainText("3 occupied");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}
