"use client";

import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode } from "react";
import { BusFront, ChevronDown, GripVertical, Plus, UsersRound } from "lucide-react";
import { getBangkokDateString } from "@/lib/date-format";
import { groupPlanningPassengers } from "@/lib/planning-passenger-groups";
import { useFleet, plateKey, type FleetVehicle } from "@/lib/use-fleet";
import { useTransportPlanning } from "@/lib/use-transport-planning";
import type { PlanningDay, PlanningPassenger, PlanningRun } from "@/lib/transport-planning";
import { FleetVehiclePicker } from "./fleet-vehicle-picker";
import { PageHeader } from "./page-header";
import { PlanningRecommendations } from "./planning-recommendations";
import { TransportOrders } from "./transport-orders";
import { PlanningAssignmentDialog } from "./planning-assignment-dialog";
import { Button, Card, Field, Input } from "./ui";
import { FormFeedback, useGaConfirmation } from "./ga-feedback";

type Draft = { version: number; runs: PlanningRun[] };
type Extension = (context: { day: PlanningDay; runs: PlanningRun[]; change: (runs: PlanningRun[]) => void }) => ReactNode;
const tabNames = ["Passengers", "Runs", "Recommendations", "Orders"] as const;
type Tab = typeof tabNames[number];
const hashes: Record<Tab, string> = {
  Passengers: "planning-passengers", Runs: "planning-runs", Recommendations: "planning-recommendations", Orders: "transport-orders",
};

const dragType = "application/x-tokin-riders";
const groupKeyFor = (route: ReturnType<typeof groupPlanningPassengers>[number]) =>
  route.destination && /^([01]\d|2[0-3]):[0-5]\d$/.test(route.firstDeparture)
    ? JSON.stringify([route.destination, route.firstDeparture]) : route.firstKey;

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

export function TransportPlanning({ sqlServer, extension, initialDate, initialRequest }: {
  sqlServer: boolean; extension?: Extension; initialDate?: string; initialRequest?: string;
}) {
  const [date, setDate] = useState(() => initialDate ?? getBangkokDateString());
  const [draft, setDraft] = useState<Draft>();
  const [selected, setSelected] = useState<string[]>([]);
  const [tab, setTab] = useState<Tab>("Passengers");
  const [openRun, setOpenRun] = useState("");
  const [focusRun, setFocusRun] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const selectTrigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const fromHash = () => {
      const hash = window.location.hash.slice(1);
      setTab(tabNames.find(name => hashes[name] === hash) ?? "Passengers");
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    window.addEventListener("popstate", fromHash);
    return () => {
      window.removeEventListener("hashchange", fromHash);
      window.removeEventListener("popstate", fromHash);
    };
  }, []);
  useEffect(() => {
    if (!focusRun || tab !== "Runs") return;
    const element = document.getElementById(`run-${focusRun}`);
    element?.focus({ preventScroll: true });
    element?.scrollIntoView({ block: "start", behavior: "instant" });
    setFocusRun("");
  }, [tab, focusRun]);
  function activate(next: Tab) {
    setTab(next);
    window.history.replaceState(window.history.state, "", "#" + hashes[next]);
  }
  function showRun(id: string) {
    setOpenRun(id);
    setFocusRun(id);
    activate("Runs");
  }
  function tabKeys(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number;
    switch (event.key) {
      case "ArrowRight": next = (index + 1) % tabNames.length; break;
      case "ArrowLeft": next = (index + tabNames.length - 1) % tabNames.length; break;
      case "Home": next = 0; break;
      case "End": next = tabNames.length - 1; break;
      default: return;
    }
    event.preventDefault();
    activate(tabNames[next]);
    document.getElementById(`tab-${tabNames[next]}`)?.focus();
  }
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const confirmation = useGaConfirmation();
  const planner = useTransportPlanning(sqlServer, date);
  const fleet = useFleet(sqlServer);
  const day = planner.day?.serviceDate === date ? planner.day : undefined;
  const runs = draft?.runs ?? day?.runs ?? [];
  const passengers = day?.passengers ?? [];
  const assigned = new Set(runs.flatMap(run => run.passengerKeys));
  const available = passengers.filter(p => !assigned.has(p.key));
  const appliedRequest = useRef(false);
  useEffect(() => {
    if (!day || !initialRequest || appliedRequest.current) return;
    appliedRequest.current = true;
    const requested = day.passengers.filter(passenger => passenger.bookingId === initialRequest);
    const availableKeys = requested.filter(passenger => !day.runs.some(run => run.passengerKeys.includes(passenger.key)))
      .map(passenger => passenger.key);
    if (availableKeys.length) {
      setSelected(availableKeys);
      const unassigned = day.passengers.filter(passenger => !day.runs.some(run => run.passengerKeys.includes(passenger.key)));
      const requestedGroups = groupPlanningPassengers(unassigned).filter(group => group.bookings.has(initialRequest));
      setOpenGroups(Object.fromEntries(requestedGroups.map(group => [groupKeyFor(group), true])));
    }
    const run = day.runs.find(run => run.passengerKeys.some(key => key.startsWith(`${initialRequest}/`)));
    if (!availableKeys.length && run) {
      setOpenRun(run.id);
      setFocusRun(run.id);
      setTab("Runs");
    }
  }, [day, initialRequest]);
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
  function addRun(vehicleId = "") {
    const first = passengers.find(p => selected.includes(p.key)) ?? available[0];
    const id = crypto.randomUUID();
    change([...runs.map(run => ({ ...run, passengerKeys: run.passengerKeys.filter(k => !selected.includes(k)) })),
      { id, vehicleId, startTime: first?.startTime ?? "08:00", endTime: first?.endTime ?? "09:00", pickup: first?.pickup ?? "",
        destination: first?.destination ?? "", driverName: "", driverPhone: "", passengerKeys: selected }]);
    setSelected([]);
    showRun(id);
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
  function discard(after: () => void) {
    const discardDraft = () => {
      setDraft(undefined); setSelected([]); setOpenRun(""); setOpenGroups({}); setDialogOpen(false); setError(""); setNotice("");
      after();
    };
    if (!draft) { discardDraft(); return; }
    confirmation.confirm({ title: "Discard unsaved plan?", message: "Your unsaved run and passenger changes will be lost.",
      confirmLabel: "Discard changes", action: discardDraft, destructive: true });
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
  function seatLabel(run: PlanningRun, vehicle?: FleetVehicle) {
    const occupied = run.passengerKeys.length;
    return vehicle ? `${occupied} occupied · ${Math.max(0, vehicle.capacity - occupied)} seats remaining` : `${occupied} occupied`;
  }
  function renderRuns(compact: boolean) {
    return <section aria-label="Vehicle runs" className="min-w-0 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold"><BusFront className="size-5 text-brand-700" aria-hidden/>Vehicle runs</h2>
        <Button variant="secondary" onClick={() => addRun()}><Plus className="size-4" aria-hidden/>Add run</Button>
      </div>
      {!runs.length && <div className="rounded-lg border border-dashed border-line-2 bg-white p-4 text-sm text-slate-600">Add a run to assign a vehicle and passengers.</div>}
      {runs.map((run, index) => {
        const vehicle = fleet.vehicles.find(v => v.id === run.vehicleId);
        const riders = run.passengerKeys.map(key => passengers.find(p => p.key === key)).filter((p): p is PlanningPassenger => !!p);
        const expanded = openRun === run.id;
        return <Card key={run.id} role="region" aria-label={`Run ${index + 1}`} onDragOver={dragOver} onDrop={e => drop(e, run.id)}
          className="min-w-0 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-3 py-2">
            <div className="min-w-0 flex-1 basis-44">
              <h3 className="min-w-0 font-semibold">
                {compact ? <span>Run {index + 1} · {vehicle?.licensePlate ?? "Choose vehicle"}</span> :
                  <button id={`run-${run.id}`} type="button" aria-label={`Run ${index + 1}`} aria-expanded={expanded} aria-controls={`run-body-${run.id}`}
                    className="flex min-h-10 w-full scroll-mt-20 items-center gap-2 break-words text-left focus-visible:outline-brand-600"
                    onClick={() => setOpenRun(expanded ? "" : run.id)}>
                    <ChevronDown aria-hidden className={`size-4 shrink-0 text-brand-700 transition-transform ${expanded ? "" : "-rotate-90"}`}/>
                    <span>Run {index + 1} · {vehicle?.licensePlate ?? "Choose vehicle"}</span>
                  </button>}
              </h3>
              <p className="break-words text-sm text-slate-600">{run.startTime} – {run.endTime}{run.destination && ` · ${run.destination}`}</p>
            </div>
            {compact && <Button variant="ghost" size="sm" aria-label={`Edit run ${index + 1}`} onClick={() => showRun(run.id)}>Edit</Button>}
            <span className="rounded bg-surface-2 px-2 py-1 text-xs font-semibold">{seatLabel(run, vehicle)}</span>
          </div>
          {compact ? <details className="border-t border-line">
            <summary className="cursor-pointer px-3 py-2 text-sm text-slate-600">{riders.length} passenger{riders.length === 1 ? "" : "s"}</summary>
            <ul>{riders.map(p => passengerRow(p, true))}</ul>
          </details> :
            <div hidden={!expanded} id={`run-body-${run.id}`} className="space-y-3 border-t border-line p-3">
              {expanded && <><FleetVehiclePicker sqlServer={sqlServer} value={run.vehicleId} onSelect={v => edit(run.id, { vehicleId: v?.id ?? "" })}/>
              <div className="grid min-w-0 gap-2 sm:grid-cols-2">
                {([["startTime", "Departure", "time"], ["endTime", "End time", "time"], ["pickup", "Pickup", "text"], ["destination", "Destination", "text"],
                  ["driverName", "Driver name (optional)", "text"], ["driverPhone", "Driver phone (optional)", "tel"]] as const).map(([key, label, type]) =>
                  <Field key={key} label={label}><Input type={type} value={run[key]} onChange={e => edit(run.id, { [key]: e.target.value })}/></Field>)}
              </div>
              {riders.length ? <ul aria-label="Assigned passengers" className="overflow-hidden rounded-md border border-line">{riders.map(p => passengerRow(p, true))}</ul> :
                <p className="text-sm text-slate-600">Select passengers in the Passengers tab to add them to this run.</p>}
              <Button size="sm" variant="ghost" onClick={() => {
                change(runs.filter(r => r.id !== run.id));
                setOpenRun("");
                const removed = new Set(run.passengerKeys);
                setSelected(selected.filter(key => !removed.has(key)));
              }}>Remove run</Button></>}
            </div>}
          {issues[index] && <p className="border-t border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">{issues[index]}</p>}
        </Card>;
      })}
    </section>;
  }
  const issueIndex = issues.findIndex(Boolean);
  const hasSelection = Boolean(selected.length && (tab === "Runs" || tab === "Passengers"));
  const providerNames = new Map(fleet.providers.map(p => [p.id, p.companyName]));
  return <div className="min-w-0 space-y-3">
    <PageHeader title="Transport Planning" description="Group passengers into vehicle runs for the service day."/>
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2"><div className="w-44">
      <Field label="Service date"><Input type="date" value={date} disabled={saving || planner.loading}
        onChange={e => { const next = e.target.value; if (next && next !== date) discard(() => setDate(next)); }}/></Field></div>
      {day && <span className="text-sm text-slate-600">{available.length} unassigned · {assigned.size} planned</span>}
    </div>
    <FormFeedback>{notice}</FormFeedback>
    {(error || planner.error || fleet.error) && <FormFeedback error>{error || planner.error?.message || fleet.error?.message}
      <Button variant="ghost" size="sm" disabled={saving} onClick={() => discard(() => { void planner.refresh(); void fleet.retry(); })}>Reload plan</Button></FormFeedback>}
    {confirmation.dialog}
    {planner.loading && !day && <p role="status">Loading transport plan…</p>}
    {day && <>
      <div role="tablist" aria-label="Planning workspace" className="grid min-w-0 grid-cols-2 min-[375px]:grid-cols-[1fr_.65fr_1.45fr_.65fr] rounded-lg border border-line bg-white p-1 sm:inline-flex">
        {tabNames.map((name, i) => <button type="button" role="tab" id={`tab-${name}`} key={name}
          tabIndex={tab === name ? 0 : -1} aria-selected={tab === name} aria-controls={`panel-${name}`}
          className={`min-h-11 min-w-0 rounded-md px-0.5 text-xs font-semibold focus-visible:outline-brand-600 sm:px-4 sm:text-sm ${tab === name ? "bg-brand-50 text-brand-800 ring-1 ring-inset ring-brand-200" : "text-slate-600 hover:bg-surface-2"}`}
          onClick={() => activate(name)} onKeyDown={event => tabKeys(event, i)}>{name}</button>)}
      </div>
      <fieldset disabled={saving} className="min-w-0">
        {extension?.({ day, runs, change })}
        <div role="tabpanel" id="panel-Passengers" aria-labelledby="tab-Passengers" hidden={tab !== "Passengers"}>
          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
            <section role="region" aria-label="Unassigned passengers" onDragOver={dragOver} onDrop={e => drop(e, "")} className="min-w-0 space-y-2.5">
              <h2 className="flex min-h-10 items-center gap-2 font-semibold"><UsersRound className="size-5 text-brand-700" aria-hidden/>Unassigned passengers</h2>
              {!available.length && <p className="rounded-md border border-line bg-white p-4 text-sm text-slate-600">No unassigned passengers for this day.</p>}
              {groups.map((route, index) => {
                const bookings = Array.from(route.bookings.values());
                const groupKey = groupKeyFor(route);
                const expanded = openGroups[groupKey] ?? index === 0;
                const count = bookings.reduce((n, booking) => n + booking.length, 0);
                const range = route.firstDeparture === route.lastDeparture ? route.firstDeparture : `${route.firstDeparture} – ${route.lastDeparture}`;
                return <Card key={groupKey} role="region" aria-label={`${route.destination || "Destination pending"} departures ${route.firstDeparture}`} className="min-w-0 overflow-hidden">
                  <h3><button type="button" aria-expanded={expanded} aria-controls={`passenger-group-${index}`}
                    onClick={() => setOpenGroups({ ...openGroups, [groupKey]: !expanded })}
                    className="flex min-h-12 w-full items-center justify-between gap-2 p-3 text-left focus-visible:outline-brand-600">
                    <span className="flex min-w-0 items-center gap-2"><ChevronDown aria-hidden className={`size-4 shrink-0 text-brand-700 ${expanded ? "" : "-rotate-90"}`}/>
                      <span className="min-w-0"><strong className="block break-words text-sm">{route.destination || "Destination pending"}</strong>
                        <span className="block text-xs text-slate-600">{range || "Time pending"}</span></span></span>
                    <span className="shrink-0 text-xs text-slate-600">{count} passenger{count === 1 ? "" : "s"}</span>
                  </button></h3>
                  <div hidden={!expanded} id={`passenger-group-${index}`}>
                    {bookings.map(group => {
                      const first = group[0], keys = group.map(p => p.key);
                      const checked = keys.every(k => selected.includes(k));
                      return <div key={first.bookingId} className="border-t border-line">
                        <label className="flex min-h-11 items-center gap-2 bg-surface-2 px-3 py-1.5 text-sm">
                          <input type="checkbox" aria-label={`Select booking ${first.bookingNo}`} checked={checked} className="size-4 shrink-0 accent-brand-600"
                            onChange={() => setSelected([...selected.filter(k => !keys.includes(k)), ...(checked ? [] : keys)])}/>
                          <span className="min-w-0 break-words"><strong>{first.bookingNo}</strong><small className="block text-slate-600">{first.startTime} – {first.endTime} · From {first.pickup}</small></span>
                        </label><ul>{group.map(p => passengerRow(p, false))}</ul>
                      </div>;
                    })}
                  </div>
                </Card>;
              })}
            </section>
            <div className="hidden min-w-0 lg:block">{renderRuns(true)}</div>
          </div>
        </div>
        <div role="tabpanel" id="panel-Runs" aria-labelledby="tab-Runs" hidden={tab !== "Runs"}>{renderRuns(false)}</div>
        <div role="tabpanel" id="panel-Recommendations" aria-labelledby="tab-Recommendations" hidden={tab !== "Recommendations"}>
          <PlanningRecommendations active={tab === "Recommendations"} key={date} sqlServer={sqlServer} day={day} runs={runs} vehicles={fleet.vehicles} providerNames={providerNames}
            onUse={suggestion => {
              const { reason: _reason, ...proposed } = suggestion;
              const id = crypto.randomUUID();
              change([...runs, { ...proposed, id, driverName: "", driverPhone: "" }]);
              setSelected([]);
              showRun(id);
            }}/>
        </div>
        <div role="tabpanel" id="panel-Orders" aria-labelledby="tab-Orders" hidden={tab !== "Orders"}>
          <TransportOrders active={tab === "Orders"} key={`${date}-${day.version}-${Boolean(draft)}`} sqlServer={sqlServer} day={day} dirty={Boolean(draft)} vehicles={fleet.vehicles} providerNames={providerNames}/>
        </div>
      </fieldset>
      {(draft || hasSelection) && <div role="region" aria-label="Planning actions"
        className="sticky bottom-0 z-20 -mx-1 space-y-2 rounded-t-lg border border-line-2 bg-white px-3 py-2 pb-[max(.5rem,env(safe-area-inset-bottom))] shadow-lg">
        {hasSelection && <div className="flex flex-wrap items-center gap-2">
          <strong className="mr-auto text-sm">{selected.length} selected</strong>
          <Button variant="ghost" size="sm" disabled={saving} onClick={() => setSelected([])}>Clear</Button>
          <Button ref={selectTrigger} size="sm" variant="secondary" disabled={saving} onClick={() => setDialogOpen(true)}>Assign passengers</Button>
        </div>}
        {draft && <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 basis-full sm:flex-1 sm:basis-24"><strong className="block text-sm">Unsaved changes</strong>
            {issueIndex >= 0 && <button type="button" id="plan-validation" className="break-words text-left text-xs text-amber-900 underline"
              onClick={() => showRun(runs[issueIndex].id)}>Run {issueIndex + 1} · {issues[issueIndex]}</button>}
          </div>
          <Button variant="ghost" size="sm" className="ml-auto" disabled={saving} onClick={() => discard(() => void planner.refresh())}>Discard changes</Button>
          <Button size="sm" disabled={saving || issueIndex >= 0} aria-describedby={issueIndex >= 0 ? "plan-validation" : undefined}
            onClick={() => void save()}>{saving ? "Saving…" : "Save plan"}</Button>
          <span className="sr-only" role="status">{issueIndex >= 0 ? `Run ${issueIndex + 1}. ${issues[issueIndex]}` : "Plan ready to save."}</span>
        </div>}
      </div>}
      {dialogOpen && <PlanningAssignmentDialog selected={selected} runs={runs} vehicles={fleet.vehicles} sqlServer={sqlServer}
        onClose={() => { setDialogOpen(false); requestAnimationFrame(() => selectTrigger.current?.focus()); }}
        onAssign={(target, vehicleId) => {
          setDialogOpen(false);
          if (target === "new") addRun(vehicleId);
          else {
            move(selected, target);
            if (target) showRun(target);
            else { activate("Passengers"); requestAnimationFrame(() => document.getElementById("tab-Passengers")?.focus()); }
          }
        }}/>}
    </>}
  </div>;
}
