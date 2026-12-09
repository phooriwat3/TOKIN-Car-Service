"use client";

import { useState } from "react";
import { ClipboardList } from "lucide-react";
import { useTransportOrders } from "@/lib/use-transport-orders";
import type { OrderCommand, TransportOrder } from "@/lib/transport-orders";
import type { PlanningDay } from "@/lib/transport-planning";
import type { FleetVehicle } from "@/lib/use-fleet";
import { Button, Card, Field, Select } from "./ui";

const statusLabel: Record<TransportOrder["status"], string> = {
  preview: "Preview", prepared: "Prepared", queued: "Queued", accepted: "Delivery accepted", failed: "Delivery failed",
  handed_off: "Handoff recorded by GA", retrying: "Retrying delivery",
};
const timestamp = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Bangkok", dateStyle: "medium", timeStyle: "short" });

function orderFile(order: TransportOrder) {
  const url = URL.createObjectURL(new Blob([order.body], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `transport-order-${order.serviceDate}-${order.id}.txt`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function PreparedOrder({ order, disabled, revalidate, onHandoff }: {
  order: TransportOrder; disabled: boolean; revalidate: () => Promise<TransportOrder>; onHandoff: () => Promise<void>;
}) {
  const [authorized, setAuthorized] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [checking, setChecking] = useState(false);
  async function output(mode: "copy" | "export") {
    if (!authorized || disabled || checking) return;
    setChecking(true); setFeedback("");
    try {
      const current = await revalidate();
      if (current.body !== order.body || current.recipient !== order.recipient) throw new Error("This order has changed. Preview a new order before sharing.");
      if (mode === "export") orderFile(order);
      else {
        try { await navigator.clipboard.writeText(order.body); }
        catch { throw new Error("Clipboard unavailable. Use Export text to save the order."); }
      }
      setFeedback(mode === "copy" ? "Order copied." : "Text exported.");
    } catch (cause) { setAuthorized(false); setFeedback(cause instanceof Error ? cause.message : "Unable to verify the current order."); }
    finally { setChecking(false); }
  }
  return <div className="space-y-2 border-t border-line pt-3">
    <label className="flex items-start gap-2 text-sm"><input className="mt-0.5 size-4 shrink-0 accent-brand-600" type="checkbox"
      checked={authorized} onChange={e => setAuthorized(e.target.checked)} />
      <span>I verified that {order.recipient} is authorized to receive this order.</span>
    </label>
    <div className="flex flex-wrap gap-2">
      <Button size="sm" variant="secondary" disabled={!authorized || disabled || checking} onClick={() => void output("copy")}>Copy text</Button>
      <Button size="sm" variant="secondary" disabled={!authorized || disabled || checking} onClick={() => void output("export")}>Export text</Button>
      {order.recipient !== "Internal transport" && <Button size="sm" variant="secondary" disabled={!authorized || disabled || checking}
        onClick={() => void onHandoff()}>Record handoff</Button>}
    </div>
    {order.recipient !== "Internal transport" && <p className="text-xs text-slate-600">Record handoff after you have given this order to the verified recipient.</p>}
    {feedback && <p role="status" className="text-sm">{feedback}</p>}
  </div>;
}

export function TransportOrders({ active, sqlServer, day, dirty, vehicles, providerNames }: {
  active: boolean; sqlServer: boolean; day: PlanningDay; dirty: boolean; vehicles: FleetVehicle[]; providerNames: Map<string, string>;
}) {
  const { orders, execute, error } = useTransportOrders(sqlServer, day, active);
  const [kind, setKind] = useState<OrderCommand["kind"]>("provider");
  const [providerId, setProviderId] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [passenger, setPassenger] = useState("");
  const [review, setReview] = useState<{ command: OrderCommand; order: TransportOrder }>();
  const [opened, setOpened] = useState<string | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [warning, setWarning] = useState("");
  const [notice, setNotice] = useState("");
  const vehiclesById = new Map(vehicles.map(v => [v.id, v]));
  const groups = new Map<string,string>();
  const runRows = day.runs.map((run,index) => {
    const v = vehiclesById.get(run.vehicleId);
    const groupId = v?.providerId || "internal";
    groups.set(groupId, v?.providerId ? providerNames.get(v.providerId) ?? "Unlisted provider" : "Internal transport");
    return { run, index, groupId, plate: v?.licensePlate ?? "Unlisted vehicle" };
  });
  const group = providerId || runRows[0]?.groupId;
  const listed = runRows.filter(row => row.groupId === group);
  const planned = new Map(day.runs.flatMap(r => r.passengerKeys.map(key => [key, r.id] as const)));
  const runIds = kind === "provider" ? selected : passenger && planned.has(passenger) ? [planned.get(passenger)!] : [];
  function resetReview() {
    setReview(undefined); setAgreed(false); setWarning(""); setNotice("");
  }
  async function submit(command: OrderCommand) {
    if (busy || dirty) return;
    setBusy(true); setWarning(""); setNotice("");
    try {
      const order = await execute(command);
      if (command.action === "preview") {
        setReview({ command, order });
        setAgreed(false);
      } else {
        setReview(undefined);
        setAgreed(false);
        setOpened(order.id);
        setNotice(command.action === "handoff" ? "Handoff recorded by GA." : kind === "employee" ? "Employee notice confirmed." : "Transport order prepared.");
      }
    } catch (cause) {
      setWarning(cause instanceof Error ? cause.message : "Unable to update the transport order.");
      if (command.action === "confirm") { setReview(undefined); setAgreed(false); }
    } finally { setBusy(false); }
  }
  const preview = () => submit({ action: "preview", kind, serviceDate: day.serviceDate, version: day.version,
    runIds, ...(kind === "employee" && { passengerKey: passenger }) });
  return <Card id="transport-orders" role="region" aria-label="Transport orders" className="min-w-0 scroll-mt-20 space-y-3 p-4">
    <h2 className="flex items-center gap-2 font-semibold"><ClipboardList className="size-5 text-brand-700" aria-hidden/>Transport orders</h2>
    {dirty && <p role="status" className="text-sm text-amber-800">Save or discard your planning changes before preparing an order.</p>}
    {!runRows.length ? <p className="text-sm text-slate-600">Save a vehicle run to prepare an order.</p> :
      <fieldset disabled={dirty || busy} className="min-w-0 space-y-3">
        <div className="grid min-w-0 gap-2 sm:grid-cols-2">
          <Field label="Order type"><Select value={kind} onChange={e => { setKind(e.target.value as OrderCommand["kind"]); resetReview(); }}>
            <option value="provider">Provider order</option><option value="employee">Individual employee notice</option>
          </Select></Field>
          {kind === "provider" ? <Field label="Order recipient"><Select value={group} onChange={e => { setProviderId(e.target.value); setSelected([]); resetReview(); }}>
            {Array.from(groups, ([id, name]) => <option key={id} value={id}>{name}</option>)}
          </Select></Field> :
          <Field label="Passenger"><Select value={passenger} onChange={e => { setPassenger(e.target.value); resetReview(); }}>
            <option value="">Select a passenger</option>
            {day.passengers.filter(p => planned.has(p.key)).map(p => <option key={p.key} value={p.key}>{p.name} · {p.bookingNo}</option>)}
          </Select></Field>}
        </div>
        {kind === "provider" && <div className="rounded-md border border-line">
          {group === "internal" ? <p className="bg-surface-2 px-3 py-2 text-sm font-medium">Select one internal run</p> :
          <label className="flex items-center gap-2 bg-surface-2 px-3 py-2 text-sm font-medium">
            <input type="checkbox" className="size-4 accent-brand-600" checked={listed.length > 0 && listed.every(r => selected.includes(r.run.id))}
              onChange={e => { setSelected(e.target.checked ? listed.map(r => r.run.id) : []); resetReview(); }}/>Select all {listed.length} runs
          </label>}
          <ul aria-label="Runs for order">{listed.map(({ run, index, plate }) => <li key={run.id} className="border-t border-line">
            <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm"><input type={group === "internal" ? "radio" : "checkbox"}
              name={group === "internal" ? "internal-run" : undefined} className="size-4 shrink-0 accent-brand-600"
              checked={selected.includes(run.id)} aria-label={`Include run ${index + 1} ${plate}`}
              onChange={e => { setSelected(group === "internal" ? [run.id] : e.target.checked ? [...selected, run.id] : selected.filter(id => id !== run.id)); resetReview(); }}/>
              <span className="min-w-0 break-words"><strong>{plate}</strong> · {run.startTime} – {run.endTime}<br/>{run.pickup} → {run.destination}</span>
            </label></li>)}</ul>
        </div>}
        <Button size="sm" variant="secondary" disabled={!runIds.length} onClick={() => void preview()}>Preview {kind === "provider" ? "order" : "notice"}</Button>
        {review && <div role="region" aria-label="Order preview" className="space-y-3 rounded-md border border-line p-3">
          <h3 className="break-words font-semibold">Preview for {review.order.recipient}</h3>
          <pre className="whitespace-pre-wrap break-words text-sm">{review.order.body}</pre>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-brand-600" checked={agreed} onChange={e => setAgreed(e.target.checked)}/>
            <span>I confirm the details and authorized recipient shown in this preview.</span></label>
          <Button size="sm" disabled={!agreed} onClick={() => void submit({ ...review.command, action: "confirm", confirmed: true,
            expectedRecipient: review.order.recipient, expectedBody: review.order.body })}>
            {kind === "provider" ? "Prepare order" : "Confirm and queue employee notice"}</Button>
        </div>}
      </fieldset>}
    {(warning || error) && <p role="alert" className="text-sm text-red-700">{warning || error?.message}</p>}
    {notice && <p role="status" className="text-sm text-green-800">{notice}</p>}
    {orders.length > 0 && <div className="space-y-2 border-t border-line pt-3">
      <h3 className="font-semibold">Order history</h3>
      <ul aria-label="Order history" className="divide-y divide-line rounded-md border border-line">{orders.map(order => <li key={order.id} className="space-y-2 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1 basis-40 break-words text-sm"><strong>{order.recipient}</strong> · {statusLabel[order.status]}
            <p className="text-xs text-slate-600">Plan version {order.version}{order.createdAt && ` · ${timestamp.format(new Date(order.createdAt))} Bangkok`}</p></div>
          <Button variant="ghost" size="sm" aria-expanded={opened === order.id} onClick={() => setOpened(opened === order.id ? null : order.id)}>
            {opened === order.id ? "Hide details" : "View details"}</Button>
        </div>
        {opened === order.id && <div className="space-y-3"><pre className="whitespace-pre-wrap break-words text-sm">{order.body}</pre>
          {order.kind === "provider" && order.status === "prepared" && <PreparedOrder key={order.id} order={order}
            revalidate={() => execute({ action: "preview", kind: "provider", serviceDate: order.serviceDate, version: order.version, runIds: order.runIds })}
            disabled={dirty || busy || order.version !== day.version} onHandoff={() => submit({ action: "handoff", kind: "provider",
              serviceDate: order.serviceDate, version: order.version, runIds: order.runIds, orderId: order.id!, confirmed: true })}/>}
        </div>}
      </li>)}</ul>
    </div>}
  </Card>;
}
