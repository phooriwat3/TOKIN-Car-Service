import { plateKey } from "./demo-trip-assignment";
import type { PlanningDay, PlanningPassenger, PlanningRun } from "./transport-planning";

export type VerifiedRoute = { pickup: string; destinationA: string; destinationB: string };
export interface PlanningEvidence {
  history: { vehicleId: string; pickup: string; destination: string; count: number }[];
  routes: VerifiedRoute[];
}
export type PlanningSuggestion = Omit<PlanningRun, "id" | "driverName" | "driverPhone"> & { reason: string };
export const routeKey = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();

export function compatibleDestination(pickup: string, a: string, b: string, routes: VerifiedRoute[]) {
  if (!routeKey(pickup) || !routeKey(a) || !routeKey(b)) return false;
  if (routeKey(a) === routeKey(b)) return true;
  return routes.some(r => routeKey(r.pickup) === routeKey(pickup) &&
    ((routeKey(r.destinationA) === routeKey(a) && routeKey(r.destinationB) === routeKey(b)) ||
     (routeKey(r.destinationA) === routeKey(b) && routeKey(r.destinationB) === routeKey(a))));
}

type VehicleCandidate = { id: string; capacity: number; licensePlate: string; active: boolean };
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

export function recommendRuns(day: PlanningDay, runs: PlanningRun[], vehicles: VehicleCandidate[], evidence: PlanningEvidence): PlanningSuggestion[] {
  const used = new Set(runs.flatMap(r => r.passengerKeys));
  const suggestions: PlanningSuggestion[] = [];
  const passengers = day.passengers.filter(p => !used.has(p.key) && routeKey(p.pickup) && routeKey(p.destination) &&
    p.startTime < p.endTime).sort((a,b) => a.startTime.localeCompare(b.startTime) || a.key.localeCompare(b.key));
  const groups: PlanningPassenger[][] = [];
  for (const passenger of passengers) {
    const group = groups.find(g => routeKey(g[0].pickup) === routeKey(passenger.pickup) &&
      minutes(passenger.startTime) - minutes(g[0].startTime) <= 30 &&
      g.every(p => passenger.startTime < p.endTime && compatibleDestination(p.pickup, p.destination, passenger.destination, evidence.routes)));
    if (group) group.push(passenger);
    else groups.push([passenger]);
  }
  for (const group of groups) {
    let remaining = group;
    while (remaining.length) {
      const pickup = remaining[0].pickup;
      const options = vehicles.filter(v => v.active && v.capacity > 0).flatMap(vehicle => {
        const riders = remaining.slice(0, vehicle.capacity);
        const startTime = riders[riders.length - 1].startTime;
        const endTime = riders.reduce((end, p) => end > p.endTime ? end : p.endTime, startTime);
        const blocked = [...day.busy, ...runs, ...suggestions].some(slot =>
          (slot.vehicleId === vehicle.id || ("licensePlate" in slot && plateKey(slot.licensePlate) === plateKey(vehicle.licensePlate))) &&
          slot.startTime < endTime && startTime < slot.endTime);
        if (blocked) return [];
        const history = evidence.history.filter(h => h.vehicleId === vehicle.id && routeKey(h.pickup) === routeKey(pickup));
        const exact = history.filter(h => riders.some(p => routeKey(p.destination) === routeKey(h.destination))).reduce((n,h) => n + h.count, 0);
        const related = history.filter(h => riders.some(p => compatibleDestination(pickup, p.destination, h.destination, evidence.routes)))
          .reduce((n,h) => n + h.count, 0);
        return [{vehicle, riders, startTime, endTime, exact, related}];
      }).sort((a,b) => b.riders.length - a.riders.length || b.exact - a.exact || b.related - a.related ||
        a.vehicle.capacity - b.vehicle.capacity || a.vehicle.licensePlate.localeCompare(b.vehicle.licensePlate));
      const best = options[0];
      if (!best) break;
      const stops = Array.from(new Map(best.riders.map(p => [routeKey(p.destination),p.destination])).values());
      const route = stops.length > 1 ? "Verified compatible stops" : "Matching pickup and destination";
      const tripCount = best.exact || best.related;
      const history = tripCount ? ` · ${tripCount} past trip${tripCount === 1 ? "" : "s"} on ${best.exact ? "this route" : "a verified route"}` : "";
      suggestions.push({vehicleId: best.vehicle.id, pickup, destination: stops.join(" / "), startTime: best.startTime,
        endTime: best.endTime, passengerKeys: best.riders.map(p => p.key),
        reason: `${route} · ${best.riders.length} of ${best.vehicle.capacity} seats${history}`});
      remaining = remaining.slice(best.riders.length);
    }
  }
  return suggestions;
}
