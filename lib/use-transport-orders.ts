"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useApp } from "@/components/app-provider";
import { createClient } from "./supabase/client";
import type { PlanningDay } from "./transport-planning";
import type { OrderCommand, TransportOrder } from "./transport-orders";

async function orderRequest<T>(sqlServer: boolean, date: string, command?: OrderCommand): Promise<T> {
  if (sqlServer) {
    const response = await fetch("/api/transport/ga/planning/orders" + (command ? "" : "?date=" + encodeURIComponent(date)), {
      cache:"no-store", ...(command && {method:"POST",headers:{"Content-Type":"application/json"}, body:JSON.stringify(command)}),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.detail || result.error || Object.values(result.errors ?? {}).flat().join(" ") || "Order service unavailable.");
    return result;
  }
  const client = createClient();
  if (!client) throw new Error("Order service unavailable.");
  const {data,error} = command ? await client.rpc("ga_transport_order", {p_command:command}) :
    await client.rpc("ga_transport_orders", {p_date:date});
  if (error) throw new Error(error.message);
  return data as T;
}

export function useTransportOrders(sqlServer: boolean, day: PlanningDay, active: boolean) {
  const app = useApp();
  const demo = !sqlServer && !app.configured;
  const cache = useQueryClient();
  const queryKey = ["transport-orders",sqlServer,app.user.id,day.serviceDate];
  const query = useQuery({queryKey,enabled: active && !demo && app.authenticated && app.role === "admin",
    queryFn: () => orderRequest<TransportOrder[]>(sqlServer,day.serviceDate),
    refetchInterval: state => active && state.state.data?.some(order => ["queued","retrying"].includes(order.status)) ? 30_000 : false,
  });
  async function execute(command: OrderCommand) {
    if (app.role !== "admin" || !app.authenticated) throw new Error("Administrator access required.");
    if (demo) return app.executeDemoOrder(command);
    const result = await orderRequest<TransportOrder>(sqlServer,day.serviceDate,command);
    if (command.action !== "preview") await cache.invalidateQueries({queryKey});
    return result;
  }
  const orders = demo && app.role === "admin" ? (app.data.transportOrders ?? []).filter(o => o.serviceDate === day.serviceDate) : query.data ?? [];
  return {orders,error:query.error,execute};
}
