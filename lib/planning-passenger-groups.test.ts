import { describe, expect, it } from "vitest";
import type { PlanningPassenger } from "./transport-planning";
import { groupPlanningPassengers } from "./planning-passenger-groups";

function rider(key: string, startTime: string, destination = "Bang Na"): PlanningPassenger {
  return { key, bookingId: key, bookingNo: key, startTime, destination, pickup: "TOKIN", endTime: "11:00", name: key };
}

describe("service-day passenger groups", () => {
  it("groups the same destination within 30 minutes of the first departure and retains bookings", () => {
    const list = [rider("c", "09:00"), rider("b", "08:30", "  BANG  NA "), rider("d", "08:15", "Bang Bua Thong"), rider("a", "08:00")];
    const groups = groupPlanningPassengers(list);
    expect(groups.map(group => Array.from(group.bookings.keys()))).toEqual([["a", "b"], ["d"], ["c"]]);
    expect(groups[0].lastDeparture).toBe("08:30");
  });

  it("keeps unknown destinations and departure windows separate", () => {
    const list = [rider("a", "08:00", ""), rider("b", "08:00", ""), rider("c", ""), rider("d", "")];
    expect(groupPlanningPassengers(list)).toHaveLength(4);
  });
});
