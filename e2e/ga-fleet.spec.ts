import { expect, test } from "@playwright/test";

for (const [device, width] of [["desktop", 1440], ["mobile", 390]] as const) {
  test(`GA manages vehicle and provider records on ${device}`, async ({ page }, info) => {
    test.skip(Boolean(process.env.BASE_URL), "Uses the local demo fleet.");
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/admin/login");
    await page.getByRole("button", { name: "Continue as administrator" }).click();
    await expect(page).toHaveURL(/\/admin\/bookings$/);
    async function navigate(label: string) {
      if (width < 1024) await page.getByRole("button", { name: "Open navigation menu" }).click();
      await page.getByRole("navigation", { name: "Workspace navigation" }).getByRole("link", { name: label, exact: true }).click();
      await expect(page.getByRole("heading", { name: label, exact: true })).toBeVisible();
    }
    await navigate("Service Providers");
    await page.getByRole("button", { name: "Add service provider" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Company name").fill("Eastern Transport");
    await dialog.getByLabel("Contact number").fill("02 555 0100");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Eastern Transport", { exact: true })).toBeVisible();
    await navigate("Vehicles");
    await page.getByRole("button", { name: "Add vehicle" }).click();
    await dialog.getByLabel("License plate").fill("TK-431");
    await dialog.getByLabel("Passenger seats").fill("9");
    await dialog.getByLabel("Vehicle ownership").selectOption("regular_hire");
    await dialog.getByLabel("Service provider").selectOption({ label: "Eastern Transport" });
    if (device === "mobile") await page.screenshot({ path: info.outputPath("vehicle-editor-mobile.png"),
      animations: "disabled", style: "nextjs-portal { display:none!important; }" });
    await dialog.getByRole("button", { name: "Save" }).click();
    const row = page.getByRole("listitem").filter({ hasText: "TK-431" });
    await expect(row).toContainText("9 seats");
    await page.getByRole("button", { name: "Add vehicle" }).click();
    await dialog.getByLabel("License plate").fill("tk 431");
    await dialog.getByLabel("Passenger seats").fill("4");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog.getByRole("alert")).toContainText("already exists");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await row.getByRole("button", { name: "Edit" }).click();
    await dialog.getByLabel("Passenger seats").fill("10");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(row).toContainText("10 seats");
    await page.screenshot({ path: info.outputPath("vehicles-" + device + ".png"), fullPage: true,
      animations: "disabled", style: "nextjs-portal { display:none!important; }" });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.getByLabel("Search vehicles").fill("tk431");
    await expect(page.getByRole("list", { name: "Vehicle directory" }).getByRole("listitem")).toHaveCount(1);
    await row.getByRole("button", { name: "Archive" }).click();
    await expect(row).toHaveCount(0);
    await page.getByLabel("Status", { exact: true }).selectOption("archived");
    await row.getByRole("button", { name: "Restore" }).click();
    await page.reload();
    await expect(row).toContainText("Eastern Transport");
    await navigate("Service Providers");
    await expect(page.getByRole("listitem").filter({ hasText: "Eastern Transport" })).toContainText("TK-431");
    if (device === "desktop") await page.screenshot({ path: info.outputPath("providers-desktop.png"),
      animations: "disabled", style: "nextjs-portal { display:none!important; }" });
  });
}

test("GA adds a temporary vehicle during assignment and supplies the driver later", async ({ page }) => {
  test.skip(Boolean(process.env.BASE_URL), "Uses local booking and trip data.");
  await page.goto("/admin/login");
  await page.getByRole("button", { name: "Continue as administrator" }).click();
  await page.getByRole("link", { name: "CSR-2026-000100" }).filter({ visible: true }).first().click();
  await page.getByRole("button", { name: "Add vehicle", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("License plate").fill("TEST-708");
  await dialog.getByLabel("Passenger seats").fill("4");
  await dialog.getByLabel("Vehicle ownership").selectOption("temporary");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toHaveCount(0);
  for (const passenger of await page.getByRole("combobox", { name: /^Vehicle for / }).all()) {
    await passenger.selectOption({ index: 1 });
  }
  await page.getByRole("button", { name: /Confirm assignment/ }).click();
  await expect(page.getByRole("button", { name: "Save trip driver" })).toBeVisible();
  await page.reload();
  await expect(page.getByPlaceholder("Driver full name").first()).toHaveValue("");
  await page.getByPlaceholder("Driver full name").first().fill("Trip Driver");
  await page.getByRole("button", { name: "Save trip driver" }).click();
  await expect(page.getByText("Trip driver saved.")).toBeVisible();
  await page.goto("/admin/vehicles");
  await page.getByRole("listitem").filter({ hasText: "TEST-708" }).getByRole("button", { name: "Archive" }).click();
  await page.goto("/admin/bookings/b2");
  await expect(page.getByPlaceholder("Driver full name").first()).toHaveValue("Trip Driver");
  await expect(page.getByPlaceholder("License plate or temporary vehicle ID").first()).toHaveValue("TEST-708");
});

test("GA registers a previously used plate with a verified seating capacity", async ({ page }) => {
  test.skip(Boolean(process.env.BASE_URL), "Uses local demo assignments.");
  await page.goto("/admin/login");
  await page.getByRole("button", { name: "Continue as administrator" }).click();
  await page.getByRole("link", { name: "CSR-2026-000100" }).filter({ visible: true }).first().click();
  await page.getByPlaceholder("License plate or temporary vehicle ID").fill("HIRE-72");
  await page.getByRole("combobox", { name: /Vehicle type/ }).selectOption({ label: "Car" });
  for (const passenger of await page.getByRole("combobox", { name: /^Vehicle for / }).all()) {
    await passenger.selectOption({ index: 1 });
  }
  await page.getByRole("button", { name: /Confirm assignment/ }).click();
  await expect(page.getByRole("button", { name: "Save trip driver" })).toBeVisible();
  await page.goto("/admin/vehicles");
  await page.getByLabel("Search vehicles").fill("hire72");
  await page.getByRole("button", { name: "Add to fleet" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("License plate")).toHaveValue("HIRE-72");
  await expect(dialog.getByLabel("Vehicle type")).toHaveValue("car");
  await expect(dialog.getByLabel("Passenger seats")).toHaveValue("");
  await dialog.getByLabel("Passenger seats").fill("4");
  await dialog.getByLabel("Vehicle ownership").selectOption("temporary");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "HIRE-72" })).toContainText("4 seats");
  await page.getByLabel("Search vehicles").fill("hire72");
  await expect(page.getByRole("button", { name: "Add to fleet" })).toHaveCount(0);
});
