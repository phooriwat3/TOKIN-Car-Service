import { expect, test, type Page } from "@playwright/test";
import type { AppData } from "../lib/types";

const date = "2031-06-20";

async function loadOrderDay(page: Page) {
  await page.goto("/admin/login");
  await page.getByRole("button", { name: "Continue as administrator" }).click();
  await expect(page).toHaveURL(/\/admin\/bookings$/);
  await page.evaluate(date => {
    const data: AppData = JSON.parse(localStorage.getItem("csrs-mvp-data")!);
    const template = data.bookings.find(b => b.id === "b2")!;
    const requester = "Narin Srisuk";
    data.serviceProviders = [{ id: "eastern", companyName: "Eastern Transport", active: true, contactNumber: null }];
    const runs = Array.from({ length: 11 }, (_, i) => {
      const n = i + 1;
      const val = String(n).padStart(2, "0");
      const vehicle = { ...data.vehicles[0], id: `fleet-${val}`, licensePlate: `GA-${val}`, providerId: n === 11 ? null : "eastern" };
      const id = `book-${val}`;
      const named = `Rider ${val}`;
      data.vehicles.push(vehicle);
      data.bookings.push({ ...template, id, bookingNo: `TEST-${val}`, usingDate: date, numPassengers: 1,
        passengerList: n === 7 ? [] : [named], requesterName: n === 7 ? requester : named, pickupLocation: "TOKIN Main Office", destination: "Bang Na" });
      return { id: `run-${val}`, vehicleId: vehicle.id, savedProviderId: vehicle.providerId, pickup: "TOKIN Main Office", destination: "Bang Na", startTime: "08:00", endTime: "09:00",
        driverName: n === 1 ? "Mali W." : "", driverPhone: "", passengerKeys: [id + "/passenger:0"] };
    });
    data.bookings.push({ ...template, id: "shared-booking", bookingNo: "TEST-SHARED", usingDate: date,
      numPassengers: 1, passengerList: ["Shared van passenger"], pickupLocation: "TOKIN Main Office", destination: "Bang Na" });
    runs[6].passengerKeys.push("shared-booking/passenger:0");
    data.planningDays = { [date]: { version: 1, runs } };
    localStorage.setItem("csrs-mvp-data", JSON.stringify(data));
  }, date);
  await page.goto("/admin/planning#transport-orders");
  await expect(page.getByRole("tab", { name: "Orders", exact: true })).toHaveAttribute("aria-selected", "true");
  return openOrders(page);
}

async function openOrders(page: Page) {
  await page.getByLabel("Service date").fill(date);
  await page.getByRole("tab", { name: "Orders", exact: true }).click();
  const panel = page.getByRole("region", { name: "Transport orders" });
  await expect(panel.getByLabel("Order type")).toBeVisible();
  return panel;
}

test.beforeEach(() => test.skip(Boolean(process.env.BASE_URL), "Uses only synthetic demo orders."));

test("GA prepares six provider runs, exports reviewed text, and records manual handoff", async ({ page, context }, info) => {
  await page.setViewportSize({ width: 1440, height: 950 });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const panel = await loadOrderDay(page);
  await expect(panel.getByRole("list", { name: "Runs for order" }).getByRole("checkbox")).toHaveCount(10);
  for (let i = 1; i <= 6; i++) await panel.getByLabel(`Include run ${i} GA-0${i}`, { exact: true }).check();
  await panel.getByRole("button", { name: "Preview order" }).click();
  const preview = panel.getByRole("region", { name: "Order preview" });
  const body = await preview.locator("pre").innerText();
  for (const plate of ["GA-01", "GA-02", "GA-03", "GA-04", "GA-05", "GA-06", "Mali W.", "Rider 06"]) expect(body).toContain(plate);
  for (const excluded of ["GA-07", "GA-08", "GA-09", "GA-10", "GA-11", "Narin Srisuk"]) expect(body).not.toContain(excluded);
  await expect(panel.getByRole("button", { name: "Prepare order" })).toBeDisabled();
  await preview.screenshot({ path: info.outputPath("provider-preview-desktop.png"), animations: "disabled", style: "nextjs-portal { display:none!important; }" });
  await preview.getByRole("checkbox").check();
  await preview.getByRole("button", { name: "Prepare order" }).click();
  const history = panel.getByRole("list", { name: "Order history" });
  await expect(history).toContainText("Prepared");
  await expect(history.getByRole("button", { name: "Copy text" })).toBeDisabled();
  await expect(history.getByRole("button", { name: "Record handoff" })).toBeDisabled();
  await history.getByLabel("I verified that Eastern Transport is authorized to receive this order.").check();
  await history.getByRole("button", { name: "Copy text" }).click();
  expect((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, "\n")).toBe(body);
  const download = page.waitForEvent("download");
  await history.getByRole("button", { name: "Export text" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^transport-order-2031-06-20-.+\.txt$/);
  const exported = [];
  for await (const chunk of (await file.createReadStream())!) exported.push(Buffer.from(chunk));
  expect(Buffer.concat(exported).toString("utf8")).toBe(body);
  await history.getByRole("button", { name: "Record handoff" }).click();
  await expect(history).toContainText("Handoff recorded by GA");
  await expect(history.getByRole("button", { name: "Record handoff" })).toHaveCount(0);
  await page.reload();
  await openOrders(page);
  await expect(history).toContainText("Handoff recorded by GA");
  await panel.getByLabel("Order recipient").selectOption("internal");
  await panel.getByLabel("Include run 11 GA-11").check();
  await panel.getByRole("button", { name: "Preview order" }).click();
  await preview.getByRole("checkbox").check();
  await preview.getByRole("button", { name: "Prepare order" }).click();
  await expect(history.getByRole("listitem")).toHaveCount(2);
  await expect(history.getByRole("button", { name: "Record handoff" })).toHaveCount(0);
  await page.evaluate(() => {
    const data: AppData = JSON.parse(localStorage.getItem("csrs-mvp-data")!);
    data.vehicles.find(v => v.id === "fleet-11")!.licensePlate = "GA-11-REVISED";
    localStorage.setItem("csrs-mvp-data", JSON.stringify(data));
  });
  await page.reload();
  await openOrders(page);
  const internal = history.getByRole("listitem").filter({ hasText: "Internal transport" });
  await internal.getByRole("button", { name: "View details" }).click();
  await internal.getByRole("checkbox").check();
  await internal.getByRole("button", { name: "Copy text" }).click();
  await expect(internal).toContainText("This order has changed.");
  await expect(internal.getByRole("button", { name: "Export text" })).toBeDisabled();
});

test("320px planner brings a new run into view and keeps save reachable on a long day", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await loadOrderDay(page);
  await page.getByRole("tab", { name: "Runs", exact: true }).click();
  const add = page.getByRole("button", { name: "Add run", exact: true });
  await add.click();
  const last = page.getByRole("button", { name: "Run 12", exact: true });
  const save = page.getByRole("button", { name: "Save plan", exact: true });
  await expect(last).toBeFocused();
  await expect(last).toBeInViewport({ ratio: 1 });
  await expect(save).toBeInViewport({ ratio: 1 });
  await expect(save).toBeDisabled();
  await page.getByRole("region", { name: "Run 12", exact: true }).getByRole("button", { name: "Remove run" }).click();
  await page.getByRole("button", { name: "Run 11", exact: true }).scrollIntoViewIfNeeded();
  await expect(save).toBeEnabled();
  await expect(save).toBeInViewport({ ratio: 1 });
  await add.scrollIntoViewIfNeeded();
  await expect(save).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("phone isolates individual employee notices and blocks draft orders", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const panel = await loadOrderDay(page);
  const runs = page.getByRole("tab", { name: "Runs", exact: true });
  const orders = page.getByRole("tab", { name: "Orders", exact: true });
  await runs.click();
  const first = page.getByRole("button", { name: "Run 1", exact: true });
  if (await first.getAttribute("aria-expanded") !== "true") await first.press("Enter");
  const driver = page.getByRole("region", { name: "Run 1", exact: true }).getByLabel("Driver name (optional)");
  await driver.fill("Unsaved driver");
  const save = page.getByRole("button", { name: "Save plan", exact: true });
  await page.getByRole("button", { name: "Run 11", exact: true }).scrollIntoViewIfNeeded();
  await expect(save).toBeEnabled();
  await expect(save).toBeInViewport({ ratio: 1 });
  await orders.click();
  await expect(panel.getByLabel("Order type")).toBeDisabled();
  await expect(panel).toContainText("Save or discard");
  await runs.click();
  await expect(driver).toHaveValue("Unsaved driver");
  await orders.click();
  await page.getByRole("button", { name: "Discard changes" }).click();
  await page.getByRole("dialog", { name: "Discard unsaved plan?" }).getByRole("button", { name: "Discard changes" }).click();
  await panel.getByLabel("Order type").selectOption("employee");
  await panel.getByLabel("Passenger", { exact: true }).selectOption("book-01/passenger:0");
  await panel.getByRole("button", { name: "Preview notice" }).click();
  await expect(panel.getByRole("alert")).toContainText("verified account");
  await panel.getByLabel("Passenger", { exact: true }).selectOption("book-07/passenger:0");
  await panel.getByRole("button", { name: "Preview notice" }).click();
  const preview = panel.getByRole("region", { name: "Order preview" });
  await expect(preview).toContainText("Narin Srisuk");
  await expect(preview).toContainText("GA-07");
  await expect(preview).not.toContainText("Rider 01");
  await expect(preview).not.toContainText("Shared van passenger");
  await expect(panel.getByRole("list", { name: "Order history" })).toHaveCount(0);
  await expect(preview.getByRole("button", { name: "Confirm and queue employee notice" })).toBeDisabled();
  await preview.getByRole("checkbox").check();
  await preview.getByRole("button", { name: "Confirm and queue employee notice" }).click();
  const history = panel.getByRole("list", { name: "Order history" });
  await expect(history).toContainText("Queued");
  await expect(history.getByRole("button", { name: "Copy text" })).toHaveCount(0);
  await panel.screenshot({ path: info.outputPath("employee-notice-mobile.png"), animations: "disabled", style: "nextjs-portal { display:none!important; }" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
