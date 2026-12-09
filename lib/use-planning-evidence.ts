"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useApp } from "@/components/app-provider";
import { createClient } from "./supabase/client";
import { getBangkokDateString } from "./date-format";
import { plateKey } from "./demo-trip-assignment";
import type { PlanningEvidence, VerifiedRoute } from "./planning-recommendations";
import type { AppData } from "./types";

function demoHistory(data: AppData, date: string): PlanningEvidence["history"] {
  const history: PlanningEvidence["history"] = [];
  const counted = new Set<string>();
  for (const booking of data.bookings) {
    if (booking.status !== "completed" || booking.usingDate >= date || booking.usingDate >= getBangkokDateString()) continue;
    for (const unit of booking.assignment?.manualTransportUnits ?? []) {
      const run = data.planningDays?.[booking.usingDate]?.runs.find(r => r.id === unit.unitId);
      const identity = run ? booking.usingDate + "/" + run.id : booking.id + "/" + unit.unitId;
      if (counted.has(identity)) continue;
      counted.add(identity);
      const vehicle = data.vehicles.find(v => v.id === unit.vehicleId || plateKey(v.licensePlate) === plateKey(unit.licensePlate));
      if (vehicle) history.push({vehicleId: vehicle.id, pickup: run?.pickup ?? booking.pickupLocation,
        destination: run?.destination ?? booking.destination, count: 1});
    }
  }
  return history;
}

export function usePlanningEvidence(sqlServer: boolean, date: string, active: boolean) {
  const app = useApp();
  const cache = useQueryClient();
  const demo = !sqlServer && !app.configured;
  const queryKey = ["planning-evidence", sqlServer, app.user.id, date];
  const query = useQuery({queryKey, enabled: active && !demo && app.role === "admin" && Boolean(date),
    queryFn: async (): Promise<PlanningEvidence> => {
      if (sqlServer) {
        const response = await fetch("/api/transport/ga/planning/evidence?date=" + encodeURIComponent(date), {cache:"no-store"});
        if (!response.ok) throw new Error("Route evidence is unavailable.");
        return response.json();
      }
      const { data, error } = await createClient()!.rpc("ga_planning_evidence", {p_date: date});
      if (error) throw new Error(error.message);
      return data;
    }});
  async function verify(route: VerifiedRoute & {active: boolean}) {
    if (app.role !== "admin") throw new Error("GA administrator access required.");
    if (demo) return app.verifyDemoRoute(route);
    if (sqlServer) {
      const response = await fetch("/api/transport/ga/planning/routes", { method:"POST",
        headers: {"Content-Type":"application/json"}, body: JSON.stringify(route) });
      if (!response.ok) throw new Error("Unable to update the verified route.");
    } else {
      const {error} = await createClient()!.rpc("ga_verify_planning_route", {p_route:route});
      if (error) throw new Error(error.message);
    }
    await cache.invalidateQueries({queryKey: queryKey.slice(0,3)});
  }
  const evidence = active && demo && app.role === "admin" ? {history: demoHistory(app.data,date), routes: app.data.verifiedRoutes ?? []} : query.data;
  return {evidence, error: query.error, verify};
}
