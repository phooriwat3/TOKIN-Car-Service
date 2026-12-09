"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useApp } from "./app-provider";
import { Button } from "./ui";
import { PageHeader } from "./page-header";
import { createClient, isDemoModeEnabled } from "@/lib/supabase/client";

const deliveryLabels: Record<string, string> = {
  pending: "Queued", processing: "Sending", delivered: "Workflow accepted", failed: "Retry pending", dead_letter: "Delivery stopped",
};
type Notice = {
  id: string; booking_id: string; booking_no: string; event_type: string;
  created_at: string; delivery_status: string; read_at: string | null;
};
type History = { items: Notice[]; total: number; unread: number };
const formatTime = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok" });

const eventLabels: Record<string, string> = {
  "request.approval.decided.ga": "Department approval decision",
  "request.ot_verification.requested": "OT verification requested",
  "request.ot_assignment.ready.ga": "OT request ready for assignment",
  "admin.workflow_exception": "Workflow needs attention",
  "admin.request_ready": "Request ready for GA",
};

function useHistory(page: number, sqlServer: boolean) {
  const { user, role, data, configured, authenticated } = useApp();
  return useQuery<History>({
    queryKey: ["ga-notifications", user.id, sqlServer, page],
    enabled: role === "admin" && authenticated,
    refetchInterval: 60_000,
    staleTime: 15_000,
    queryFn: async () => {
      if (sqlServer) {
        const response = await fetch(`/api/transport/ga/notifications?page=${page}`, { cache: "no-store" });
        if (!response.ok) throw new Error("Unable to load notification history.");
        return await response.json() as History;
      }
      const client = createClient();
      if (client) {
        const result = await client.rpc("ga_notification_history", { p_page: page });
        if (result.error) throw new Error("Unable to load notification history.");
        return result.data as History;
      }
      if (configured || !isDemoModeEnabled) throw new Error("Notification history is unavailable.");
      const events = data.bookings.filter(b => ["b2", "b3", "b4"].includes(b.id)).map(b => ({
        id: b.id, booking_id: b.id, booking_no: b.bookingNo, event_type: "admin.request_ready",
        created_at: b.createdAt, delivery_status: b.id === "b4" ? "pending" : "delivered",
        read_at: localStorage.getItem(`ga-demo-read:${user.id}:${b.id}`),
      })).sort((a, b) => b.created_at.localeCompare(a.created_at));
      return { items: events.slice(page * 25, page * 25 + 25), total: events.length, unread: events.filter(e => !e.read_at).length };
    },
  });
}

export function NotificationCount({ sqlServer }: { sqlServer: boolean }) {
  const { data } = useHistory(0, sqlServer);
  return data?.unread ? <span className="ml-auto rounded bg-brand-50 px-1.5 text-xs font-semibold text-brand-800" aria-label={`${data.unread} unread`}>{data.unread}</span> : null;
}

export function GaNotifications({ sqlServer }: { sqlServer: boolean }) {
  const { role, user } = useApp();
  const [page, setPage] = useState(0);
  const history = useHistory(page, sqlServer);
  const cache = useQueryClient();
  const mark = useMutation({
    mutationFn: async (item: Notice) => {
      if (sqlServer) {
        const response = await fetch(`/api/transport/ga/notifications/${item.id}/read`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ read: !item.read_at }),
        });
        if (!response.ok) throw new Error("Unable to update read state.");
        return;
      }
      const client = createClient();
      if (client) {
        const { error } = await client.rpc("set_ga_notification_read", { p_event_id: item.id, p_read: !item.read_at });
        if (error) throw new Error("Unable to update read state.");
      } else if (isDemoModeEnabled && role === "admin") {
        const key = `ga-demo-read:${user.id}:${item.id}`;
        if (item.read_at) localStorage.removeItem(key);
        else localStorage.setItem(key, new Date().toISOString());
      } else throw new Error("Notification history is unavailable.");
    },
    onSuccess: () => cache.invalidateQueries({ queryKey: ["ga-notifications", user.id] }),
  });
  if (role !== "admin") return <p>Administrator access required.</p>;
  return <>
    <PageHeader title="Notifications" description="GA booking notifications and Teams workflow delivery history." />
    {history.isError ? <div role="alert">Unable to load notifications. <Button variant="secondary" onClick={() => void history.refetch()}>Retry</Button></div> :
      !history.data ? <p role="status">Loading notifications…</p> :
      <section className="rounded border border-line bg-white" aria-label="Notification history">
        <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">{history.data.unread} unread · {history.data.total} total</h2>
        {!history.data.items.length && <p className="p-4 text-sm text-gray-600">No notifications on this page.</p>}
        <ul className="divide-y divide-gray-100">{history.data.items.map(item => <li key={item.id} className="grid gap-x-5 gap-y-1 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
          <div className="min-w-0">
            <p className="text-sm"><span className={item.read_at ? "text-gray-600" : "font-semibold text-ink"}>{eventLabels[item.event_type] ?? "Booking update"}</span>
              {!item.read_at && <span className="ml-2 text-xs font-semibold text-brand-700">Unread</span>}</p>
            <Link className="inline-flex min-h-10 items-center text-sm font-semibold text-brand-700 hover:underline" href={`${sqlServer ? "/admin/notifications/bookings" : "/admin/bookings"}/${item.booking_id}`}>{item.booking_no}</Link>
            <p className="text-xs text-gray-600"><time dateTime={item.created_at}>{formatTime.format(new Date(item.created_at))} ICT</time> · {deliveryLabels[item.delivery_status] ?? item.delivery_status}</p>
          </div>
          <Button type="button" size="sm" variant="ghost" className="min-h-11 justify-self-start sm:justify-self-end" disabled={mark.isPending} onClick={() => mark.mutate(item)}>{item.read_at ? "Mark unread" : "Mark read"}</Button>
        </li>)}</ul>
        {mark.isError && <p role="alert" className="p-3 text-sm text-danger">Unable to update read state. Please try again.</p>}
        {(page > 0 || history.data.total > 25) && <div className="flex items-center justify-between gap-3 border-t border-line p-3">
          <Button variant="secondary" disabled={!page} onClick={() => setPage(page - 1)}>Previous</Button>
          <span className="text-sm">Page {page + 1}</span>
          <Button variant="secondary" disabled={(page + 1) * 25 >= history.data.total} onClick={() => setPage(page + 1)}>Next</Button>
        </div>}
      </section>}
  </>;
}
