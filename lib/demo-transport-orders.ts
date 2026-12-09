import { demoPlanningDay } from "./demo-planning";
import type { AppData, User } from "./types";
import type { DemoOrderRecord, OrderCommand, TransportOrder } from "./transport-orders";

export function demoOrderCommand(data: AppData, cmd: OrderCommand, actor: User, users: User[]): {
  result: TransportOrder; records: DemoOrderRecord[];
} {
  if (actor.role !== "admin") throw new Error("GA administrator access required.");
  const records = data.transportOrders ?? [];
  const day = demoPlanningDay(data, cmd.serviceDate);
  const ids = Array.from(new Set(cmd.runIds)).sort();
  if (!ids.length || ids.length !== cmd.runIds.length) throw new Error("Select distinct vehicle runs.");
  const selection = JSON.stringify([day.serviceDate,cmd.version,cmd.kind,ids,cmd.passengerKey ?? ""]);
  const existing = records.find(order => order.selection === selection);
  if (cmd.action !== "preview" && cmd.confirmed !== true) throw new Error("Confirmation required.");
  if (cmd.action === "confirm" && existing && existing.body === cmd.expectedBody && existing.recipient === cmd.expectedRecipient)
    return {result: existing, records};
  if (day.version !== cmd.version) throw new Error("The plan has changed. Preview the order again.");
  const runs = ids.map(id => {
    const run = day.runs.find(r => r.id === id);
    if (!run) throw new Error("A selected run is unavailable.");
    const vehicle = data.vehicles.find(v => v.id === run.vehicleId);
    if (!vehicle) throw new Error("Vehicle unavailable.");
    return {run,vehicle};
  });
  const providerId = runs[0].vehicle.providerId ?? null;
  const provider = data.serviceProviders?.find(p => p.active && p.id === providerId);
  let recipient: string;
  if (cmd.kind === "employee") {
    if (ids.length !== 1 || !cmd.passengerKey || !runs[0].run.passengerKeys.includes(cmd.passengerKey))
      throw new Error("Select one passenger on one saved run.");
    const p = day.passengers.find(p => p.key === cmd.passengerKey);
    const booking = data.bookings.find(b => b.id === p?.bookingId);
    const account = booking?.requestType === "overtime"
      ? users.find(u => booking.overtimeEmployees?.some(e => e.transportRequired && u.employeeId === e.employeeId && p?.key === booking.id + "/" + e.employeeId))
      : users.find(u => booking && !booking.passengerList.length && u.id === booking.requesterId && p?.key === booking.id + "/passenger:0");
    if (!account) throw new Error("This passenger has no verified account for an individual notice.");
    recipient = account.fullName;
  } else {
    if (runs.some(({vehicle}) => (vehicle.providerId ?? null) !== providerId) || (!providerId && ids.length !== 1))
      throw new Error("Select runs from one service provider, or one internal vehicle.");
    if (providerId && !provider) throw new Error("The service provider is unavailable.");
    for (const {run,vehicle} of runs) {
      const saved = data.planningDays?.[cmd.serviceDate]?.runs.find(r => r.id === run.id);
      if (saved?.savedProviderId !== (vehicle.providerId ?? null) && (vehicle.providerId || saved?.savedProviderId))
        throw new Error("The vehicle provider has changed. Reassign the run before issuing a provider order.");
    }
    recipient = provider?.companyName ?? "Internal transport";
  }
  const sections = runs.map(({run,vehicle}) => {
    const people = day.passengers.filter(p => run.passengerKeys.includes(p.key) &&
      (cmd.kind === "provider" || p.key === cmd.passengerKey));
    const lines = [`${vehicle.licensePlate} · ${vehicle.type}`, `${run.startTime}–${run.endTime} · ${run.pickup} → ${run.destination}`];
    if (run.driverName) lines.push(`Driver: ${run.driverName}${cmd.kind === "provider" && run.driverPhone ? " · " + run.driverPhone : ""}`);
    lines.push(`Passengers (${people.length}): ${people.map(p => p.name).join(", ")}`);
    for (const point of Array.from(new Set(people.map(p => data.bookings.find(b => b.id === p.bookingId)?.meetingPoint).filter(Boolean)))) {
      lines.push("Meeting point: " + (point === "loading_area" ? "Loading area" : "Front area"));
    }
    return lines.join("\n");
  });
  const body = [cmd.kind === "employee" ? "Individual transport notice" : "Transport order", recipient, day.serviceDate,
    "", sections.join("\n\n")].join("\n");
  const preview: TransportOrder = {id:null, kind:cmd.kind, serviceDate:day.serviceDate, version:day.version,
    recipient, body, status:"preview", createdAt:null, runIds:ids};
  if (cmd.action === "preview") return {result:preview, records};
  if (cmd.action === "handoff") {
    if (!existing || existing.id !== cmd.orderId || cmd.kind !== "provider" || !existing.providerId ||
        existing.providerId !== providerId || existing.body !== body || existing.recipient !== recipient)
      throw new Error("Preview a current provider order before recording handoff.");
    if (existing.status === "handed_off") return {result: existing, records};
    const saved: DemoOrderRecord = {...existing,status:"handed_off",handedOffAt:new Date().toISOString(),handedOffBy:actor.id};
    return {result:saved, records:records.map(r => r.id === saved.id ? saved : r)};
  }
  if (cmd.expectedBody !== body || cmd.expectedRecipient !== recipient || existing)
    throw new Error("The order details have changed. Preview again.");
  const saved: DemoOrderRecord = {...preview, id:crypto.randomUUID(), createdAt:new Date().toISOString(), createdBy:actor.id,
    status:cmd.kind === "employee" ? "queued" : "prepared", selection,providerId};
  return {result:saved, records:[saved,...records]};
}
