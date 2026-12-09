import { canConfirmTransport, hasTransportAssignment } from "./operations-queue";
import { plateKey } from "./demo-trip-assignment";
import type { AppData, Booking, ManualTransportUnit } from "./types";
import type { PlanningDay, PlanningPassenger, PlanningRun } from "./transport-planning";

function roster(b: Booking): PlanningPassenger[] {
  const riders = b.requestType === "overtime"
    ? (b.overtimeEmployees ?? []).filter(p => p.transportRequired)
        .map(p => ({ id: p.employeeId, name: p.employeeName, destination: p.busStop || b.destination }))
    : Array.from({ length: Math.max(b.numPassengers, b.passengerList.length) }, (_, i) => ({
        id: `passenger:${i}`, name: b.passengerList[i] || (i === 0 && b.requesterName) || `Passenger ${i + 1}`, destination: b.destination,
      }));
  return riders.map(p => ({ key: b.id + "/" + p.id, name: p.name, bookingId: b.id, bookingNo: b.bookingNo,
    pickup: b.pickupLocation, destination: p.destination, startTime: b.startTime.slice(0,5), endTime: b.endTime.slice(0,5) }));
}

export function demoPlanningDay(data: AppData, serviceDate: string): PlanningDay {
  const plan = data.planningDays?.[serviceDate] ?? { version: 0, runs: [] };
  const bookings = data.bookings.filter(b => b.usingDate === serviceDate);
  // A pooled run becomes read-only when any participating request starts service.
  const eligible = new Set(bookings.filter(canConfirmTransport).flatMap(b => roster(b).map(p => p.key)));
  const lockedBookings = new Set<string>();
  const bookingFor = (key: string) => key.split("/")[0];
  for (const key of plan.runs.flatMap(run => run.passengerKeys)) {
    if (!eligible.has(key)) lockedBookings.add(bookingFor(key));
  }
  let count: number;
  do {
    count = lockedBookings.size;
    for (const run of plan.runs) {
      if (run.passengerKeys.some(key => lockedBookings.has(bookingFor(key)))) {
        run.passengerKeys.forEach(key => lockedBookings.add(bookingFor(key)));
      }
    }
  } while (count !== lockedBookings.size);
  const frozen = plan.runs.filter(run => run.passengerKeys.some(key => lockedBookings.has(bookingFor(key))));
  const runs = plan.runs.filter(run => !frozen.includes(run));
  const owned = new Set(runs.flatMap(r => r.passengerKeys));
  const passengers = bookings.filter(b => canConfirmTransport(b) &&
    (!hasTransportAssignment(b) || roster(b).some(p => owned.has(p.key)))).flatMap(roster);
  const busy = bookings.filter(b => ["assigned", "scheduled", "in_progress"].includes(b.status))
    .flatMap(b => (b.assignment?.manualTransportUnits ?? []).filter(u => !plan.runs.some(r => r.id === u.unitId)).map(u => ({
      vehicleId: u.vehicleId ?? null, licensePlate: u.licensePlate, driverName: u.driverName,
      startTime: b.startTime.slice(0,5), endTime: b.endTime.slice(0,5),
    })));
  for (const run of frozen) {
    const vehicle = data.vehicles.find(v => v.id === run.vehicleId);
    busy.push({ vehicleId: run.vehicleId, licensePlate: vehicle?.licensePlate ?? "", driverName: run.driverName,
      startTime: run.startTime, endTime: run.endTime });
  }
  return { serviceDate, passengers: passengers.filter(p => !lockedBookings.has(p.bookingId)), busy, version: plan.version, runs };
}

export function applyDemoPlan(data: AppData, serviceDate: string, version: number, runs: PlanningRun[]): AppData {
  const day = demoPlanningDay(data, serviceDate);
  if (version !== day.version) throw new Error("The plan changed. Reload before saving.");
  const allocated = new Set<string>();
  const ids = new Set<string>();
  const slots = [...day.busy];
  const byPassenger = new Map(day.passengers.map(p => [p.key, p]));
  const assignmentUnits = new Map<string, ManualTransportUnit[]>();
  for (const run of runs) {
    const vehicle = data.vehicles.find(v => v.id === run.vehicleId && v.active);
    if (!vehicle) throw new Error("Select an active vehicle.");
    if (!run.id || ids.has(run.id)) throw new Error("Each run needs a unique ID.");
    ids.add(run.id);
    if (![run.startTime, run.endTime].every(t => /^([01]\d|2[0-3]):[0-5]\d$/.test(t)) || run.startTime >= run.endTime)
      throw new Error("Enter a valid same-day trip window.");
    if (!run.pickup.trim() || !run.destination.trim() || (run.driverPhone.trim() && !run.driverName.trim()))
      throw new Error("Check the route and driver details.");
    if (!run.passengerKeys.length || run.passengerKeys.length > vehicle.capacity)
      throw new Error("Check passenger count and available seats.");
    if (slots.some(s => s.startTime < run.endTime && run.startTime < s.endTime &&
      (s.vehicleId === vehicle.id || plateKey(s.licensePlate) === plateKey(vehicle.licensePlate) ||
      (run.driverName.trim() && s.driverName.trim().toLowerCase() === run.driverName.trim().toLowerCase()))))
      throw new Error("The vehicle or driver has an overlapping trip.");
    slots.push({ ...run, licensePlate: vehicle.licensePlate });
    const travelers = new Map<string,string[]>();
    for (const key of run.passengerKeys) {
      const passenger = byPassenger.get(key);
      if (!passenger || allocated.has(key)) throw new Error("A passenger is unavailable or assigned twice.");
      allocated.add(key);
      const refs = travelers.get(passenger.bookingId) ?? [];
      refs.push(key.slice(passenger.bookingId.length + 1));
      travelers.set(passenger.bookingId, refs);
    }
    for (const [bookingId, employeeIds] of Array.from(travelers)) {
      const units = assignmentUnits.get(bookingId) ?? [];
      units.push({ unitId: run.id, vehicleId: vehicle.id, licensePlate: vehicle.licensePlate,
        vehicleType: vehicle.type, brand: vehicle.brand, driverName: run.driverName,
        driverPhone: run.driverPhone, employeeIds });
      assignmentUnits.set(bookingId, units);
    }
  }
  const previous = new Set(day.runs.flatMap(r => r.passengerKeys));
  const bookings = data.bookings.map(b => {
    if (b.usingDate !== serviceDate) return b;
    const riders = roster(b);
    if (!riders.some(p => allocated.has(p.key) || previous.has(p.key))) return b;
    if (!canConfirmTransport(b)) throw new Error("This booking is no longer editable.");
    if (!riders.every(p => allocated.has(p.key))) return { ...b, status: "approved" as const, assignment: undefined };
    return { ...b, status: "assigned" as const, assignment: { assignedAt: new Date().toISOString(),
      accepted: false, manualTransportUnits: assignmentUnits.get(b.id) } };
  });
  const editableIds = new Set(day.runs.map(run => run.id));
  const frozen = (data.planningDays?.[serviceDate]?.runs ?? []).filter(run => !editableIds.has(run.id));
  const previousRuns = data.planningDays?.[serviceDate]?.runs ?? [];
  const saved = runs.map(run => {
    const before = previousRuns.find(r => r.id === run.id && r.vehicleId === run.vehicleId);
    const vehicle = data.vehicles.find(v => v.id === run.vehicleId)!;
    return { ...run, savedProviderId: before ? before.savedProviderId : vehicle.providerId ?? null };
  });
  return { ...data, bookings, planningDays: { ...data.planningDays, [serviceDate]: { version: version + 1, runs: [...frozen, ...saved] } } };
}
