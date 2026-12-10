"use client";

import { useState } from "react";
import { VehicleImportDialog } from "./vehicle-import-dialog";
import { PageHeader } from "./page-header";
import { Field, Input, Select, Button } from "./ui";
import { ProviderEditor, VehicleEditor } from "./fleet-editor";
import { ownershipLabels, plateKey, useFleet, vehicleTypes, type FleetVehicle, type PreviousVehicle } from "@/lib/use-fleet";
import type { ServiceProvider } from "@/lib/types";

export function FleetDirectory({ sqlServer, mode }: { sqlServer: boolean; mode: "vehicles" | "providers" }) {
  const fleet = useFleet(sqlServer);
  const vehicles = mode === "vehicles";
  const [importing, setImporting] = useState(false);
  const [imported, setImported] = useState(0);
  const [search, setSearch] = useState("");
  const [active, setActive] = useState(true);
  const [editing, setEditing] = useState<string | null>(null);
  const [previous, setPrevious] = useState<PreviousVehicle>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const term = search.trim().toLowerCase();
  const matches = (...parts: string[]) => parts.some(part => part.toLowerCase().includes(term));
  const providerNames = new Map(fleet.providers.map(p => [p.id, p.companyName]));
  const vehicleRows = fleet.vehicles.filter(v => v.active === active && (
    (plateKey(term) && plateKey(v.licensePlate).includes(plateKey(term))) ||
    matches(v.licensePlate, vehicleTypes[v.vehicleType], ownershipLabels[v.ownership], providerNames.get(v.providerId ?? "") ?? "")))
    .sort((a, b) => a.licensePlate.localeCompare(b.licensePlate));
  const providerRows = fleet.providers.filter(p => p.active === active && matches(p.companyName, p.contactNumber ?? ""))
    .sort((a, b) => a.companyName.localeCompare(b.companyName));
  const pastRows = vehicles && active && plateKey(term) ? fleet.previousVehicles.filter(v => plateKey(v.licensePlate).includes(plateKey(term))) : [];
  async function toggle(record: FleetVehicle | ServiceProvider) {
    setBusy(true);
    setError("");
    try {
      if ("licensePlate" in record) await fleet.saveVehicle({ ...record, active: !record.active });
      else await fleet.saveProvider({ ...record, active: !record.active });
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to update record."); }
    finally { setBusy(false); }
  }
  const actions = (record: FleetVehicle | ServiceProvider) => <div className="flex gap-1">
    <Button variant="ghost" type="button" size="sm" disabled={busy} onClick={() => { setError(""); setEditing(record.id); }}>Edit</Button>
    <Button variant="ghost" type="button" size="sm" disabled={busy} onClick={() => void toggle(record)}>{record.active ? "Archive" : "Restore"}</Button>
  </div>;
  const close = () => { setEditing(null); setPrevious(undefined); };
  const saved = () => {
    if (editing === "new") { setSearch(""); setActive(true); }
    close();
  };
  return <div className="min-w-0 space-y-4">
    <PageHeader title={vehicles ? "Vehicles" : "Service Providers"}
      description={vehicles ? "Archive vehicles when they leave service. Their trip history stays available." : "Manage transport company contacts and their vehicles."}
      action={<>{vehicles && <Button variant="secondary" disabled={fleet.loading || !!fleet.error} onClick={() => { setImported(0); setImporting(true); }}>Import Excel</Button>}<Button type="button" size="lg" onClick={() => { setError(""); setEditing("new"); }}>{vehicles ? "Add vehicle" : "Add service provider"}</Button></>} />
    {vehicles && imported > 0 && <p role="status" className="rounded-md bg-green-50 p-3 text-sm text-green-800">{imported} vehicle{imported === 1 ? "" : "s"} imported.</p>}
    <div className="grid gap-3 sm:grid-cols-[minmax(15rem,26rem)_10rem]">
      <Field label={vehicles ? "Search vehicles" : "Search providers"}><Input type="search" value={search} onChange={event => setSearch(event.target.value)} /></Field>
      <Field label="Status"><Select value={active ? "active" : "archived"} onChange={e => setActive(e.target.value === "active")}>
        <option value="active">Active</option><option value="archived">Archived</option>
      </Select></Field>
    </div>
    {(error || fleet.error) && <p role="alert" className="text-sm text-red-700">{error || fleet.error?.message}
      {fleet.error && <button type="button" className="ml-2 underline" onClick={() => void fleet.retry()}>Retry</button>}</p>}
    <ul aria-label={vehicles ? "Vehicle directory" : "Provider directory"}
      className="divide-y divide-line rounded border border-line bg-white">
      {vehicles ? vehicleRows.map(v => <li key={v.id} className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 px-4 py-3">
        <div className="min-w-0 flex-1 basis-44"><strong className="block break-words text-base font-semibold">{v.licensePlate}</strong>
          <span className="text-sm text-slate-600">{vehicleTypes[v.vehicleType]} · {v.capacity} seats</span></div>
        <div className="min-w-0 flex-1 basis-40 break-words text-sm">{ownershipLabels[v.ownership]}
          {v.providerId && <span className="block text-slate-600">{providerNames.get(v.providerId)}</span>}
          {v.contactNumber && <span className="block text-slate-600">{v.contactNumber}</span>}</div>
        {actions(v)}</li>) : providerRows.map(p => {
        const plates = fleet.vehicles.filter(v => v.providerId === p.id && v.active).map(v => v.licensePlate);
        return <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0 flex-1 basis-44 break-words"><strong className="block font-semibold">{p.companyName}</strong>
            {p.contactNumber && <span className="block text-sm text-slate-600">{p.contactNumber}</span>}</div>
          <div className="min-w-0 flex-1 basis-40 break-words text-sm text-slate-600">{plates.length ? plates.join(", ") : "No active vehicles"}</div>
          {actions(p)}</li>;
      })}
      {pastRows.map(v => <li key={v.licensePlate} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div><strong className="block font-semibold">{v.licensePlate}</strong><span className="text-sm text-slate-600">Previously used · {v.vehicleType}</span></div>
        <Button type="button" variant="secondary" size="sm" onClick={() => { setPrevious(v); setEditing("new"); }}>Add to fleet</Button>
      </li>)}
      {!(vehicles ? vehicleRows : providerRows).length && !pastRows.length && !fleet.error && <li className="p-4 text-sm text-slate-600">
        {fleet.loading ? "Loading…" : vehicles ? "No vehicles found." : "No service providers found."}</li>}
    </ul>
    {importing && vehicles && <VehicleImportDialog vehicles={fleet.vehicles} providers={fleet.providers} importVehicles={fleet.importVehicles}
      onClose={() => setImporting(false)} onImported={count => { setImported(count); setSearch(""); setActive(true); setImporting(false); }}/>}
    {editing && (vehicles
      ? <VehicleEditor sqlServer={sqlServer} previous={previous} vehicle={fleet.vehicles.find(v => v.id === editing)} onClose={close} onSaved={saved} />
      : <ProviderEditor sqlServer={sqlServer} provider={fleet.providers.find(p => p.id === editing)} onClose={close} onSaved={saved} />)}
  </div>;
}
