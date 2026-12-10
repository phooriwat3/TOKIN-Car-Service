import { expect, test } from "@playwright/test";

test("the GA queue opens the correct booking action and preselects a trip on its service date", async ({ page }, info) => {
  test.skip(Boolean(process.env.BASE_URL), "Uses local synthetic booking records.");
  await page.goto("/admin/login");
  await page.getByRole("button", { name: "Continue as administrator" }).click();
  await expect(page.getByRole("navigation", { name: "Daily booking shortcuts" })).toBeVisible();
  const review = page.getByRole("row").filter({ hasText: "CSR-2026-000101" });
  await expect(review.getByRole("link", { name: "Check department approval" })).toHaveAttribute("href", "/admin/bookings/b1");
  await page.screenshot({ path: info.outputPath("ga-bookings.png"), fullPage: true });
  const plan = page.getByRole("row").filter({ hasText: "CSR-2026-000100" }).getByRole("link", { name: "Plan trip" });
  const target = new URL(await plan.getAttribute("href") ?? "", "http://localhost");
  await plan.click();
  await expect(page.getByLabel("Service date")).toHaveValue(target.searchParams.get("date") ?? "");
  await expect(page.getByRole("checkbox", { name: "Select booking CSR-2026-000100" })).toBeChecked();
  await expect(page.getByRole("button", { name: "Assign passengers" })).toBeVisible();
  await page.screenshot({ path: info.outputPath("ga-planning-selection.png"), fullPage: true });
});

test("tracking recovery keeps the request number private in the form", async ({ page }, info) => {
  test.skip(Boolean(process.env.BASE_URL), "Uses the local demo with no identity service.");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/request/track");
  await page.getByLabel("Request number").fill("CSR-2026-000101");
  await page.getByRole("button", { name: "Recover link", exact: true }).click();
  await expect(page.getByRole("region", { name: "Recover tracking link" }).getByRole("alert"))
    .toContainText("verified employee account");
  await expect(page).toHaveURL(/\/request\/track$/);
  await page.screenshot({ path: info.outputPath("employee-tracking-recovery-mobile.png"), fullPage: true });
});
