import { validateWorkbookArchive } from "./fleet-workbook-archive";
import type { CellValue, Row, Workbook } from "exceljs";
import { plateKey } from "./demo-trip-assignment";
import { ownershipLabels, vehicleTypes } from "./fleet-labels";
import type { ServiceProvider } from "./types";
import type { FleetVehicle, VehicleInput } from "./use-fleet";

export const vehicleColumns = {
  plate: "License plate",
  type: "Vehicle type",
  capacity: "Passenger seats",
  ownership: "Vehicle ownership",
  provider: "Service provider",
  phone: "Contact number",
} as const;
type Column = keyof typeof vehicleColumns;
type Values = Record<Column, string>;
type Cells = Partial<Record<Column, CellValue>>;
export type FleetImportRow = {
  location: string;
  values: Values;
  errors: string[];
  input?: VehicleInput;
};
export type FleetImportPreview = { rows: FleetImportRow[]; errors: string[]; total: number };
const required: Column[] = ["plate", "type", "capacity"];
const columns = Object.keys(vehicleColumns) as Column[];
const clean = (value: string) => value.trim().toLowerCase();
const isBlank = (value: CellValue) => value == null || (typeof value === "string" && !value.trim());

function display(value: CellValue | undefined): string {
  if (value == null) return "";
  if (typeof value === "string" || typeof value === "number") return String(value).trim();
  return "(invalid cell type)";
}

function choice<T extends string>(text: string, labels: Record<T, string>): T | undefined {
  return (Object.keys(labels) as T[]).find(key => clean(key) === clean(text) || clean(labels[key]) === clean(text));
}

function hasData(row: Row) {
  let found = false;
  row.eachCell(cell => { if (!isBlank(cell.value)) found = true; });
  return found;
}

export function previewFleetWorkbook(workbook: Workbook, fleet: Pick<FleetVehicle, "licensePlate" | "active">[], providers: ServiceProvider[]): FleetImportPreview {
  const preview: FleetImportPreview = { rows: [], errors: [], total: 0 };
  const plates = new Map(fleet.map(vehicle => [plateKey(vehicle.licensePlate), vehicle]));
  const occurrences = new Map<string, FleetImportRow[]>();
  const populatedSheets = workbook.worksheets.filter(sheet => sheet.state === "visible" && sheet.actualRowCount > 0);
  for (const sheet of populatedSheets) {
    const header = sheet.getRow(1);
    const positions = new Map<Column, number>();
    header.eachCell((cell, position) => {
      if (isBlank(cell.value)) return;
      const label = display(cell.value);
      const column = columns.find(key => clean(vehicleColumns[key]) === clean(label));
      if (!column) preview.errors.push(`${sheet.name} · Row 1: unrecognized column “${label}”.`);
      else if (positions.has(column)) preview.errors.push(`${sheet.name} · Row 1: duplicate column “${vehicleColumns[column]}”.`);
      else positions.set(column, position);
    });
    for (const key of required) {
      if (!positions.has(key)) preview.errors.push(`${sheet.name} · Row 1: missing “${vehicleColumns[key]}”.`);
    }
    sheet.eachRow((row, number) => {
      if (number === 1 || !hasData(row)) return;
      preview.total++;
      if (preview.rows.length >= 100) return;
      const cells: Cells = {};
      const values = {} as Values;
      for (const key of columns) {
        const position = positions.get(key);
        cells[key] = position === undefined ? null : row.getCell(position).value;
        values[key] = display(cells[key]);
      }
      const location = populatedSheets.length > 1 ? `${sheet.name} · Row ${number}` : `Row ${number}`;
      const item: FleetImportRow = { location, values, errors: [] };
      preview.rows.push(item);
      row.eachCell((cell, index) => {
        if (!isBlank(cell.value) && isBlank(header.getCell(index).value)) item.errors.push(`Column ${cell.col} has data but no heading.`);
      });
      const plate = values.plate;
      const key = plateKey(plate);
      if (typeof cells.plate !== "string" || !key || plate.length > 40) item.errors.push("Enter a license plate as text, up to 40 characters.");
      else {
        const existing = plates.get(key);
        if (existing) item.errors.push(`Plate already exists in the ${existing.active ? "active" : "archived"} fleet.`);
        const matches = occurrences.get(key) ?? [];
        matches.push(item);
        occurrences.set(key, matches);
      }
      const vehicleType = choice(values.type, vehicleTypes);
      if (!vehicleType) item.errors.push("Vehicle type must be Van, Car, Pickup or Other.");
      const capacity = Number(values.capacity);
      if (!/^\d+$/.test(values.capacity) || !Number.isInteger(capacity) || capacity < 1 || capacity > 999) item.errors.push("Passenger seats must be a whole number from 1 to 999.");
      if (!values.ownership) values.ownership = ownershipLabels.company;
      const ownership = choice(values.ownership, ownershipLabels);
      if (!ownership) item.errors.push("Choose Company-owned, Regularly hired or Temporary.");
      const matching = values.provider ? providers.filter(p => p.active && clean(p.companyName) === clean(values.provider)) : [];
      if (values.provider && matching.length !== 1) item.errors.push("Service provider must match one active provider by company name.");
      if (values.phone && (typeof cells.phone !== "string" || values.phone.length > 40)) item.errors.push("Enter the contact number as text, up to 40 characters, to preserve leading zeros.");
      if (!item.errors.length && vehicleType && ownership) item.input = { licensePlate: plate, vehicleType, capacity, ownership,
        providerId: matching[0]?.id ?? null, contactNumber: values.phone || null, active: true };
    });
  }
  for (const matches of Array.from(occurrences.values())) {
    if (matches.length < 2) continue;
    const locations = matches.map(item => item.location).join(", ");
    for (const item of matches) {
      item.errors.push(`Duplicate plate in workbook (${locations}).`);
      delete item.input;
    }
  }
  if (!preview.total) preview.errors.push("Enter at least one vehicle on a visible worksheet.");
  if (preview.total > 100) preview.errors.push(`This workbook contains ${preview.total} vehicles. Use up to 100 per import. The first 100 are shown.`);
  return preview;
}

export async function readFleetWorkbook(file: File): Promise<Workbook> {
  if (!file.name.toLowerCase().endsWith(".xlsx")) throw new Error("Choose an Excel .xlsx workbook.");
  if (file.size > 10 * 1024 * 1024) throw new Error("Choose a workbook no larger than 10 MB.");
  const ExcelJS = (await import("exceljs/dist/exceljs.bare.min.js")).default;
  const workbook = new ExcelJS.Workbook();
  const bytes = await file.arrayBuffer();
  await validateWorkbookArchive(bytes);
  try { await workbook.xlsx.load(bytes); }
  catch { throw new Error("This workbook could not be read. Export it as an unencrypted .xlsx file and try again."); }
  return workbook;
}

export async function vehicleTemplate() {
  const ExcelJS = (await import("exceljs/dist/exceljs.bare.min.js")).default;
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Vehicles", { views: [{state: "frozen", ySplit: 1}] });
  sheet.columns = columns.map(key => ({ header: vehicleColumns[key], width: key === "provider" ? 32 : 23 }));
  const header = sheet.getRow(1);
  header.font = { bold: true, color: {argb: "FFFFFFFF"} };
  header.fill = {type: "pattern", pattern: "solid", fgColor: {argb: "FF973D16"}};
  header.height = 22;
  sheet.getColumn(1).numFmt = "@";
  sheet.getColumn(6).numFmt = "@";
  sheet.getCell("D1").note = "Optional. Blank ownership defaults to Company-owned.";
  sheet.getCell("E1").note = "Optional. Enter an active service provider's company name.";
  sheet.getCell("F1").note = "Optional. Keep this column formatted as text.";
  for (let row = 2; row <= 101; row++) {
    sheet.getCell(row, 2).dataValidation = { type: "list", formulae: [`"${Object.values(vehicleTypes).join(",")}"`], showErrorMessage: true, error: "Choose a vehicle type." };
    sheet.getCell(row, 3).dataValidation = { type: "whole", operator: "between", formulae: [1, 999], showErrorMessage: true, error: "Enter 1 to 999 passenger seats." };
    sheet.getCell(row, 4).dataValidation = { type: "list", formulae: [`"${Object.values(ownershipLabels).join(",")}"`], showErrorMessage: true, error: "Choose an ownership class." };
  }
  return workbook.xlsx.writeBuffer();
}
