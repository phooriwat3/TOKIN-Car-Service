"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useApp } from "@/components/app-provider";
import { demoPlanningDay } from "./demo-planning";
import { createClient } from "./supabase/client";
import type { PlanningDay, PlanningRun } from "./transport-planning";

async function requestDay(sqlServer: boolean, date: string, plan?: Pick<PlanningDay, "serviceDate" | "version" | "runs">): Promise<PlanningDay> {
  if (sqlServer) {
    const response = await fetch("/api/transport/ga/planning" + (plan ? "" : "?date=" + encodeURIComponent(date)), {
      cache: "no-store", ...(plan && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(plan) }),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.detail || payload.error || payload.title || "Planning service unavailable.");
    return payload;
  }
  const client = createClient();
  if (!client) throw new Error("Planning service unavailable.");
  const { data, error } = plan ? await client.rpc("ga_save_transport_planning", { p_plan: plan })
    : await client.rpc("ga_transport_planning", { p_date: date });
  if (error) throw new Error(error.message);
  return data as PlanningDay;
}

export function useTransportPlanning(sqlServer: boolean, serviceDate: string) {
  const app = useApp();
  const cache = useQueryClient();
  const demo = !sqlServer && !app.configured;
  const queryKey = ["transport-planning", sqlServer, app.user.id, serviceDate];
  const allowed = app.role === "admin" && app.authenticated && app.dataReady;
  const query = useQuery({ queryKey, enabled: allowed && !demo && Boolean(serviceDate),
    queryFn: () => requestDay(sqlServer, serviceDate) });
  const day = allowed && demo ? demoPlanningDay(app.data, serviceDate) : query.data;
  async function save(runs: PlanningRun[], expectedVersion = day?.version) {
    if (!allowed || expectedVersion === undefined) throw new Error("Load the plan as a GA administrator first.");
    if (demo) return app.saveDemoPlan(serviceDate, expectedVersion, runs);
    const saved = await requestDay(sqlServer, serviceDate, { serviceDate, version: expectedVersion, runs });
    cache.setQueryData(queryKey, saved);
    if (!sqlServer) await app.refresh();
    return saved;
  }
  return { day, loading: !app.dataReady || (!demo && query.isLoading), error: query.error,
    refresh: () => demo ? Promise.resolve() : query.refetch(), save };
}
