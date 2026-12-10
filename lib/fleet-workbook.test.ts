import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { previewFleetWorkbook, readFleetWorkbook, vehicleColumns, vehicleTemplate } from "./fleet-workbook";

const headers = Object.values(vehicleColumns);
const provider = { id: "east", companyName: "Eastern Transport", active: true, contactNumber: null };

function workbook(rows: unknown[][], heading: string[] = headers) {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Fleet");
  sheet.addRow(heading);
  rows.forEach(values => sheet.addRow(values));
  return book;
}

describe("fleet workbook import", () => {
  it("round-trips the blank template with text columns, permitted values and exact optional contact data", async () => {
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(await vehicleTemplate());
    const sheet = book.worksheets[0];
    expect(sheet.getRow(1).values).toEqual([, ...headers]);
    expect(sheet.getColumn(6).numFmt).toBe("@");
    expect(sheet.getCell("B2").dataValidation.formulae).toEqual(['"Van,Car,Pickup,Other"']);
    expect(previewFleetWorkbook(book, [], []).total).toBe(0);
    sheet.getRow(3).values = [" ab-012 ", "van", "8", " Regularly hired ", "eastern transport", "081-001-0200"];
    const result = previewFleetWorkbook(book, [], [provider]);
    expect(result).toMatchObject({ total: 1, errors: [], rows: [{ location: "Row 3", errors: [], input: {
      licensePlate: "ab-012", vehicleType: "van", capacity: 8, ownership: "regular_hire",
      providerId: "east", contactNumber: "081-001-0200", active: true,
    } }] });
  });

  it("supports reordered required columns and optional columns omitted", () => {
    const book = workbook([["Temporary", "Car", 3, "TK-101"]], [" VEHICLE ownership ", "Vehicle type", "Passenger seats", "License plate"]);
    const result = previewFleetWorkbook(book, [], []);
    expect(result.rows[0].input).toMatchObject({ licensePlate: "TK-101", capacity: 3, providerId: null, contactNumber: null });
    expect(result.errors).toEqual([]);
  });

  it("accepts the three required columns and previews default ownership", () => {
    const result = previewFleetWorkbook(workbook([["TK-001", "Car", 4]], headers.slice(0, 3)), [], []);
    expect(result.errors).toEqual([]);
    expect(result.rows[0]).toMatchObject({ values: { ownership: "Company-owned" }, input: { ownership: "company" } });
  });

  it("marks both workbook duplicates, archived and active plates, and all invalid fields on their actual rows", () => {
    const book = workbook([["tk 11", "Van", 6, "regular_hire"], ["OLD-1", "Taxi", -1, "Leased", "Eastern Transport", 1234]]);
    const sheet = book.addWorksheet("Second");
    sheet.addRow(headers);
    sheet.getRow(6).values = ["TK-11", "Car", 4, "company"];
    const result = previewFleetWorkbook(book, [{ licensePlate: "TK11", active: true }, { licensePlate: "OLD1", active: false }], [{ ...provider, active: false }]);
    expect(result.rows.map(r => r.location)).toEqual(["Fleet · Row 2", "Fleet · Row 3", "Second · Row 6"]);
    expect(result.rows[0].errors.join(" ")).toMatch(/active fleet.*Duplicate plate.*Second · Row 6/);
    expect(result.rows[1].errors.join(" ")).toMatch(/archived fleet.*Vehicle type.*Passenger seats.*Company-owned.*active provider.*contact number as text/);
    expect(result.rows[2].errors).toHaveLength(2);
    expect(result.rows.every(row => !row.input)).toBe(true);
  });

  it("rejects formulas with cached results, malformed headings and data without a heading", () => {
    const book = workbook([[{ formula: '"AA"', result: "AA" }, 8, "car", "company", "extra"]], ["License plate", "Passenger seats", "Vehicle type", "Vehicle type"]);
    const result = previewFleetWorkbook(book, [], []);
    expect(result.errors.join(" ")).toContain("duplicate column");
    expect(result.rows[0].input).toBeUndefined();
    expect(result.rows[0].errors.join(" ")).toMatch(/no heading.*license plate as text/);
  });

  it("accepts at most 100 actual vehicle rows and excludes hidden sheets and empty rows", () => {
    const book = workbook(Array.from({length: 100}, (_, i) => ["TK-" + i, "Car", 1, "company"]));
    const hidden = book.addWorksheet("Notes", { state: "hidden" });
    hidden.addRow(["Draft"]);
    const valid = previewFleetWorkbook(book, [], []);
    expect(valid.total).toBe(100);
    expect(valid.errors).toEqual([]);
    expect(valid.rows.every(row => !!row.input)).toBe(true);
    book.worksheets[0].getRow(500).values = ["TK-101", "Other", 999, "temporary"];
    expect(previewFleetWorkbook(book, [], []).errors.join(" ")).toContain("101 vehicles");
  });

  it("reads the exported workbook through the bounded archive parser", async () => {
    const bytes = await vehicleTemplate();
    const parsed = await readFleetWorkbook(new File([bytes], "fleet.xlsx"));
    expect(parsed.worksheets[0].getCell("A1").value).toBe("License plate");
  });

  it("rejects a real workbook with an oversized expanded entry", async () => {
    const book = workbook([["TK-32", "Van", 9, "company"]]);
    book.worksheets[0].getCell("A3").value = "x".repeat(9 * 1024 * 1024);
    const bytes = await book.xlsx.writeBuffer();
    await expect(readFleetWorkbook(new File([bytes], "fleet.xlsx"))).rejects.toThrow("expanded workbook is too large");
  });

  it("explains invalid file types and damaged workbooks", async () => {
    await expect(readFleetWorkbook(new File(["data"], "fleet.csv"))).rejects.toThrow(".xlsx");
    await expect(readFleetWorkbook(new File(["data"], "fleet.xlsx"))).rejects.toThrow("could not be read");
  });
});
