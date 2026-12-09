"use client";

import { useState, type FormEvent } from "react";
import { Route } from "lucide-react";
import { recommendRuns, routeKey, type PlanningSuggestion, type VerifiedRoute } from "@/lib/planning-recommendations";
import { usePlanningEvidence } from "@/lib/use-planning-evidence";
import type { PlanningDay, PlanningRun } from "@/lib/transport-planning";
import type { FleetVehicle } from "@/lib/use-fleet";
import { Button, Card, Field, Input } from "./ui";

const blankRoute: VerifiedRoute = { pickup: "", destinationA: "", destinationB: "" };

export function PlanningRecommendations({ active, sqlServer, day, runs, vehicles, providerNames, onUse }: {
  active: boolean; sqlServer: boolean; day: PlanningDay; runs: PlanningRun[]; vehicles: FleetVehicle[];
  providerNames: Map<string, string>; onUse: (suggestion: PlanningSuggestion) => void;
}) {
  const { evidence, error, verify } = usePlanningEvidence(sqlServer, day.serviceDate, active);
  const [route, setRoute] = useState(blankRoute);
  const [busy, setBusy] = useState(false);
  const [warning, setWarning] = useState("");
  const [expanded, setExpanded] = useState(false);
  const suggestions = active && evidence ? recommendRuns(day, runs, vehicles, evidence) : [];
  const passengers = new Map(day.passengers.map(p => [p.key, p]));
  const canVerify = routeKey(route.pickup) && routeKey(route.destinationA) && routeKey(route.destinationB) &&
    routeKey(route.destinationA) !== routeKey(route.destinationB);
  async function saveRoute(pair: VerifiedRoute, active: boolean) {
    if (busy) return;
    setWarning("");
    setBusy(true);
    try {
      await verify({ ...pair, active });
      if (active) setRoute(blankRoute);
    } catch (cause) { setWarning(cause instanceof Error ? cause.message : "Unable to update this route."); }
    finally { setBusy(false); }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (canVerify) void saveRoute(route, true);
  }
  return <Card id="planning-recommendations" role="region" aria-label="Recommendations" className="min-w-0 scroll-mt-20 p-4">
    <h2 className="mb-3 flex items-center gap-2 font-semibold"><Route className="size-5 text-brand-700" aria-hidden/>Recommendations</h2>
    {error ? <p role="alert" className="text-sm text-red-700">{error.message}</p>
      : !evidence ? <p role="status" className="text-sm text-slate-600">Loading route history…</p>
      : !suggestions.length ? <p className="text-sm text-slate-600">No suggested runs for the remaining passengers.</p>
      : <ul aria-label="Suggested runs" className="divide-y divide-line rounded-md border border-line">
        {(expanded ? suggestions : suggestions.slice(0, 3)).map(s => {
          const v = vehicles.find(vehicle => vehicle.id === s.vehicleId);
          const provider = providerNames.get(v?.providerId ?? "");
          return <li key={s.passengerKeys[0]} className="flex flex-wrap items-center justify-between gap-3 p-3">
            <div className="min-w-0 flex-1 basis-52 space-y-1 break-words text-sm">
              <h3 className="font-semibold">{s.pickup} → {s.destination}</h3>
              <p>{s.startTime} – {s.endTime} · {v?.licensePlate}{provider && ` · ${provider}`}</p>
              <p className="text-slate-600">{s.reason}</p>
              <details><summary className="w-fit cursor-pointer text-xs font-medium text-brand-700">{s.passengerKeys.length} passenger{s.passengerKeys.length === 1 ? "" : "s"}</summary>
                <ul className="mt-1 space-y-0.5 text-xs">{s.passengerKeys.map(key => {
                  const p = passengers.get(key);
                  return p && <li key={key}>{p.name} · {p.bookingNo}</li>;
                })}</ul>
              </details>
            </div>
            <Button size="sm" variant="secondary" onClick={() => onUse(s)}>Use suggestion</Button>
          </li>;
        })}
      </ul>}
    {suggestions.length > 3 && <Button size="sm" variant="ghost" onClick={() => setExpanded(!expanded)}>{expanded ? "Show fewer" : `Show all ${suggestions.length} suggestions`}</Button>}
    {evidence && <details className="mt-3 border-t border-line pt-3">
      <summary className="w-fit cursor-pointer text-sm font-medium text-brand-700">Manage verified routes</summary>
      <div className="mt-3 space-y-3">
        <p className="text-sm text-slate-600">Verify two destinations that passengers can share on the same trip from one pickup.</p>
        {evidence.routes.length > 0 && <ul aria-label="Verified routes" className="divide-y divide-line rounded-md border border-line">
          {evidence.routes.map(r => <li key={JSON.stringify([r.pickup,r.destinationA,r.destinationB])} className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-sm">
            <span className="min-w-0 break-words">{r.pickup} → {r.destinationA} / {r.destinationB}</span>
            <Button variant="ghost" size="sm" disabled={busy} aria-label={`Remove verified route ${r.destinationA} and ${r.destinationB}`}
              onClick={() => void saveRoute(r, false)}>Remove</Button>
          </li>)}
        </ul>}
        <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
          {([["pickup", "Shared pickup"], ["destinationA", "First destination"], ["destinationB", "Second destination"]] as const).map(([key, label]) =>
            <div key={key} className="min-w-0 flex-[1_1_10rem]"><Field label={label}><Input value={route[key]} disabled={busy}
              onChange={e => setRoute({ ...route, [key]: e.target.value })} /></Field></div>)}
          <Button variant="secondary" type="submit" disabled={!canVerify || busy}>Verify route</Button>
        </form>
        {warning && <p role="alert" className="text-sm text-red-700">{warning}</p>}
      </div>
    </details>}
  </Card>;
}
