import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "@playwright/test";

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error("Set " + name + " for the isolated pilot.");
  return value;
}

function localOrigin(name) {
  const url = new URL(required(name));
  if (url.protocol !== "http:" || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
      url.username || url.password || url.pathname !== "/" || url.search || url.hash)
    throw new Error(name + " must be a loopback HTTP origin.");
  return url.origin;
}

const app = localOrigin("PILOT_APP_URL");
const supabase = localOrigin("PILOT_SUPABASE_URL");
const workbookOnly = process.argv.includes("--workbook");
const sqlApi = workbookOnly ? undefined : localOrigin("PILOT_SQL_API_URL");
const key = required("PILOT_ANON_KEY");
const accounts = [
  { role: "admin", email: required("PILOT_ADMIN_EMAIL"), password: required("PILOT_ADMIN_PASSWORD") },
  ...(workbookOnly ? [] : [{ role: "requester", email: required("PILOT_REQUESTER_EMAIL"), password: required("PILOT_REQUESTER_PASSWORD") }]),
];
const browser = await chromium.launch({ channel: process.env.PILOT_BROWSER_CHANNEL || "chromium", headless: true });
const expected = new Set([app, supabase]);
async function session(account) {
  const context = await browser.newContext();
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    return expected.has(url.origin) ? route.continue() : route.abort();
  });
  const page = await context.newPage();
  await page.goto(app + "/admin/login", { timeout: 180_000 });
  await page.locator('input[type="email"]').fill(account.email);
  await page.locator('input[type="password"]').fill(account.password);
  const login = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.origin === supabase && url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "password";
  }, { timeout: 60_000 });
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  const result = await login;
  assert.equal(result.status(), 200, account.role + " password sign-in");
  const { access_token: accessToken, user } = await result.json();
  assert.equal(user.email, account.email);
  assert.ok(user.email_confirmed_at);
  await page.waitForFunction(() => document.cookie.split(";").some(c => c.trim().startsWith("sb-") && c.includes("-auth-token")), undefined, { timeout: 30_000 });
  return { context, page, accessToken, id: user.id };
}

async function rest(s, path, data) {
  // This token came from the UI password grant above. Keep it in memory only.
  return s.context.request.fetch(supabase + "/rest/v1/" + path, {
    method: data ? "POST" : "GET", data,
    headers: { apikey: key, Authorization: "Bearer " + s.accessToken }, timeout: 60_000,
  });
}

async function gatewayAndRls() {
  assert.equal((await fetch(sqlApi + "/api/v1/ga/fleet")).status, 401, "unsigned SQL API read");
  const anonymous = await browser.newContext();
  assert.equal((await anonymous.request.get(app + "/api/transport/ga/fleet", { timeout: 180_000 })).status(), 401);
  await anonymous.close();
  const ga = await session(accounts[0]);
  const staff = await session(accounts[1]);
  const staffProfiles = await rest(staff, "profiles?select=id,role");
  assert.equal(staffProfiles.status(), 200);
  assert.deepEqual(await staffProfiles.json(), [{ id: staff.id, role: "requester" }], "requester profile RLS");
  const gaProfiles = await rest(ga, "profiles?select=id,role&id=eq." + encodeURIComponent(staff.id));
  assert.equal(gaProfiles.status(), 200);
  assert.equal((await gaProfiles.json())[0]?.id, staff.id, "GA profile RLS");
  const plate = "PILOTUI-" + randomUUID().slice(0, 8);
  const vehicle = { licensePlate: plate, vehicleType: "van", capacity: 2, ownership: "company", active: true };
  const forbidden = await rest(staff, "rpc/ga_import_fleet_vehicles", { p_vehicles: [vehicle] });
  assert.equal(forbidden.status(), 403, "requester fleet import");
  const add = await rest(ga, "rpc/ga_import_fleet_vehicles", { p_vehicles: [vehicle] });
  assert.equal(add.status(), 200, "GA fleet import");
  assert.deepEqual(await add.json(), { imported: 1 });
  const duplicate = await rest(ga, "rpc/ga_import_fleet_vehicles", { p_vehicles: [
    { ...vehicle, licensePlate: "A-" + plate }, { ...vehicle, licensePlate: plate.toLowerCase() },
  ] });
  assert.equal(duplicate.status(), 409);
  const directory = await rest(ga, "rpc/ga_fleet_directory", {});
  assert.equal(directory.status(), 200);
  const { vehicles } = await directory.json();
  assert.ok(vehicles.some(v => v.licensePlate === plate));
  assert.ok(!vehicles.some(v => v.licensePlate === "A-" + plate));
  assert.equal((await staff.context.request.get(app + "/api/transport/ga/fleet")).status(), 403, "signed-in requester gateway denial");
  await staff.context.close();
  const fleetPage = ga.page;
  const fleetRead = fleetPage.waitForResponse(response =>
    response.url() === app + "/api/transport/ga/fleet" && response.request().method() === "GET",
  { timeout: 180_000 });
  await fleetPage.goto(app + "/admin/vehicles", { timeout: 180_000 });
  const gaFleet = await fleetRead;
  assert.equal(gaFleet.status(), 200, "signed GA proxy read from the vehicle screen");
  const fleet = await gaFleet.json();
  assert.ok(Array.isArray(fleet.vehicles) && Array.isArray(fleet.providers));
  const list = fleetPage.getByRole("list", { name: "Vehicle directory" });
  const firstActive = fleet.vehicles.find(v => v.active);
  await list.getByText(firstActive?.licensePlate ?? "No vehicles found.", { exact: true }).first().waitFor();
  console.log("Passed real GA and requester password sign-ins, profile RLS, authorized and rejected imports, atomic duplicate rollback, anonymous/requester gateway denial, unsigned SQL rejection and signed GA fleet read.");
}

async function importWorkbook() {
  const { default: ExcelJS } = await import("exceljs");
  const ga = await session(accounts[0]);
  const page = ga.page;
  await page.goto(app + "/admin/vehicles", { timeout: 180_000 });
  await page.getByRole("button", { name: "Import Excel" }).click({ timeout: 120_000 });
  const dialog = page.getByRole("dialog");
  const plate = "PILOTBOOK-" + randomUUID().slice(0, 8);
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Fleet");
  sheet.addRow(["License plate", "Vehicle type", "Passenger seats", "Vehicle ownership", "Contact number"]);
  sheet.addRow([plate, "Van", 8, "Company-owned", "080-000-0001"]);
  await dialog.getByLabel("Excel workbook").setInputFiles({
    name: "pilot-fleet.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: Buffer.from(await book.xlsx.writeBuffer()),
  });
  await dialog.getByRole("region", { name: "Import preview" }).getByText(plate, { exact: true }).waitFor();
  const before = await rest(ga, "rpc/ga_fleet_directory", {});
  assert.equal(before.status(), 200);
  assert.ok(!(await before.json()).vehicles.some(v => v.licensePlate === plate), "preview must not write");
  const stored = page.waitForResponse(r => r.url() === supabase + "/rest/v1/rpc/ga_import_fleet_vehicles", { timeout: 60_000 });
  await dialog.getByRole("button", { name: "Confirm import" }).click();
  const response = await stored;
  assert.equal(response.status(), 200);
  assert.deepEqual(await response.json(), { imported: 1 });
  await page.getByText("1 vehicle imported.", { exact: true }).waitFor();
  await page.reload();
  const vehicle = page.getByRole("listitem").filter({ hasText: plate });
  await vehicle.getByText(/^Van.*8 seats$/).waitFor({ timeout: 90_000 });
  const after = await rest(ga, "rpc/ga_fleet_directory", {});
  const saved = (await after.json()).vehicles.filter(v => v.licensePlate === plate);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].contactNumber, "080-000-0001");
  console.log("Passed real GA password sign-in, Excel workbook preview with zero writes, confirmed PostgREST import, and persisted vehicle details after page reload.");
}

try {
  if (workbookOnly) await importWorkbook();
  else await gatewayAndRls();
} finally {
  await browser.close();
}
