import { expect, test } from "@playwright/test";
import ExcelJS from "exceljs";

const mimeType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

test("GA reviews all workbook errors, imports confirmed vehicles, and selects one on a run", async ({ page }) => {
  test.skip(Boolean(process.env.BASE_URL), "Requires the isolated local fleet demo.");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin/login");
  await page.getByRole("button", { name: "Continue as administrator" }).click();
  await expect(page).toHaveURL(/\/admin\/bookings$/);
  await page.goto("/admin/service-providers");
  await page.getByRole("button", { name: "Add service provider" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Company name").fill("Pilot Shuttle");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Pilot Shuttle", { exact: true })).toBeVisible();
  await page.goto("/admin/vehicles");
  await page.getByRole("button", { name: "Import Excel" }).click();
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Download template" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.xlsx$/);
  const chunks: Buffer[] = [];
  for await (const chunk of (await file.createReadStream())!) chunks.push(Buffer.from(chunk));
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(Uint8Array.from(Buffer.concat(chunks)).buffer);
  const sheet = book.worksheets[0];
  sheet.getRow(2).values = ["PILOT-401", "Van", 8, "Regularly hired", "Pilot Shuttle", "081-777-0001"];
  sheet.getRow(3).values = ["pilot 401", "Taxi", 0, "other", "Unknown", 81234];
  const upload = async () => dialog.getByLabel("Excel workbook").setInputFiles({
    name: "pilot-fleet.xlsx", mimeType, buffer: Buffer.from(await book.xlsx.writeBuffer()),
  });
  await upload();
  const preview = dialog.getByRole("region", { name: "Import preview" });
  await expect(preview).toContainText("2 rows to correct");
  await expect(preview).toContainText("Duplicate plate");
  await expect(preview).toContainText("active provider");
  await expect(preview).toContainText("contact number as text");
  await expect(dialog.getByRole("button", { name: "Confirm import" })).toBeDisabled();

  sheet.getRow(3).values = ["PILOT-402", "Car", 4, "company"];
  await upload();
  await expect(preview).toContainText("PILOT-402");
  await expect(dialog.getByRole("button", { name: "Confirm import" })).toBeEnabled();
  const dialogBox = await dialog.boundingBox();
  expect(dialogBox!.x).toBeGreaterThanOrEqual(0);
  expect(dialogBox!.x + dialogBox!.width).toBeLessThanOrEqual(390);
  await expect(page.getByRole("list", { name: "Vehicle directory", includeHidden: true })).not.toContainText("PILOT-401");
  await dialog.getByRole("button", { name: "Confirm import" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("status")).toHaveText("2 vehicles imported.");
  const imported = page.getByRole("listitem").filter({ hasText: "PILOT-401" });
  await expect(imported).toContainText("Pilot Shuttle");
  await expect(imported).toContainText("081-777-0001");
  await page.reload();
  await expect(imported).toContainText("8 seats");

  await page.goto("/admin/planning#planning-runs");
  await page.getByRole("button", { name: "Add run" }).click();
  const picker = page.getByLabel("Fleet vehicle").filter({ visible: true });
  await picker.selectOption({ label: "PILOT-401 · Van · 8 seats" });
  await expect(picker.locator("option:checked")).toContainText("PILOT-401");
});
