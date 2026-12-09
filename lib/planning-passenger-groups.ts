import type { PlanningPassenger } from "./transport-planning";

const departureWindowMinutes = 30;

function departureMinutes(time: string) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return undefined;
  const [hour, minute] = time.split(":").map(Number);
  return hour * 60 + minute;
}

/** Passengers passed by the board belong to a single service day. */
export function groupPlanningPassengers(passengers: PlanningPassenger[]) {
  type Group = { firstKey: string; destination: string; firstDeparture: string; lastDeparture: string; bookings: Map<string, PlanningPassenger[]> };
  const groups: Group[] = [];
  const latest = new Map<string, { firstMinute: number; group: Group }>();
  for (const passenger of [...passengers].sort((a, b) => a.startTime.localeCompare(b.startTime) || a.bookingNo.localeCompare(b.bookingNo))) {
    const destination = passenger.destination.trim().replace(/\s+/g, " ");
    const key = destination.normalize("NFKC").toLowerCase();
    const minute = departureMinutes(passenger.startTime);
    const prior = key && minute !== undefined ? latest.get(key) : undefined;
    let group: Group;
    if (prior && minute !== undefined && minute - prior.firstMinute <= departureWindowMinutes) {
      group = prior.group;
      group.lastDeparture = passenger.startTime;
    } else {
      group = { firstKey: passenger.key, destination, firstDeparture: passenger.startTime, lastDeparture: passenger.startTime, bookings: new Map() };
      groups.push(group);
      if (key && minute !== undefined) latest.set(key, { firstMinute: minute, group });
    }
    const booking = group.bookings.get(passenger.bookingId) ?? [];
    booking.push(passenger);
    group.bookings.set(passenger.bookingId, booking);
  }
  return groups;
}
