"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Workbook } from "exceljs";
import type { FleetVehicle, VehicleInput } from "@/lib/use-fleet";
import type { ServiceProvider } from "@/lib/types";
import { previewFleetWorkbook, readFleetWorkbook, vehicleTemplate } from "@/lib/fleet-workbook";
import { Button } from "./ui";

export function VehicleImportDialog({ vehicles, providers, importVehicles, onClose, onImported }: {
  vehicles: FleetVehicle[]; providers: ServiceProvider[];
  importVehicles: (rows: VehicleInput[]) => Promise<void>;
  onClose: () => void; onImported: (count: number) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const generation = useRef(0);
  const committing = useRef(false);
  const [workbook, setWorkbook] = useState<Workbook>();
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const preview = useMemo(() => workbook ? previewFleetWorkbook(workbook, vehicles, providers) : undefined, [workbook, vehicles, providers]);
  const invalid = preview?.rows.filter(row => row.errors.length > 0).length ?? 0;
  const canImport = preview && !preview.errors.length && !invalid && preview.total > 0 && !saving && !reading;
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => { generation.current++; element?.close(); };
  }, []);

  async function load(file?: File) {
    const current = ++generation.current;
    setWorkbook(undefined);
    setError("");
    setReading(!!file);
    if (!file) return;
    try {
      const parsed = await readFleetWorkbook(file);
      if (current === generation.current) setWorkbook(parsed);
    } catch (cause) {
      if (current === generation.current) setError(cause instanceof Error ? cause.message : "Unable to read this workbook.");
    } finally {
      if (current === generation.current) setReading(false);
    }
  }
  async function download() {
    try {
      const bytes = await vehicleTemplate();
      const url = URL.createObjectURL(new Blob([bytes], {type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}));
      const link = document.createElement("a");
      link.href = url; link.download = "TOKIN-vehicle-import.xlsx";
      document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { setError("Unable to download the template. Try again."); }
  }
  async function confirm() {
    if (!preview || !canImport || committing.current) return;
    const rows = preview.rows.flatMap(row => row.input ? [row.input] : []);
    if (rows.length !== preview.total) return;
    committing.current = true;
    setSaving(true); setError("");
    try {
      await importVehicles(rows);
      onImported(rows.length);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to import vehicles."); }
    finally { committing.current = false; setSaving(false); }
  }
  return <dialog ref={dialog} aria-labelledby="vehicle-import-title" onCancel={event => {
    event.preventDefault(); if (!committing.current) onClose();
  }} className="fixed inset-0 m-auto max-h-[92dvh] w-[min(48rem,calc(100%-1.5rem))] overflow-y-auto rounded-lg border border-line bg-white p-4 text-ink backdrop:bg-black/35 sm:p-6">
    <div className="space-y-4">
      <h2 id="vehicle-import-title" className="text-xl font-semibold">Import vehicles from Excel</h2>
      <p className="text-sm text-slate-600">Add 1–100 new vehicles from the visible worksheets in an .xlsx file. Use an active provider’s company name and keep contact numbers formatted as text.</p>
      <Button variant="secondary" disabled={saving} onClick={() => void download()}>Download template</Button>
      <div><label htmlFor="vehicle-import-file" className="mb-1 block text-sm font-semibold">Excel workbook</label>
        <input id="vehicle-import-file" type="file" accept=".xlsx" disabled={saving}
          className="block w-full min-w-0 max-w-full rounded-md border border-line bg-white p-2 text-sm file:mr-2 file:rounded file:border-0 file:bg-surface-2 file:px-2 file:py-1.5 file:text-ink"
          onChange={event => void load(event.currentTarget.files?.[0])}/></div>
      {reading && <p role="status" className="text-sm">Reading workbook…</p>}
      {preview && <section aria-label="Import preview" className="min-w-0 space-y-2">
        <h3 className="font-semibold">Import preview</h3>
        <p role="status" className="text-sm">{preview.total} vehicle{preview.total === 1 ? "" : "s"} found{invalid ? ` · ${invalid} row${invalid === 1 ? "" : "s"} to correct` : ""}</p>
        {!!preview.errors.length && <ul role="alert" className="list-disc space-y-1 rounded-md bg-red-50 py-2 pl-7 pr-3 text-sm text-red-800">{preview.errors.map((message, index) => <li key={index}>{message}</li>)}</ul>}
        <ul aria-label="Vehicle rows" className="divide-y divide-line rounded-md border border-line">
          {preview.rows.map(row => <li key={row.location} className="space-y-1 break-words p-3 text-sm">
            <div className="flex flex-wrap items-baseline gap-x-2"><span className="text-xs text-slate-600">{row.location}</span><strong>{row.values.plate || "Missing plate"}</strong></div>
            <p>{row.values.type || "No type"} · {row.values.capacity || "—"} seats · {row.values.ownership || "No ownership"}</p>
            {(row.values.provider || row.values.phone) && <p className="text-slate-600">{[row.values.provider, row.values.phone].filter(Boolean).join(" · ")}</p>}
            {!!row.errors.length && <ul className="list-disc pl-5 text-red-800">{row.errors.map(message => <li key={message}>{message}</li>)}</ul>}
          </li>)}
        </ul>
      </section>}
      {error && <p role="alert" className="break-words rounded-md bg-red-50 p-2 text-sm text-red-800">{error}</p>}
      <div className="sticky bottom-0 flex flex-wrap justify-end gap-2 border-t border-line bg-white pt-3">
        <Button variant="secondary" disabled={saving} onClick={onClose}>Cancel</Button>
        <Button disabled={!canImport} onClick={() => void confirm()}>{saving ? "Importing…" : "Confirm import"}</Button>
      </div>
    </div>
  </dialog>;
}
