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
  await page.getByLabel("Service date").fill(serviceDate);
  await page.getByRole("tab", { name: "Passengers", exact: true }).click();
  const pool = page.getByRole("region", { name: "Unassigned passengers" });
  await expect(pool.getByLabel("Anne Rivers")).toBeVisible();
}

function runEditor(page: Page, n: number) {
  return page.getByRole("region", { name: `Run ${n}`, exact: true });
}

async function showRun(page: Page, n: number) {
  await page.getByRole("tab", { name: "Runs", exact: true }).click();
  const button = page.getByRole("button", { name: `Run ${n}`, exact: true });
  if (await button.getAttribute("aria-expanded") !== "true") await button.click();
  return runEditor(page, n);
}

test.beforeEach(() => test.skip(Boolean(process.env.BASE_URL), "Uses isolated local demo records."));

test("desktop pools bookings by dragging, splits passengers and reassigns a saved run", async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 950 });
  await openPlanner(page);
  const pool = page.getByRole("region", { name: "Unassigned passengers" });
  await expect(pool.getByLabel("Select booking PL-101")).toBeVisible();
  await expect(pool.getByLabel("Select booking PL-102")).toBeVisible();
  const passengers = page.getByRole("tab", { name: "Passengers", exact: true });
  const runs = page.getByRole("tab", { name: "Runs", exact: true });
  const save = page.getByRole("button", { name: "Save plan", exact: true });
  await passengers.focus();
  await page.keyboard.press("End");
  await expect(page.getByRole("tab", { name: "Orders", exact: true })).toBeFocused();
  await page.keyboard.press("Home");
  await expect(passengers).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(runs).toBeFocused();
  await expect(runs).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: "Add run", exact: true }).click();
  await expect(page.getByRole("button", { name: "Run 1", exact: true })).toBeFocused();
  const first = runEditor(page, 1);
  await first.getByLabel("Fleet vehicle").selectOption("v2");
  await passengers.click();
  const target = runEditor(page, 1);
  const grip = { sourcePosition: { x: 16, y: 12 }, steps: 12 };
  await pool.getByRole("listitem").filter({ hasText: "Anne Rivers" }).dragTo(target, grip);
  await pool.getByRole("listitem").filter({ hasText: "Sam Hill" }).dragTo(target, grip);
  await expect(pool.getByLabel("Lee Lake")).toBeVisible();
  await page.getByRole("button", { name: "Edit run 1", exact: true }).click();
  await expect(first.getByLabel("Fleet vehicle")).toHaveValue("v2");
  await expect(first).toContainText("2 occupied");
  await expect(first).toContainText("2 seats remaining");
  await expect(first).toContainText("PL-101");
  await expect(first).toContainText("PL-102");
  await save.click();
  await expect(page.getByText("Transport plan saved.")).toBeVisible();
  await page.reload();
  await page.getByLabel("Service date").fill(serviceDate);
  await showRun(page, 1);
  await expect(first).toContainText("2 occupied");
  await page.getByRole("button", { name: "Add run", exact: true }).click();
  const second = runEditor(page, 2);
  await second.getByLabel("Fleet vehicle").selectOption("v1");
  await showRun(page, 1);
  await first.getByRole("checkbox", { name: /Sam Hill/ }).check();
  await page.getByRole("button", { name: "Assign passengers", exact: true }).click();
  const assign = page.getByRole("dialog", { name: "Assign passengers" });
  const destination = assign.getByLabel("Move passengers to");
  const targetId = await destination.getByRole("option", { name: /^Run 2/ }).getAttribute("value");
  await destination.selectOption(targetId!);
  await assign.getByRole("button", { name: "Move selected", exact: true }).click();
  await showRun(page, 2);
  await expect(second.getByRole("checkbox", { name: /Sam Hill/ })).toBeVisible();
  await showRun(page, 1);
  await first.getByRole("button", { name: "Remove Anne Rivers from run" }).click();
  await passengers.click();
  await expect(pool.getByLabel("Anne Rivers")).toBeVisible();
  await showRun(page, 1);
  await first.getByRole("button", { name: "Remove run" }).click();
  await showRun(page, 1);
  await expect(first).toContainText("Sam Hill");
  await first.getByLabel("Driver name (optional)").fill("Mali W.");
  await save.click();
  await expect(page.getByText("Transport plan saved.")).toBeVisible();
  await page.screenshot({ path: info.outputPath("planning-desktop.png"), fullPage: true, animations: "disabled", style: "nextjs-portal { display:none!important; }" });
});

test("phone assigns selected passengers, creates a vehicle and resolves an overfull run", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openPlanner(page);
  const pool = page.getByRole("region", { name: "Unassigned passengers" });
  await pool.getByLabel("Select booking PL-101").check();
  await pool.getByLabel("Sam Hill").check();
  const action = page.getByRole("button", { name: "Assign passengers", exact: true });
  await action.click();
  const assignment = page.getByRole("dialog", { name: "Assign passengers" });
  await expect(assignment).toBeVisible();
  await assignment.getByRole("button", { name: "Add vehicle" }).click();
  await expect(page.getByLabel("License plate", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("License plate", { exact: true })).toBeHidden();
  await expect(assignment).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(assignment).not.toBeVisible();
  await expect(action).toBeFocused();
  await expect(pool.getByLabel("Sam Hill")).toBeChecked();
  await action.click();
  await assignment.getByLabel("Move passengers to").selectOption({ label: "New vehicle run" });
  await assignment.getByRole("button", { name: "Create run", exact: true }).click();
  const first = runEditor(page, 1);
  await expect(page.getByRole("button", { name: "Run 1", exact: true })).toBeFocused();
  await first.getByRole("button", { name: "Add vehicle" }).click();
  const editor = page.getByRole("dialog");
  await editor.getByLabel("License plate").fill("PLAN-2");
  await editor.getByLabel("Passenger seats").fill("2");
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect(first).toContainText("Over capacity by 1");
  await expect(first).toContainText("Add another vehicle run");
  const save = page.getByRole("button", { name: "Save plan", exact: true });
  await expect(save).toBeDisabled();
  await expect(save).toBeInViewport({ ratio: 1 });
  await first.getByRole("checkbox", { name: /Sam Hill/ }).check();
  await action.click();
  await assignment.getByLabel("Move passengers to").selectOption({ label: "New vehicle run" });
  await assignment.getByLabel("Fleet vehicle").selectOption("v2");
  await assignment.getByRole("button", { name: "Create run", exact: true }).click();
  await expect(runEditor(page, 2)).toContainText("1 occupied");
  await expect(runEditor(page, 2)).toContainText("3 seats remaining");
  await showRun(page, 1);
  await expect(first).toContainText("2 occupied");
  await expect(first).toContainText("0 seats remaining");
  await save.click();
  await expect(page.getByText("Transport plan saved.")).toBeVisible();
  await page.screenshot({ path: info.outputPath("planning-mobile.png"), fullPage: true, animations: "disabled", style: "nextjs-portal { display:none!important; }" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

for (const [device, width] of [["desktop", 1440], ["mobile", 390]] as const) {
  test(`${device} verifies compatible stops and edits a history-based suggestion before saving`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 950 });
    await openPlanner(page, true);
    const recommendations = page.getByRole("tab", { name: "Recommendations", exact: true });
    await page.goto("/admin/planning#planning-recommendations");
    await expect(recommendations).toHaveAttribute("aria-selected", "true");
    const panel = page.getByRole("region", { name: "Recommendations" });
    const options = panel.getByRole("list", { name: "Suggested runs" }).getByRole("button", { name: "Use suggestion" });
    await expect(options).toHaveCount(2);
    await expect(panel).toContainText("Eastern Transport");
    await expect(panel).toContainText("1 past trip");
    await expect(page.getByRole("button", { name: "Save plan" })).not.toBeVisible();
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
    await expect(page.getByRole("tab", { name: "Runs", exact: true })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("button", { name: "Run 1", exact: true })).toBeFocused();
    const run = page.getByRole("region", { name: "Run 1", exact: true });
    await expect(run.getByLabel("Fleet vehicle")).toHaveValue("v1");
    await expect(run).toContainText("3 occupied");
    expect(await page.evaluate(date => JSON.parse(localStorage.getItem("csrs-mvp-data")!).planningDays?.[date]?.runs ?? [], serviceDate)).toHaveLength(0);
    await run.getByLabel("Fleet vehicle").selectOption("v2");
    await page.getByRole("button", { name: "Save plan" }).click();
    await expect(page.getByText("Transport plan saved.")).toBeVisible();
    await page.reload();
    await page.getByLabel("Service date").fill(serviceDate);
    await showRun(page, 1);
    await expect(run.getByLabel("Fleet vehicle")).toHaveValue("v2");
    await recommendations.click();
    await panel.getByText("Manage verified routes").click();
    await panel.getByRole("button", { name: "Remove verified route Bang Na and Bang Na North" }).click();
    await expect(panel.getByRole("list", { name: "Verified routes" })).toHaveCount(0);
    await showRun(page, 1);
    await expect(run).toContainText("3 occupied");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}
