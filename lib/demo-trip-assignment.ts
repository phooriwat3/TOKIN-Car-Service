import { overlaps } from "./business";
import type { AppData, Booking, ManualTransportUnit } from "./types";

export const plateKey = (value: string) => value.toUpperCase().replace(/[\s-]/g, "");

export function snapshotLegacyTrips(data: AppData): AppData {
  return { ...data, bookings: data.bookings.map(booking => {
    const assignment = booking.assignment;
    if (!assignment?.vehicleId || assignment.manualTransportUnits?.length) return booking;
    const vehicle = data.vehicles.find(item => item.id === assignment.vehicleId);
    if (!vehicle) return booking;
    const driver = data.drivers.find(item => item.id === assignment.driverId);
    const employeeIds = booking.requestType === "overtime"
      ? (booking.overtimeEmployees ?? []).filter(person => person.transportRequired).map(person => person.employeeId)
      : Array.from({ length: booking.passengerList.length || booking.numPassengers }, (_, i) => `passenger:${i}`);
    return { ...booking, assignment: { ...assignment, manualTransportUnits: [{
      unitId: booking.id, vehicleId: vehicle.id, licensePlate: vehicle.licensePlate, vehicleType: vehicle.type,
      brand: vehicle.brand, driverName: driver?.fullName ?? "", driverPhone: driver?.phone ?? "", employeeIds,
    }] } };
  }) };
}

function batchKey(unitId: string, bookingId: string) {
  const suffix = `:${bookingId}`;
  if (!unitId.endsWith(suffix)) return null;
  const group = unitId.slice(0, -suffix.length);
  return /^batch-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(group) ? group : null;
}

export function assertDemoTripAvailable(data: AppData, target: Booking, units: ManualTransportUnit[]) {
  const runs = data.planningDays?.[target.usingDate]?.runs ?? [];
  for (const run of runs) {
    if (run.passengerKeys.some(key => key.startsWith(target.id + "/")))
      throw new Error("Edit this pooled booking in Transport Planning.");
    if (target.startTime >= run.endTime || run.startTime >= target.endTime) continue;
    const vehicle = data.vehicles.find(v => v.id === run.vehicleId);
    if (units.some(u => u.vehicleId === run.vehicleId ||
        (vehicle && plateKey(vehicle.licensePlate) === plateKey(u.licensePlate)) ||
        (u.driverName.trim() && u.driverName.trim().toLowerCase() === run.driverName.trim().toLowerCase())))
      throw new Error("The vehicle or driver already has an overlapping planned run.");
  }
  const occupied = data.bookings.filter(booking => booking.id !== target.id && booking.usingDate === target.usingDate &&
    ["assigned", "scheduled", "in_progress"].includes(booking.status))
    .flatMap(booking => (booking.assignment?.manualTransportUnits ?? []).map(unit => ({ booking, unit })));
  for (const unit of units) {
    const name = unit.driverName.trim().toLowerCase();
    const phone = unit.driverPhone.trim();
    const group = batchKey(unit.unitId, target.id);
    let batchDriverName = name;
    let batchDriverPhone = phone;
    let passengers = unit.employeeIds.length;
    if (phone && !name) throw new Error("Enter a driver name with the phone number.");
    for (const entry of occupied) {
      const other = entry.unit;
      const sameVehicle = Boolean(unit.vehicleId && unit.vehicleId === other.vehicleId) ||
        plateKey(unit.licensePlate) === plateKey(other.licensePlate);
      const otherName = (other.driverName ?? "").trim().toLowerCase();
      const otherPhone = (other.driverPhone ?? "").trim();
      if (group && entry.booking.id !== target.id && group === batchKey(other.unitId, entry.booking.id) &&
          sameVehicle && (!batchDriverName || !otherName || batchDriverName === otherName) &&
          (!batchDriverPhone || !otherPhone || batchDriverPhone === otherPhone)) {
        batchDriverName ||= otherName;
        batchDriverPhone ||= otherPhone;
        passengers += other.employeeIds?.length ?? 0;
        continue;
      }
      if (overlaps(target, entry.booking) && (sameVehicle || (name && name === otherName) || (phone && phone === otherPhone)))
        throw new Error("The vehicle or driver already has an overlapping trip.");
    }
    const capacity = group && data.vehicles.find(v => v.id === unit.vehicleId)?.capacity;
    if (capacity && passengers > capacity) throw new Error("The vehicle has too few passenger seats.");
    occupied.push({ booking: target, unit });
  }
}

export function prepareDemoTrip(data: AppData, target: Booking, units: ManualTransportUnit[]): ManualTransportUnit[] {
  const resolved = units.map(unit => {
    const vehicle = unit.vehicleId ? data.vehicles.find(v => v.id === unit.vehicleId)
      : data.vehicles.find(v => plateKey(v.licensePlate) === plateKey(unit.licensePlate));
    if ((unit.vehicleId && !vehicle) || vehicle?.active === false)
      throw new Error("Select an active vehicle before confirming the assignment.");
    if (!vehicle) return unit;
    if (unit.employeeIds.length > vehicle.capacity ||
      (units.length === 1 && target.requestType !== "overtime" && target.numPassengers > vehicle.capacity))
      throw new Error("The vehicle has too few passenger seats.");
    return { ...unit, vehicleId: vehicle.id, licensePlate: vehicle.licensePlate,
      vehicleType: vehicle.type, brand: vehicle.brand,
      contractorName: data.serviceProviders?.find(p => p.id === vehicle.providerId)?.companyName ?? unit.contractorName };
  });
  assertDemoTripAvailable(data, target, resolved);
  return resolved;
}
