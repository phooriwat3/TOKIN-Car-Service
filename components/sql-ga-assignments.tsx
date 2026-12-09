"use client";
import { FleetVehiclePicker } from "./fleet-vehicle-picker";
import { SqlTripDriverEditor } from "./sql-trip-driver-editor";
import { BookingScheduleLink } from "./booking-schedule-link";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Badge, Button, Card, Field, Input, Select, Textarea } from "@/components/ui";
import { PageHeader } from "@/components/page-header";
import { getBangkokDateString } from "@/lib/date-format";

type QueueItem = {
  id: string; requestNo: string; status: string; requesterName: string;
  usingDate: string; startTime: string; pickupLocation: string; destination: string;
};
type BookingItem = Omit<QueueItem, "requestNo"> & {
  bookingNo: string; requestType: string; endTime: string; passengerCount: number; createdByName: string | null; assignmentAvailable: boolean;
};
type QueuePage = { items: BookingItem[]; page: number; pageSize: number; total: number };
type Detail = QueueItem & {
  revisionNumber: number; requesterPhone: string | null; endTime: string;
  purpose: string; passengerCount: number; licensePlate: string | null;
  vehicleType: string | null; driverName: string | null; driverPhone: string | null;
  notes: string | null; lineMessage: string | null; lineSent: boolean;
};
type AssignmentForm = {
  vehicleId?: string;
  licensePlate: string; vehicleType: string; driverName: string;
  driverPhone: string; notes: string;
};
const emptyForm: AssignmentForm = { licensePlate: "", vehicleType: "", driverName: "", driverPhone: "", notes: "" };
const errorText = (body: { error?: string; title?: string; errors?: Record<string, string[]> }) =>
  body.error || Object.values(body.errors ?? {}).flat().join(" ") || body.title || "Unable to complete action.";

export default function SqlGaAssignments() {
  const [queue, setQueue] = useState<BookingItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [selectedOt, setSelectedOt] = useState<BookingItem | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [form, setForm] = useState<AssignmentForm>(emptyForm);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [sort, setSort] = useState("priority");
  const [todayOnly, setTodayOnly] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const detailRef = useRef<HTMLHeadingElement>(null);
  const detailRequest = useRef(0);
  const today = getBangkokDateString();
  const detailCreator = detail && queue.find(item => item.id === detail.id)?.createdByName;
  const needle = search.trim().toLocaleLowerCase();
  const visibleRequests = queue
    .filter((item) =>
      (status === "all" || status === item.status) && (!todayOnly || item.usingDate === today) &&
      [item.bookingNo, item.requesterName, item.pickupLocation, item.destination]
        .some((value) => value.toLocaleLowerCase().includes(needle)))
    .sort((a, b) => {
      if (sort === "priority") return 0;
      const chronological = a.usingDate.localeCompare(b.usingDate) || a.startTime.localeCompare(b.startTime);
      return sort === "latest" ? -chronological : chronological;
    });

  async function read<T>(url: string, init?: RequestInit): Promise<T> {
    const response = await fetch(url, { cache: "no-store", ...init });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(errorText(body));
    return body as T;
  }

  async function refresh() {
    setError("");
    setLoading(true);
    try {
      const result = await read<QueuePage>("/api/transport/ga/bookings?page=1");
      setQueue(result.items); setTotal(result.total); setPage(1);
    }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to load requests."); }
    finally { setLoading(false); }
  }

  async function loadMore() {
    if (busy || queue.length >= total) return;
    setBusy(true); setError("");
    try {
      const next = await read<QueuePage>(`/api/transport/ga/bookings?page=${page + 1}`);
      setQueue((current) => [...current, ...next.items]);
      setPage(next.page); setTotal(next.total);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to load more requests."); }
    finally { setBusy(false); }
  }

  useEffect(() => {
    void refresh();
    const id = new URLSearchParams(window.location.search).get("request");
    if (id && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) void openRequest(id);
  }, []);

  async function openRequest(id: string) {
    setSelectedOt(null);
    const request = ++detailRequest.current;
    setError(""); setNotice(""); setDetail(null); setDetailLoading(true);
    try {
      const result = await read<Detail>(`/api/transport/ga/requests/${id}`);
      if (request !== detailRequest.current) return;
      setDetail(result);
      setForm(emptyForm);
      requestAnimationFrame(() => detailRef.current?.focus());
    } catch (cause) {
      if (request === detailRequest.current) setError(cause instanceof Error ? cause.message : "Unable to open request.");
    } finally {
      if (request === detailRequest.current) setDetailLoading(false);
    }
  }

  async function assign(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail || busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const updated = await read<Detail>(`/api/transport/ga/requests/${detail.id}/assign`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, licensePlate: form.vehicleId ? undefined : form.licensePlate,
          vehicleType: form.vehicleId ? undefined : form.vehicleType, expectedRevision: detail.revisionNumber }),
      });
      setDetail(updated); setNotice("Vehicle assigned. The requester notification is queued.");
      await refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to assign vehicle."); }
    finally { setBusy(false); }
  }

  async function dispatch(action: "copied" | "sent") {
    if (!detail || busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      if (action === "copied") {
        if (!detail.lineMessage) throw new Error("LINE details are unavailable.");
        await navigator.clipboard.writeText(detail.lineMessage);
      }
      const updated = await read<Detail>(`/api/transport/ga/requests/${detail.id}/dispatch`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      setDetail(updated);
      setNotice(action === "copied" ? "Details copied. Send them to the driver in LINE." : "LINE handoff recorded.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to record LINE handoff."); }
    finally { setBusy(false); }
  }

  return <div className="min-w-0 space-y-4">
    <PageHeader title="Bookings" description="Review employee bookings and arrange transport."
      action={
        <div className="flex flex-wrap gap-2">
          <Link href="/admin/bookings/new" className="inline-flex min-h-11 items-center rounded-md bg-brand px-3 text-sm font-semibold text-white">Create booking</Link>
          <Link href="/admin/ot-verification" className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3 text-sm font-semibold text-brand-800 hover:bg-brand-50">OT verification</Link>
          <Link href="/admin/ot-assignments" className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3 text-sm font-semibold text-brand-800 hover:bg-brand-50">OT assignments</Link>
          <Button type="button" variant="secondary" size="lg" disabled={loading || busy} onClick={() => void refresh()}>Refresh</Button>
        </div>
      }
    />
    {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error} {error.includes("Sign in") && <Link className="underline" href="/admin/login">Open login</Link>}</p>}
    {notice && <p role="status" className="rounded-md border border-green-200 bg-green-50 p-3 text-sm text-green-800">{notice}</p>}
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
      <Card className="min-w-0 p-3 sm:p-4">
        <h2 className="font-semibold text-ink">All bookings</h2>
        <div className="mt-3 space-y-2">
          <Field label="Search loaded requests">
            <Input type="search" value={search} placeholder="Request number, employee, or destination" onChange={(event) => setSearch(event.target.value)} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Status">
              <Select value={status} onChange={(event) => setStatus(event.target.value)}>
                <option value="all">All statuses</option>
                {Array.from(new Set(queue.map((item) => item.status))).map((value) => <option key={value} value={value}>{value.replaceAll("_", " ")}</option>)}
              </Select>
            </Field>
            <Field label="Sort loaded requests">
              <Select value={sort} onChange={(event) => setSort(event.target.value)}>
                <option value="priority">Recently created</option>
                <option value="earliest">Earliest first</option>
                <option value="latest">Latest first</option>
              </Select>
            </Field>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-3">
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" className="size-4 accent-brand" checked={todayOnly} onChange={(event) => setTodayOnly(event.target.checked)} />
              Today only
            </label>
            <p className="text-xs text-slate-600" role="status">{visibleRequests.length} shown · {queue.length} of {total} loaded</p>
          </div>
        </div>
        {loading && <p role="status" className="mt-4 text-sm text-slate-600">Loading requests...</p>}
        {!loading && queue.length === 0 && <p className="mt-4 text-sm text-slate-600">No bookings found.</p>}
        {!loading && queue.length > 0 && visibleRequests.length === 0 && <p className="mt-4 text-sm text-slate-600">No loaded requests match these filters.</p>}
        <div className="mt-1 divide-y divide-gray-100 border-t border-gray-200">{visibleRequests.map((item) =>
          <button key={item.id} type="button" disabled={busy} onClick={() => {
              if (item.requestType === "outside_company") { void openRequest(item.id); return; }
              detailRequest.current++;
              setSelectedOt(item); setDetail(null); setDetailLoading(false); setError(""); setNotice("");
              requestAnimationFrame(() => detailRef.current?.focus());
            }}
            aria-pressed={detail?.id === item.id || selectedOt?.id === item.id}
            className="w-full break-words px-3 py-3 text-left transition-colors hover:bg-gray-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand aria-pressed:bg-brand-50">
            <span className="flex flex-wrap items-center justify-between gap-2"><strong className="text-brand">{item.bookingNo}</strong>
              <Badge status={item.status.toLowerCase()}>{item.status.replaceAll("_", " ")}</Badge></span>
            <span className="mt-1 block text-sm text-ink">{item.usingDate} · {item.startTime} · {item.requesterName}</span>
            <span className="mt-1 block text-xs text-slate-600">{item.pickupLocation} → {item.destination}</span>
          </button>)}</div>
        {queue.length < total && <Button type="button" variant="outline" className="mt-4" disabled={busy}
          onClick={() => void loadMore()}>Load more</Button>}
      </Card>
      <Card className="min-w-0 self-start p-4 sm:p-5">
        {selectedOt ? <>
          <h2 ref={detailRef} tabIndex={-1} className="text-lg font-bold text-ink">{selectedOt.bookingNo}</h2>
          <BookingScheduleLink date={selectedOt.usingDate} />
          <div className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
            <DetailRow label="Requester" value={selectedOt.requesterName} />
            <DetailRow label="Date and time" value={`${selectedOt.usingDate} / ${selectedOt.startTime} - ${selectedOt.endTime}`} />
            <DetailRow label="Pickup" value={selectedOt.pickupLocation} />
            <DetailRow label="Destination" value={selectedOt.destination} />
            <DetailRow label="Passengers" value={String(selectedOt.passengerCount)} />
            {selectedOt.createdByName && <DetailRow label="Created by" value={selectedOt.createdByName} />}
          </div>
          {selectedOt.status === "pending_ot_verification" &&
            <Link className="mt-4 inline-block font-semibold text-brand underline" href={`/admin/ot-verification?request=${selectedOt.id}`}>Open OT verification</Link>}
          {selectedOt.assignmentAvailable &&
            <Link className="mt-4 inline-block font-semibold text-brand underline" href={`/admin/ot-assignments?request=${selectedOt.id}`}>Open OT assignment</Link>}
        </> : detailLoading ? <p className="text-sm text-slate-600" role="status">Loading request details...</p> : !detail ? <p className="text-sm text-slate-600">Select a request to see details.</p> : <>
          <h2 ref={detailRef} tabIndex={-1} className="scroll-mt-16 text-lg font-bold text-ink">{detail.requestNo}</h2>
          <BookingScheduleLink date={detail.usingDate} />
          <div className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
            <DetailRow label="Requester" value={`${detail.requesterName} ${detail.requesterPhone ?? ""}`} />
            {detailCreator && <DetailRow label="Created by" value={detailCreator} />}
            <DetailRow label="Date and time" value={`${detail.usingDate} · ${detail.startTime}–${detail.endTime}`} />
            <DetailRow label="Pickup" value={detail.pickupLocation} />
            <DetailRow label="Destination" value={detail.destination} />
            <DetailRow label="Passengers" value={String(detail.passengerCount)} />
            <DetailRow label="Purpose" value={detail.purpose} />
          </div>
          {detail.status === "Approved" ? <form onSubmit={(event) => void assign(event)} className="mt-6 space-y-4 border-t border-slate-200 pt-5">
            <h3 className="font-semibold text-ink">Assign vehicle</h3>
            <FleetVehiclePicker sqlServer value={form.vehicleId} onSelect={vehicle => setForm(current => ({ ...current,
              vehicleId: vehicle?.id, licensePlate: vehicle?.licensePlate ?? "", vehicleType: vehicle?.vehicleType ?? "",
            }))} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Vehicle type"><Input required readOnly={Boolean(form.vehicleId)} maxLength={80} value={form.vehicleType} onChange={(e) => setForm({ ...form, vehicleType: e.target.value })} /></Field>
              <Field label="License plate"><Input required readOnly={Boolean(form.vehicleId)} maxLength={40} value={form.licensePlate} onChange={(e) => setForm({ ...form, licensePlate: e.target.value })} /></Field>
              <Field label="Driver name (optional)"><Input maxLength={160} value={form.driverName} onChange={(e) => setForm({ ...form, driverName: e.target.value })} /></Field>
              <Field label="Driver phone (optional)"><Input type="tel" maxLength={40} value={form.driverPhone} onChange={(e) => setForm({ ...form, driverPhone: e.target.value })} /></Field>
            </div>
            <Field label="Notes"><Textarea maxLength={2000} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
            <Button type="submit" disabled={busy}>{busy ? "Saving..." : "Assign vehicle"}</Button>
          </form> : detail.status === "Assigned" && <div className="mt-6 border-t border-slate-200 pt-5">
            <h3 className="font-semibold text-ink">{detail.vehicleType} / {detail.licensePlate}</h3>
            <SqlTripDriverEditor key={detail.id} bookingId={detail.id} driverName={detail.driverName} driverPhone={detail.driverPhone}
              onSaved={async () => {
                const updated = await read<Detail>(`/api/transport/ga/requests/${detail.id}`);
                setDetail(current => current?.id === updated.id ? updated : current);
              }} />
            <h3 className="font-semibold text-ink">Driver LINE handoff</h3>
            <p className="mt-2 text-sm text-slate-600">Copy these details, send them to the driver in LINE, then mark them as sent.</p>
            <pre className="mt-3 whitespace-pre-wrap break-words rounded-md bg-slate-100 p-4 text-sm text-ink">{detail.lineMessage}</pre>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button type="button" variant="outline" disabled={busy || !detail.driverName} onClick={() => void dispatch("copied")}>Copy LINE details</Button>
              <Button type="button" disabled={busy || !detail.driverName || detail.lineSent} onClick={() => void dispatch("sent")}>{detail.lineSent ? "Sent recorded" : "Mark sent in LINE"}</Button>
            </div>
          </div>}
        </>}
      </Card>
    </div>
  </div>;
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return <div><p className="text-xs font-semibold uppercase text-slate-500">{label}</p>
    <p className="mt-1 break-words text-ink">{value}</p></div>;
}
