import { expect, test } from "@playwright/test";

for (const [device, width] of [["desktop", 1440], ["tablet", 820], ["mobile", 390]] as const) {
  test(`GA notification history and read state on ${device}`, async ({ page }, info) => {
    test.skip(Boolean(process.env.BASE_URL), "Read receipts use the isolated browser demo.");
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/admin/login");
    await page.getByRole("button", { name: "Continue as administrator" }).click();
    await expect(page).toHaveURL(/\/admin\/bookings$/);
    await expect(page.getByRole("heading", { name: "Bookings", exact: true })).toBeVisible();
    if (width < 1024) await page.getByRole("button", { name: "Open navigation menu" }).click();
    await page.getByRole("navigation", { name: "Workspace navigation" }).getByRole("link", { name: /Notifications/ }).click();
    const history = page.getByRole("region", { name: "Notification history" });
    await expect(history.getByRole("heading")).toHaveText("3 unread · 3 total");
    const notice = history.getByRole("listitem").filter({ hasText: "CSR-2026-000100" });
    await notice.getByRole("button", { name: "Mark read" }).click();
    await expect(history.getByRole("heading")).toHaveText("2 unread · 3 total");
    await page.reload();
    await expect(notice.getByRole("button", { name: "Mark unread" })).toBeVisible();
    await expect(notice).toContainText("Workflow accepted");
    await expect(history).toContainText("Queued");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.screenshot({ path: info.outputPath(`notifications-${device}.png`), animations: "disabled" });
    await notice.getByRole("button", { name: "Mark unread" }).click();
    await expect(history.getByRole("heading")).toHaveText("3 unread · 3 total");
    await notice.getByRole("link", { name: "CSR-2026-000100" }).click();
    await expect(page).toHaveURL(/\/admin\/bookings\/b2$/);
  });
}
