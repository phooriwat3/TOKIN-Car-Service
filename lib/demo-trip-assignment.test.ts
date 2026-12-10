import { describe, expect, it } from "vitest";
import { assertDemoTripAvailable, prepareDemoTrip, snapshotLegacyTrips } from "./demo-trip-assignment";
import { seedData } from "./mock-data";
import type { ManualTransportUnit } from "./types";

function fixture() {
  const data = snapshotLegacyTrips(structuredClone(seedData));
  const previous = data.bookings.find(b => b.id === "b3")!;
  const occupied = previous.assignment!.manualTransportUnits![0];
  const target = { ...previous, id: "next", assignment: undefined };
  const unit: ManualTransportUnit = { ...occupied, unitId: "next-unit", vehicleId: undefined,
    licensePlate: "Independent", driverName: "", driverPhone: "" };
  return { data, previous, occupied, target, unit };
}

describe("demo trip assignment", () => {
  it("preserves legacy driver access and plate snapshots through roster edits", () => {
    const { data, previous, occupied } = fixture();
    const originalPlate = occupied.licensePlate;
    const vehicle = data.vehicles.find(v => v.id === occupied.vehicleId)!;
    vehicle.licensePlate = "New name";
    vehicle.active = false;
    const saved = snapshotLegacyTrips(data).bookings.find(b => b.id === previous.id)!.assignment!;
    expect(saved.driverId).toBe(previous.assignment!.driverId);
    expect(saved.manualTransportUnits![0].licensePlate).toBe(originalPlate);
    expect(saved.manualTransportUnits![0].employeeIds).toEqual(["passenger:0"]);
  });

  it("rejects overlapping vehicles by ID or plate and drivers by name or phone", () => {
    const { data, target, occupied, unit } = fixture();
    for (const change of [{ vehicleId: occupied.vehicleId }, { licensePlate: occupied.licensePlate },
      { driverName: occupied.driverName.toUpperCase() }, { driverName: "Alternate", driverPhone: occupied.driverPhone }]) {
      expect(() => prepareDemoTrip(data, target, [{ ...unit, ...change }])).toThrow(/overlapping/);
    }
    const adjacent = { ...target, startTime: target.endTime, endTime: "15:00" };
    expect(prepareDemoTrip(data, adjacent, [{ ...unit, licensePlate: occupied.licensePlate }])[0].vehicleId).toBe(occupied.vehicleId);
    expect(() => prepareDemoTrip(data, target, [unit])).not.toThrow();
    expect(() => assertDemoTripAvailable(data, target, [unit, { ...unit, unitId: "other" }])).toThrow(/overlapping/);
  });

  it("checks roster capacity and archives even when the plate was entered manually", () => {
    const { data, target, occupied, unit } = fixture();
    const vehicle = data.vehicles.find(v => v.id === occupied.vehicleId)!;
    const manual = { ...unit, licensePlate: vehicle.licensePlate };
    expect(() => prepareDemoTrip(data, { ...target, numPassengers: vehicle.capacity + 1 }, [manual])).toThrow(/seats/);
    vehicle.active = false;
    expect(() => prepareDemoTrip(data, target, [manual])).toThrow(/active/);
  });

  it("lets GA add a pending driver one booking at a time within an existing batch", () => {
    const { data, target, previous, occupied } = fixture();
    const group = "batch-380a9d03-71de-4c2c-9084-957ade86108c:";
    occupied.unitId = group + previous.id;
    occupied.driverName = "";
    occupied.driverPhone = "";
    const next = { ...occupied, unitId: group + target.id, driverName: "Trip Driver", driverPhone: "0811111111" };
    expect(() => assertDemoTripAvailable(data, target, [next])).not.toThrow();
    expect(occupied.driverName).toBe("");
    data.bookings.push({ ...target, assignment: { ...previous.assignment!, manualTransportUnits: [next] } });
    const fill = { ...occupied, driverName: "TRIP DRIVER", driverPhone: next.driverPhone };
    expect(() => assertDemoTripAvailable(data, previous, [fill])).not.toThrow();
    expect(() => assertDemoTripAvailable(data, previous, [{ ...fill, driverPhone: "" }])).not.toThrow();
    expect(() => assertDemoTripAvailable(data, previous, [{ ...fill, driverName: "Other" }])).toThrow(/overlapping/);
    expect(() => assertDemoTripAvailable(data, previous, [{ ...fill, driverPhone: "0899999999" }])).toThrow(/overlapping/);
  });

  it("allows the existing batch to share one run within its pooled seat count", () => {
    const { data, target, previous, occupied } = fixture();
    const group = "batch-380a9d03-71de-4c2c-9084-957ade86108c:";
    occupied.unitId = group + previous.id;
    const next = { ...occupied, unitId: group + target.id };
    expect(() => prepareDemoTrip(data, target, [next])).not.toThrow();
    expect(() => prepareDemoTrip(data, target, [{ ...next, driverName: "Other" }])).toThrow(/overlapping/);
    const vehicle = data.vehicles.find(v => v.id === occupied.vehicleId)!;
    vehicle.capacity = 1;
    expect(() => prepareDemoTrip(data, target, [next])).toThrow(/seats/);
  });
});
