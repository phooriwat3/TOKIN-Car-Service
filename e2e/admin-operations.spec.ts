import { expect, test } from "@playwright/test";
import { getBangkokDateString } from "../lib/date-format";

test("GA can check a booking's service day while retaining an unfinished assignment", async ({ page }) => {
  test.skip(Boolean(process.env.BASE_URL), "Use the local demo fleet.");
  await page.goto("/admin/login");
  await page.getByRole("button", { name: "Continue as administrator" }).click();
  const row = page.getByRole("row").filter({ hasText: "CSR-2026-000100" });
  const [serviceDate] = (await row.innerText()).match(/\d{4}-\d{2}-\d{2}/) ?? [];
  await row.getByRole("link", { name: "CSR-2026-000100" }).click();
  const plate = page.getByPlaceholder("License plate or temporary vehicle ID").first();
  await plate.fill("Draft vehicle");
  const [schedule] = await Promise.all([
    page.waitForEvent("popup"),
    page.getByRole("link", { name: /Check day schedule/ }).click(),
  ]);
  await expect(schedule.getByLabel("Schedule date", { exact: true })).toHaveValue(serviceDate);
  await schedule.close();
  await expect(plate).toHaveValue("Draft vehicle");
  await page.goto("/admin/calendar?date=2026-02-31");
  await expect(page.getByLabel("Schedule date", { exact: true })).toHaveValue(getBangkokDateString());
});

test("keeps GA work in Bookings and Schedule and isolates advanced tools", async ({ page }) => {
  test.skip(Boolean(process.env.BASE_URL), "The local demo supplies the GA role.");

  await page.goto("/admin/login");
  await page.getByRole("button", { name: "Continue as administrator" }).click();
  await expect(page).toHaveURL(/\/admin\/bookings$/);
  const navigation = page.getByRole("navigation", { name: "Workspace navigation" });
  await expect(navigation.getByRole("link")).toHaveText(["Bookings", "Transport Planning", "Schedule", "Vehicles", "Service Providers", /^Notifications/]);
  await expect(page).toHaveURL(/\/admin\/bookings$/);
  await expect(page.getByRole("heading", { name: "Bookings", exact: true })).toBeVisible();
  await expect(page.getByText(/urgent requests|priority requests/i)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Delete all bookings" })).toHaveCount(0);
  await navigation.getByRole("link", { name: "Schedule" }).click();
  await expect(page.getByRole("list", { name: "Availability on the selected date" })).toBeVisible();
  const vehicleFilter = page.getByRole("combobox", { name: "Resource", exact: true });
  const [plate] = await vehicleFilter.selectOption({ index: 2 });
  await expect(page.getByRole("region", { name: "Vehicles", exact: true }).getByRole("listitem")).toHaveCount(1);
  const scheduleDate = page.getByLabel("Schedule date", { exact: true });
  const originalDate = await scheduleDate.inputValue();
  await page.getByRole("button", { name: "Week calendar" }).click();
  await expect(vehicleFilter).toHaveValue(plate);
  await page.getByRole("button", { name: "Next week" }).click();
  await page.getByRole("button", { name: "Day timeline" }).click();
  await expect(scheduleDate).not.toHaveValue(originalDate);
  await page.getByRole("button", { name: "Today", exact: true }).click();
  await expect(scheduleDate).toHaveValue(originalDate);
  await scheduleDate.fill("2025-01-15");
  await expect(page.locator("time")).toHaveCount(0);
  await page.getByRole("button", { name: "Today", exact: true }).click();
  await expect(page.locator("time")).toContainText("Now");
  await vehicleFilter.selectOption("drivers");
  await expect(page.getByRole("region", { name: "Drivers", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Daily transport setup" }).click();
  await expect(navigation.getByRole("link", { name: "Schedule" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("button", { name: "Remove all legacy records" })).toHaveCount(0);
  await page.getByRole("link", { name: "Open approved bookings" }).click();
  await expect(page.getByLabel("Workflow stage")).toHaveValue("ready_to_plan");
  await page.goto("/admin/advanced");
  await expect(page.getByRole("button", { name: "Delete all bookings" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove all legacy records" })).toBeVisible();
});

test("tablet Schedule keeps the heading on one line and the resource controls accessible", async ({ page }) => {
  test.skip(Boolean(process.env.BASE_URL), "Uses local demo resources.");
  await page.setViewportSize({ width: 820, height: 900 });
  await page.goto("/admin/login");
  await page.getByRole("button", { name: "Continue as administrator" }).click();
  await expect(page).toHaveURL(/\/admin\/bookings$/);
  await page.goto("/admin/calendar");
  const heading = page.getByRole("heading", { name: "Schedule", level: 1, exact: true });
  const toolbar = page.getByRole("group", { name: "Schedule controls" });
  await expect(toolbar.getByLabel("Resource", { exact: true })).toBeVisible();
  await expect(toolbar.getByRole("button", { name: "Week calendar" })).toBeVisible();
  await expect(toolbar.getByRole("link", { name: "Daily transport setup" })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  expect(await heading.evaluate(el => el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight))).toBeLessThan(1.1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(820);
});
