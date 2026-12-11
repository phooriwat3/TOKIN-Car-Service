import { test, expect, type Page } from "@playwright/test";
import { getBangkokDateString } from "../lib/date-format";

const usingHostedTarget = Boolean(process.env.BASE_URL);

test('email autocomplete uses one-character prefixes and loads distinct pages', async ({ page }) => {
  test.skip(usingHostedTarget || (!process.env.E2E_DIRECTORY_FIXTURES && !process.env.E2E_SQL_MODE), 'Requires an isolated directory fixture.');
  const requests: { query: string; page: number }[] = [];
  const pattern = process.env.E2E_SQL_MODE ? '**/api/transport/reference/company-users' : 'https://directory.example.test/functions/v1/search-company-users';
  await page.route(pattern, async route => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 200, headers });
    const input = route.request().postDataJSON();
    requests.push(input);
    const prefix = String(input.query).toLowerCase();
    const users = Array.from({ length: 10 }, (_, i) => ({ displayName: `Person ${input.page}-${i}`, mail: `${prefix}${input.page}${i}@yageo.com`, department: 'IT', jobTitle: '' }));
    return route.fulfill({ headers, json: { users, hasMore: input.page === 1 } });
  });
  for (const route of ['/request/car-service', '/request/overtime']) {
    await page.goto(route);
    await page.locator('#employee-number').fill('0012345');
    for (const selector of ['#company-email', '#approver-email']) {
      const field = page.locator(selector);
      if (!(await field.count())) continue;
      await field.fill('A');
      const list = page.getByRole('listbox', { name: 'Company directory results' });
      await expect(list.getByRole('option')).toHaveCount(10);
      expect(await list.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);
      await list.evaluate(el => { el.scrollTop = el.scrollHeight; el.dispatchEvent(new Event('scroll')); });
      await expect(list.getByRole('option')).toHaveCount(20);
      await list.getByRole('option').first().click();
      await expect(page.locator('#employee-number')).toHaveValue('0012345');
    }
  }
  expect(requests.some(r => r.query === 'A' && r.page === 1)).toBe(true);
  expect(requests.some(r => r.query === 'A' && r.page === 2)).toBe(true);
});

async function mockDirectory(page: Page) {
  await page.route("https://directory.example.test/functions/v1/search-company-users", async route => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 200, headers });
    const { query } = route.request().postDataJSON();
    const approver = String(query).includes("approver");
    return route.fulfill({ status: 200, headers, json: { users: [approver
      ? { displayName: "Test Approver", mail: "test-approver@yageo.com", department: "IT", jobTitle: "Manager" }
      : { displayName: "Test Employee", mail: "test-requester@yageo.com", department: "IT", employeeId: "2345678", jobTitle: "" }], hasMore: false } });
  });
}
async function selectDirectory(page: Page, approver = true) {
  await page.locator("#employee-number").fill("0012345");
  await page.locator("#company-email").fill("test-requester");
  await page.getByRole("option", { name: /Test Employee/ }).click();
  await expect(page.locator("#employee-number")).toHaveValue("0012345");
  await expect(page.locator("#department")).toHaveValue("IT");
  if (approver) {
    await page.locator("#approver-email").fill("test-approver");
    await page.getByRole("option", { name: /Test Approver/ }).click();
  }
}

for (const width of [390, 820, 1440]) {
  test(`booking forms remain centered and use email identity at ${width}px`, async ({ page }) => {
    test.skip(usingHostedTarget, "Uses isolated directory fixtures.");
    test.skip(!process.env.E2E_DIRECTORY_FIXTURES, "Requires the isolated directory fixture server.");
    await page.setViewportSize({ width, height: 900 });
    await mockDirectory(page);
    for (const route of ["/request/car-service", "/request/overtime"]) {
      await page.goto(route);
      await expect(page.getByLabel("Employee name", { exact: true })).toHaveCount(0);
      await expect(page.getByLabel("Approver name", { exact: true })).toHaveCount(0);
      await selectDirectory(page, route.includes("car-service"));
      const field = page.locator("#company-email");
      const workspace = field.locator('xpath=ancestor::section[1]/parent::div/parent::div/parent::div');
      const bounds = await workspace.boundingBox();
      expect(bounds).not.toBeNull();
      expect(Math.abs((bounds!.x + bounds!.width / 2) - width / 2)).toBeLessThanOrEqual(4);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if (route.includes("overtime") && width >= 1024) {
        await expect(page.getByRole("complementary", { name: "Booking overview" })).toBeVisible();
      }
    }
  });
}


test("advertises a standalone app with phone home-screen icons", async ({ page }) => {
  await page.goto("/request");

  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/manifest.webmanifest");
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute("sizes", "180x180");
  const response = await page.request.get("/manifest.webmanifest");
  await expect(response).toBeOK();
  const manifest = await response.json();
  expect(manifest).toMatchObject({ start_url: "/request", display: "standalone" });
  expect(manifest.icons).toEqual(expect.arrayContaining([
    expect.objectContaining({ sizes: "192x192", type: "image/png" }),
    expect.objectContaining({ sizes: "512x512", type: "image/png" }),
  ]));
  for (const icon of manifest.icons) {
    const iconResponse = await page.request.get(icon.src);
    await expect(iconResponse).toBeOK();
    expect(iconResponse.headers()["content-type"]).toContain("image/png");
  }
});

test("reports database readiness without exposing diagnostics", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.status()).toBe(usingHostedTarget ? 200 : 503);
  expect(response.headers()["cache-control"]).toContain("no-store");
  expect(await response.json()).toEqual(
    usingHostedTarget
      ? { status: "healthy", checks: { database: "up" } }
      : { status: "unavailable", checks: { database: "down" } },
  );
});

test("keeps booking and tracking actions on the first screen of a small phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/request");

  await expect(page.locator('img:not([alt="YAGEO Tokin"])')).toHaveCount(0);
  const services = page.getByRole("navigation", { name: "Transport services" });
  await expect(services.getByRole("link", { name: /Off-site booking/ })).toBeInViewport({ ratio: 1 });
  await expect(services.getByRole("link", { name: /Overtime transport/ })).toBeInViewport({ ratio: 1 });
  const tracking = services.getByRole("link", { name: /Track request/ });
  await expect(tracking).toBeInViewport({ ratio: 1 });
  await tracking.click();

  await expect(page.getByLabel("Secure management link")).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("button", { name: "Open request" })).toBeInViewport({ ratio: 1 });
});

test("floats the booking labels as fields receive focus and values", async ({ page }) => {
  test.skip(usingHostedTarget, "Exercise the local demo with browser-only input.");
  test.skip(!process.env.E2E_DIRECTORY_FIXTURES, "Requires the isolated directory fixture server.");
  await page.setViewportSize({ width: 320, height: 568 });
  await mockDirectory(page);
  await page.goto("/request/car-service");

  const email = page.getByLabel("Company email", { exact: true });
  const department = page.getByLabel("Department", { exact: true });
  const labelInBorder = (control: typeof email) => control.evaluate((element) => {
    const label = (element as HTMLInputElement).labels?.[0]?.firstElementChild;
    if (!label) return false;
    const bounds = label.getBoundingClientRect();
    const border = element.getBoundingClientRect().top;
    return bounds.top < border && bounds.bottom > border;
  });

  await expect(email).toBeVisible();
  await expect.poll(() => labelInBorder(email)).toBe(false);
  await email.focus();
  await expect.poll(() => labelInBorder(email)).toBe(true);
  await email.fill("test-requester@yageo.com");
  await department.focus();
  await expect.poll(() => labelInBorder(email)).toBe(true);
  await expect.poll(() => labelInBorder(department)).toBe(true);
  await department.selectOption("IT");
  await email.focus();
  await expect.poll(() => labelInBorder(department)).toBe(true);
  await email.clear();
  await department.focus();
  await expect.poll(() => labelInBorder(email)).toBe(false);

  await selectDirectory(page);
  await page.locator("#confirm-self").check();
  await page.getByRole("button", { name: "Continue", exact: true }).click();

  const date = page.getByLabel("Travel date", { exact: true });
  const time = page.getByLabel("Start time", { exact: true });
  const purpose = page.getByLabel("Purpose / work summary", { exact: true });
  await expect(date).toBeVisible();
  await expect.poll(() => labelInBorder(date)).toBe(true);
  await expect.poll(() => labelInBorder(time)).toBe(true);
  await date.clear();
  await purpose.focus();
  await expect.poll(() => labelInBorder(date)).toBe(false);
  await expect.poll(() => labelInBorder(purpose)).toBe(true);
  await purpose.fill("Supplier visit");
  await date.focus();
  await expect.poll(() => labelInBorder(date)).toBe(true);
  await expect.poll(() => labelInBorder(purpose)).toBe(true);
});

for (const width of [320, 375, 390]) {
  test(`employee booking and tracking fit a ${width}px screen`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    for (const route of ["/request/car-service", "/request/overtime", "/request/track"]) {
      await page.goto(route);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if (route !== "/request/track") await expect(page.locator("#company-email")).toBeEditable();
    }
  });
}

test("shows validation and retains trip details across review and edit", async ({ page }) => {
  test.skip(usingHostedTarget, "Exercise the local demo with browser-only input.");
  test.skip(!process.env.E2E_DIRECTORY_FIXTURES, "Requires the isolated directory fixture server.");
  await page.setViewportSize({ width: 375, height: 844 });
  await mockDirectory(page);
  await page.goto("/request/car-service");
  await expect(page.locator("#destination")).toBeHidden();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.locator("#validation-summary")).toContainText("company email from the directory");
  await expect(page.locator("#company-email")).toBeFocused();
  expect(await page.locator("#company-email").evaluate((input) => {
    const bounds = input.getBoundingClientRect();
    return document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2) === input;
  })).toBe(true);

  await selectDirectory(page);
  await page.locator("#confirm-self").check();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.locator("#company-email")).toBeHidden();
  await expect(page.getByRole("heading", { name: "Trip and schedule" })).toBeFocused();
  await page.getByRole("button", { name: "Review request" }).click();
  await expect(page.locator("#destination-error")).toHaveText("Destination is required.");
  await expect(page.locator("#destination")).toBeFocused();
  await page.locator("#using-date").fill(getBangkokDateString(new Date(Date.now() + 2 * 86400000)));
  await page.locator("#destination").fill("Supplier office");
  await page.getByRole("button", { name: "Add another stop" }).click();
  await page.locator("#destination-stop-2").fill("Warehouse");
  await page.locator("#destination").clear();
  await page.getByRole("button", { name: "Review request" }).click();
  await expect(page.locator("#validation-summary")).toContainText("Destination is required");
  await expect(page.locator("#destination-stop-2")).toHaveValue("Warehouse");
  await page.locator("#destination").fill("Supplier office");
  await page.locator("#purpose").fill("Supplier visit");
  await page.getByText("Additional trip options").click();
  await page.getByRole("checkbox", { name: /Travel with GA staff/ }).check();
  await page.getByRole("button", { name: "Review request" }).click();
  await expect(page.getByRole("heading", { name: "Review and submit" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Review and submit" }).getByText("Supplier office → Warehouse")).toBeVisible();
  await expect(page.getByText("Test Approver (test-approver@yageo.com)", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Submit request" })).toBeVisible();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.locator("#destination")).toHaveValue("Supplier office");
  await expect(page.locator("#destination-stop-2")).toHaveValue("Warehouse");
  await expect(page.getByText("GA staff included")).toBeVisible();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.locator("#approver-email")).toHaveValue("test-approver@yageo.com");
});

test("guides an overtime booking through details and review and preserves the drop-off", async ({ page }) => {
  test.skip(usingHostedTarget, "Exercise the local demo with browser-only input.");
  test.skip(!process.env.E2E_DIRECTORY_FIXTURES, "Requires the isolated directory fixture server.");
  const today = getBangkokDateString();
  await page.clock.install({ time: new Date(`${today}T10:00:00+07:00`) });
  await page.setViewportSize({ width: 390, height: 844 });
  await mockDirectory(page);
  await page.goto("/request/overtime");
  await expect(page.locator("#drop-off-location")).toBeVisible();
  await selectDirectory(page, false);
  await page.locator("#confirm-self").check();
  await expect(page.getByRole("heading", { name: "Trip and schedule" })).toBeVisible();
  await page.getByRole("button", { name: "Review request" }).click();
  await expect(page.locator("#validation-summary")).toContainText("Passenger mobile phone number is required");
  await page.locator("#passenger-phone").fill("0812345678");
  await page.locator("#drop-off-location").fill("Company shuttle stop");
  await page.getByRole("button", { name: "Review request" }).click();
  await expect(page.getByRole("region", { name: "Review and submit" }).getByText("Company shuttle stop", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.locator("#drop-off-location")).toHaveValue("Company shuttle stop");
});

test("links tracking errors back to the Teams request instructions", async ({ page }) => {
  await page.goto("/request/track");
  await page.getByLabel("Secure management link").fill("invalid");
  await page.getByRole("button", { name: "Open request" }).click();
  await expect(page.locator("#secure-link-error")).toContainText("complete request or assignment link");
  await expect(page.getByLabel("Secure management link")).toHaveAttribute("aria-invalid", "true");
  await page.getByLabel("Secure management link").fill("");
  await expect(page.locator("#secure-link-error")).toHaveCount(0);
});

test("keeps the booking queue and schedule accessible on mobile", async ({ page }) => {
  test.skip(usingHostedTarget, "Exercise operations with existing demo records.");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin/login");
  await page.getByRole("button", { name: "Continue as administrator" }).click();
  await expect(page).toHaveURL(/\/admin\/bookings$/);
  await expect(page.getByRole("combobox", { name: "Switch demo role" })).toHaveCount(0);
  await expect(page.getByText("Demo mode", { exact: true })).toHaveCount(0);
  const menu = page.getByRole("button", { name: "Open navigation menu" });
  await menu.click();
  const drawer = page.getByRole("dialog", { name: "Administration" });
  await expect(drawer).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).not.toBeVisible();
  await expect(menu).toBeFocused();
  await menu.click();
  await drawer.getByRole("link", { name: "Bookings", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Bookings", exact: true })).toBeVisible();

  const queue = page.getByRole("list", { name: "Transport requests" });
  const search = page.getByRole("textbox", { name: "Search requests" });
  await expect(queue).toBeVisible();
  await page.getByLabel("Sort requests").selectOption("destination:false");
  await search.fill("no-such-demo-request");
  await expect(page.getByText("No matching requests")).toBeVisible();
  await search.fill("CSR-2026-000101");
  await expect(queue.getByRole("link", { name: "CSR-2026-000101" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  await page.goto("/admin/calendar");
  await expect(page.getByRole("heading", { name: "Schedule", exact: true })).toBeVisible();
  await expect(page.getByRole("list", { name: "Availability on the selected date" })).toBeVisible();
  await page.getByRole("button", { name: "Week calendar" }).click();
  await expect(page.getByText(/Week of /)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  await page.setViewportSize({ width: 1440, height: 960 });
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  await expect(page.getByRole("link", { name: "Schedule" })).toBeVisible();
  await page.getByRole("button", { name: "Expand sidebar" }).click();
  await expect(page.getByRole("link", { name: "Schedule" })).toHaveAttribute("aria-current", "page");
});

test("shows the OT booking window", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-09T11:23:00+07:00") });
  await page.goto("/request/overtime");

  await expect(page.getByText("Booking window: 08:00–16:00", { exact: true })).toBeVisible();
  await expect(page.getByText("4 hours 7 minutes remaining before the standard cutoff (15:30)", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "View OT transport rules" })).toBeVisible();
});

test("presents the appropriate administration entry for the target", async ({ page }) => {
  await page.goto(usingHostedTarget ? "/admin/bookings" : "/admin/login");

  await expect(page).toHaveURL(/\/admin\/login$/);
  await expect(page.getByRole("heading", {
    name: usingHostedTarget ? "Sign in to administration" : "Preview the workspace",
  })).toBeVisible();
});

test("directs account recovery to Microsoft Teams", async ({ page }) => {
  await page.goto("/admin/recover");
  await expect(page.getByText(/Contact your TOKIN system administrator in Microsoft Teams/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Send recovery link" })).toHaveCount(0);
});
