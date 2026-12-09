"use client";

import { useState, type DragEvent, type ReactNode } from "react";
import { BusFront, GripVertical, Plus, UsersRound } from "lucide-react";
import { getBangkokDateString } from "@/lib/date-format";
import { groupPlanningPassengers } from "@/lib/planning-passenger-groups";
import { useFleet, plateKey, type FleetVehicle } from "@/lib/use-fleet";
import { useTransportPlanning } from "@/lib/use-transport-planning";
import type { PlanningDay, PlanningPassenger, PlanningRun } from "@/lib/transport-planning";
import { FleetVehiclePicker } from "./fleet-vehicle-picker";
import { PageHeader } from "./page-header";
import { PlanningRecommendations } from "./planning-recommendations";
import { TransportOrders } from "./transport-orders";
import { Button, Card, Field, Input, Select } from "./ui";

type Draft = { version: number; runs: PlanningRun[] };
type Extension = (context: { day: PlanningDay; runs: PlanningRun[]; change: (runs: PlanningRun[]) => void }) => ReactNode;
const dragType = "application/x-tokin-riders";

function issueFor(run: PlanningRun, runs: PlanningRun[], day: PlanningDay, vehicles: FleetVehicle[]) {
  const vehicle = vehicles.find(item => item.id === run.vehicleId);
  if (!vehicle?.active) return "Select an active fleet vehicle.";
  const excess = run.passengerKeys.length - vehicle.capacity;
  if (excess > 0) return `Over capacity by ${excess}. Add another vehicle run and move ${excess} passenger${excess === 1 ? "" : "s"} to it.`;
  if (!run.passengerKeys.length) return "Add at least one passenger or remove this run.";
  if (!run.startTime || !run.endTime || run.startTime >= run.endTime) return "Enter a departure time before the end time.";
  if (!run.pickup.trim() || !run.destination.trim()) return "Enter the pickup and destination.";
  if (run.driverPhone.trim() && !run.driverName.trim()) return "Enter a driver name for this phone number.";
  const others = [...day.busy, ...runs.filter(other => other.id !== run.id)];
  const overlap = others.filter(other => other.startTime < run.endTime && run.startTime < other.endTime);
  if (overlap.some(other => other.vehicleId === run.vehicleId || ("licensePlate" in other && plateKey(other.licensePlate) === plateKey(vehicle.licensePlate))))
    return "This vehicle has an overlapping trip. Change its time or vehicle.";
  const name = run.driverName.trim().toLowerCase();
  if (name && overlap.some(other => other.driverName?.trim().toLowerCase() === name))
    return "This driver has an overlapping trip. Change the driver or time.";
  return "";
}

export function TransportPlanning({ sqlServer, extension }: { sqlServer: boolean; extension?: Extension }) {
  const [date, setDate] = useState(() => getBangkokDateString());
  const [draft, setDraft] = useState<Draft>();
  const [selected, setSelected] = useState<string[]>([]);
  const [target, setTarget] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const planner = useTransportPlanning(sqlServer, date);
  const fleet = useFleet(sqlServer);
  const day = planner.day?.serviceDate === date ? planner.day : undefined;
  const runs = draft?.runs ?? day?.runs ?? [];
  const passengers = day?.passengers ?? [];
  const assigned = new Set(runs.flatMap(run => run.passengerKeys));
  const available = passengers.filter(p => !assigned.has(p.key));
  const groups = groupPlanningPassengers(available);
  const issues = runs.map(run => day ? issueFor(run, runs, day, fleet.vehicles) : "");
  function change(next: PlanningRun[]) {
    if (!day || saving) return;
    setDraft({ version: draft?.version ?? day.version, runs: next });
    setNotice("");
    setError("");
  }
  function edit(id: string, patch: Partial<PlanningRun>) {
    change(runs.map(run => run.id === id ? { ...run, ...patch } : run));
  }
  function move(keys: string[], id: string) {
    if (!keys.length || (id && !runs.some(run => run.id === id))) return;
    const valid = new Set(keys.filter(key => passengers.some(p => p.key === key)));
    if (!valid.size) return;
    change(runs.map(run => {
      const kept = run.passengerKeys.filter(key => !valid.has(key));
      return { ...run, passengerKeys: run.id === id ? kept.concat(Array.from(valid)) : kept };
    }));
    setSelected([]);
  }
  function drop(event: DragEvent, id: string) {
    event.preventDefault();
    const raw = event.dataTransfer.getData(dragType);
    if (raw) {
      try { const keys: unknown = JSON.parse(raw); if (Array.isArray(keys)) move(keys.filter(k => typeof k === "string"), id); }
      catch { /* Ignore unrelated drag data. */ }
    }
  }
  function dragOver(event: DragEvent) {
    if (event.dataTransfer.types.includes(dragType)) event.preventDefault();
  }
  function addRun() {
    const first = passengers.find(p => selected.includes(p.key)) ?? available[0];
    const id = crypto.randomUUID();
    change([...runs.map(run => ({ ...run, passengerKeys: run.passengerKeys.filter(k => !selected.includes(k)) })),
      { id, vehicleId: "", startTime: first?.startTime ?? "08:00", endTime: first?.endTime ?? "09:00", pickup: first?.pickup ?? "",
        destination: first?.destination ?? "", driverName: "", driverPhone: "", passengerKeys: selected }]);
    setSelected([]);
    setTarget(id);
  }
  async function save() {
    if (!draft || saving || issues.some(Boolean)) return;
    setSaving(true);
    setError("");
    try {
      await planner.save(draft.runs, draft.version);
      setDraft(undefined);
      setSelected([]);
      setNotice("Transport plan saved.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to save the plan."); }
    finally { setSaving(false); }
  }
  function discard() {
    if (draft && !window.confirm("Discard the unsaved changes to this plan?")) return false;
    setDraft(undefined); setSelected([]); setTarget(""); setError(""); setNotice("");
    return true;
  }
  function passengerRow(p: PlanningPassenger, inRun: boolean) {
    const checked = selected.includes(p.key);
    return <li key={p.key} draggable={!saving} onDragStart={e => {
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData(dragType, JSON.stringify(checked ? selected : [p.key]));
    }} className="flex min-w-0 items-center justify-between gap-2 border-t border-line px-3 py-1.5">
      <label className="flex min-h-9 min-w-0 cursor-pointer items-center gap-2 text-sm">
        <GripVertical aria-hidden className="hidden size-4 shrink-0 text-slate-400 lg:block" />
        <input type="checkbox" className="size-4 shrink-0 accent-brand-600" checked={checked}
          onChange={() => setSelected(checked ? selected.filter(k => k !== p.key) : [...selected, p.key])} />
        <span className="break-words">{p.name}{inRun && <small className="block text-slate-600">{p.bookingNo}</small>}</span>
      </label>
      {inRun && <Button size="sm" variant="ghost" aria-label={`Remove ${p.name} from run`} onClick={() => move([p.key], "")}>Remove</Button>}
    </li>;
  }
  return <div className="min-w-0 space-y-4">
    <PageHeader title="Transport Planning" description="Group passengers into vehicle runs for the service day."
      action={<Button disabled={!draft || saving || issues.some(Boolean)} onClick={() => void save()}>{saving ? "Saving…" : "Save plan"}</Button>} />
    <div className="flex flex-wrap items-center gap-3"><div className="w-48"><Field label="Service date"><Input type="date" value={date} disabled={saving || planner.loading}
      onChange={e => { if (e.target.value && e.target.value !== date && discard()) setDate(e.target.value); }} /></Field></div>
      {day && <span className="text-sm text-slate-600">{available.length} unassigned · {assigned.size} planned</span>}
      {day && <a href="#planning-recommendations" className="text-sm font-medium text-brand-700 underline">Review recommendations</a>}
      {day && <a href="#transport-orders" className="text-sm font-medium text-brand-700 underline">Transport orders</a>}
      {draft && <Button size="sm" variant="ghost" disabled={saving} onClick={() => { if (discard()) void planner.refresh(); }}>Discard changes</Button>}
    </div>
    {notice && <p role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-800">{notice}</p>}
    {(error || planner.error || fleet.error) && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error || planner.error?.message || fleet.error?.message}
      <button className="ml-2 underline" disabled={saving} onClick={() => { if (discard()) { void planner.refresh(); void fleet.retry(); } }}>Reload plan</button></p>}
    {planner.loading && !day && <p role="status">Loading transport plan…</p>}
    {day && <fieldset disabled={saving} className="min-w-0 space-y-4">
      {extension?.({ day, runs, change })}
      {selected.length > 0 && <div className="flex flex-wrap items-center gap-2 rounded-lg border border-brand-200 bg-brand-50 p-3">
        <strong className="text-sm">{selected.length} selected</strong>
        <div className="min-w-40 flex-1 sm:max-w-xs"><Field label="Move passengers to"><Select value={target} onChange={e => setTarget(e.target.value)}>
          <option value="">Unassigned passengers</option>{runs.map((run, i) => <option key={run.id} value={run.id}>Run {i + 1} · {fleet.vehicles.find(v => v.id === run.vehicleId)?.licensePlate ?? "Choose vehicle"}</option>)}
        </Select></Field></div>
        <Button size="sm" onClick={() => move(selected, target)}>Move selected</Button>
        <Button size="sm" variant="secondary" onClick={addRun}>New run with selected</Button>
        <Button size="sm" variant="ghost" onClick={() => setSelected([])}>Clear</Button>
      </div>}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(15rem,0.85fr)_minmax(0,1.5fr)]">
        <Card className="min-w-0 p-4" role="region" aria-label="Unassigned passengers" onDragOver={dragOver} onDrop={e => drop(e, "")}>
          <h2 className="mb-3 flex items-center gap-2 font-semibold"><UsersRound className="size-5 text-brand-700" />Unassigned passengers</h2>
          {available.length === 0 && <p className="text-sm text-slate-600">No unassigned passengers for this day.</p>}
          <div className="space-y-3">{groups.map(route => <section key={route.firstKey}
            aria-label={`${route.destination || "Destination pending"} departures ${route.firstDeparture}`}
            className="space-y-2 border-t border-line pt-3">
            <h3 className="break-words text-sm font-semibold">{route.destination || "Destination pending"}</h3>
            <p className="text-xs text-slate-600">Departing {route.firstDeparture || "at an unconfirmed time"}{route.lastDeparture !== route.firstDeparture && ` – ${route.lastDeparture}`}</p>
            {Array.from(route.bookings.values()).map(group => {
            const first = group[0];
            const keys = group.map(p => p.key);
            const allSelected = keys.every(k => selected.includes(k));
            return <div key={first.bookingId} className="overflow-hidden rounded-md border border-line">
              <div className="space-y-1 bg-surface-2 p-3 text-sm">
                <label className="flex items-center gap-2 font-semibold"><input type="checkbox" aria-label={`Select booking ${first.bookingNo}`} checked={allSelected}
                  className="size-4 accent-brand-600" onChange={() => setSelected([...selected.filter(k => !keys.includes(k)), ...(allSelected ? [] : keys)])}/>{first.bookingNo}</label>
                <p className="break-words">From {first.pickup}</p><p className="text-xs text-slate-600">{first.startTime} – {first.endTime}</p>
              </div><ul>{group.map(p => passengerRow(p, false))}</ul>
            </div>;
          })}</section>)}</div>
        </Card>
        <section aria-label="Vehicle runs" className="min-w-0 space-y-3">
          <div className="flex items-center justify-between gap-2"><h2 className="flex items-center gap-2 font-semibold"><BusFront className="size-5 text-brand-700"/>Vehicle runs</h2>
            <Button size="sm" variant="secondary" onClick={addRun}><Plus className="size-4"/>Add run</Button></div>
          {!runs.length && <div className="rounded-lg border border-dashed border-line-2 bg-white p-5 text-sm text-slate-600">Add a run to assign a vehicle and passengers.</div>}
          {runs.map((run, index) => {
            const vehicle = fleet.vehicles.find(v => v.id === run.vehicleId);
            const riders = run.passengerKeys.map(key => passengers.find(p => p.key === key)).filter((p): p is PlanningPassenger => !!p);
            return <Card key={run.id} role="region" aria-label={`Run ${index + 1}`} onDragOver={dragOver} onDrop={e => drop(e, run.id)} className="min-w-0 p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h3 id={`run-${run.id}`} tabIndex={-1} className="scroll-mt-20 font-semibold">Run {index + 1}</h3>
                <Button size="sm" variant="ghost" onClick={() => { change(runs.filter(r => r.id !== run.id)); if (target === run.id) setTarget(""); }}>Remove run</Button></div>
              <FleetVehiclePicker sqlServer={sqlServer} value={run.vehicleId} onSelect={v => edit(run.id, { vehicleId: v?.id ?? "" })} />
              <div className="my-3 grid min-w-0 gap-2 sm:grid-cols-2">
                {([["startTime", "Departure", "time"], ["endTime", "End time", "time"], ["pickup", "Pickup", "text"], ["destination", "Destination", "text"],
                  ["driverName", "Driver name (optional)", "text"], ["driverPhone", "Driver phone (optional)", "tel"]] as const).map(([key, label, type]) =>
                  <Field key={key} label={label}><Input type={type} value={run[key]} onChange={e => edit(run.id, { [key]: e.target.value })}/></Field>)}
              </div>
              <div className="overflow-hidden rounded-md border border-line">
                <div className="bg-surface-2 px-3 py-2 text-sm font-semibold">{riders.length} occupied{vehicle && ` · ${Math.max(0, vehicle.capacity - riders.length)} seats remaining`}</div>
                <ul>{riders.map(p => passengerRow(p, true))}</ul>
                {!riders.length && <p className="p-3 text-sm text-slate-600">Select passengers to move here, or drag them onto this run.</p>}
              </div>
              {issues[index] && <p role="status" className="mt-2 text-sm font-medium text-amber-800">{issues[index]}</p>}
            </Card>;
          })}
        </section>
      </div>
      <PlanningRecommendations key={date} sqlServer={sqlServer} day={day} runs={runs} vehicles={fleet.vehicles}
        providerNames={new Map(fleet.providers.map(p => [p.id, p.companyName]))}
        onUse={suggestion => {
          const { reason: _reason, ...proposed } = suggestion;
          const id = crypto.randomUUID();
          change([...runs, { ...proposed, id, driverName: "", driverPhone: "" }]);
          setSelected([]);
          setTarget(id);
          requestAnimationFrame(() => document.getElementById(`run-${id}`)?.focus());
        }} />
      <TransportOrders key={`${date}-${day.version}-${Boolean(draft)}`} sqlServer={sqlServer} day={day} dirty={Boolean(draft)}
        vehicles={fleet.vehicles} providerNames={new Map(fleet.providers.map(p => [p.id, p.companyName]))} />
    </fieldset>}
  </div>;
}
