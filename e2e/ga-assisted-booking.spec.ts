import { test, expect } from "@playwright/test";

for (const [device, width, bookingType] of [["desktop", 1440, "outside_company"], ["mobile", 390, "overtime"]] as const) {
  test(`GA creates an assisted ${bookingType} booking on ${device}`, async ({ page }, info) => {
    test.skip(Boolean(process.env.BASE_URL), "Uses isolated browser demo data.");
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/admin/login");
    await page.getByRole("button", { name: "Continue as administrator" }).click();
    await page.getByRole("link", { name: "Create booking" }).click();
    await page.getByLabel("Booking type").selectOption(bookingType);
    const add = page.getByLabel("Add employee");
    await add.selectOption("u-req");
    await expect(add.locator("option[value=u-driver]")).toHaveCount(0);
    if (bookingType === "overtime") {
      await expect(add).toBeDisabled();
      await page.getByLabel("HR verification").selectOption("manager_exception");
      await add.selectOption("u-app");
      await page.getByRole("button", { name: "Remove Pimchanok Arun" }).click();
      await page.getByLabel("HR verification").selectOption("tiger_space");
    } else await add.selectOption("u-app");
    await expect(add.locator("option[value=u-req]")).toHaveCount(0);
    const destination = "Bang Na " + device;
    await page.getByLabel("Destination").fill(destination);
    await page.getByLabel("Purpose").fill("Supplier visit");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.getByRole("heading", { name: "Create booking" }).scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.screenshot({ path: info.outputPath("assisted-" + device + ".png"), fullPage: true, animations: "disabled",
      style: "nextjs-portal { display: none !important; }" });
    await page.getByRole("button", { name: "Create booking", exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/bookings$/);
    await expect(page.getByText(destination, { exact: false }).filter({ visible: true }).first()).toBeVisible();
    await page.reload();
    await expect(page.getByText(destination, { exact: false }).filter({ visible: true }).first()).toBeVisible();
    const records = await page.evaluate(place => JSON.parse(localStorage.getItem("csrs-mvp-data")!).bookings
      .filter((row: { destination: string }) => row.destination === place), destination);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ requesterId: "u-req", createdById: "u-admin", requestType: bookingType,
      ...(bookingType === "overtime" ? { numPassengers: 1, otVerificationStatus: "pending" }
        : { numPassengers: 2, status: "pending_approval", approverId: "u-app" }) });
  });
}
