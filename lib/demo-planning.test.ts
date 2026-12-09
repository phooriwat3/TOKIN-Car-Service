import { describe, expect, it } from "vitest";
import { applyDemoPlan, demoPlanningDay } from "./demo-planning";
import { seedData } from "./mock-data";
import type { PlanningRun } from "./transport-planning";

const date = seedData.bookings.find(b => b.id === "b2")!.usingDate;
const day = demoPlanningDay(seedData, date);
const keys = day.passengers.filter(p => p.bookingId === "b2").map(p => p.key);
const run: PlanningRun = { id: "run1", vehicleId: "v2", startTime: "10:00", endTime: "13:00",
  pickup: "Airport", destination: "Office", driverName: "", driverPhone: "", passengerKeys: keys };

describe("planning the local demo day", () => {
  it("keeps a partial request approved and projects a completed allocation into tracking", () => {
    const partial = applyDemoPlan(seedData, date, 0, [{ ...run, passengerKeys: keys.slice(0,1) }]);
    expect(partial.bookings.find(b => b.id === "b2")?.status).toBe("approved");
    const complete = applyDemoPlan(partial, date, 1, [run]);
    expect(complete.bookings.find(b => b.id === "b2")?.assignment?.manualTransportUnits?.[0].employeeIds).toEqual(["passenger:0", "passenger:1"]);
    expect(demoPlanningDay(complete, date).passengers).toHaveLength(day.passengers.length);
    expect(applyDemoPlan(complete, date, 2, []).bookings.find(b => b.id === "b2")?.status).toBe("approved");
  });
  it("rejects stale, duplicate and conflicting assignments", () => {
    expect(() => applyDemoPlan(seedData, date, 3, [run])).toThrow(/changed/);
    expect(() => applyDemoPlan(seedData, date, 0, [{ ...run, passengerKeys: [keys[0], keys[0]] }])).toThrow(/twice/);
    expect(() => applyDemoPlan(seedData, date, 0, [run, { ...run, id: "run2" }])).toThrow(/overlapping/);
  });
});
