"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { addDays, format, parseISO, startOfWeek } from "date-fns";
import { useApp } from "@/components/app-provider";
import { useFleet } from "@/lib/use-fleet";
import { Badge, Button, Field, Select } from "@/components/ui";
import { PageHeader } from "@/components/page-header";
import { FleetTimelineView, type ScheduleTrip } from "@/components/fleet-timeline-view";
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  CarFront,
} from "lucide-react";
import { statusLabel } from "@/lib/business";
import { getBangkokDateString } from "@/lib/date-format";

type SqlTrip = Omit<ScheduleTrip, "status"> & {
  status: string;
  overtime: boolean;
  units: { vehicleId?: string | null; licensePlate: string; driverName: string }[];
};

export default function FleetCalendar({ sqlServer, initialDate, initialRequest }: {
  sqlServer: boolean; initialDate?: string; initialRequest?: string;
}) {
  const { data } = useApp();
  const [viewMode, setViewMode] = useState<"gantt" | "week">("gantt");
  const [resource, setResource] = useState("vehicles");
  const vehiclePlate = resource.startsWith("plate:") ? resource.slice(6) : "";
  const today = getBangkokDateString();

  const [date, setDate] = useState(initialDate ?? today);
  const days = useMemo(() => {
    const s = startOfWeek(parseISO(date), { weekStartsOn: 1 });
    return Array.from({ length: 7 }, (_, i) => addDays(s, i));
  }, [date]);

  const start = format(days[0], "yyyy-MM-dd");
  const sqlTrips = useQuery({
    queryKey: ["ga-fleet-schedule", start],
    enabled: sqlServer,
    queryFn: async ({ signal }): Promise<ScheduleTrip[]> => {
      const response = await fetch(`/api/transport/ga/schedule?start=${start}`, { signal, cache: "no-store" });
      if (!response.ok) throw new Error("Unable to load the fleet schedule.");
      const trips: SqlTrip[] = await response.json();
      return trips.map(({ status, units, overtime, ...trip }) => ({
        ...trip,
        status: status.replace(/[a-z][A-Z]/g, (pair) => pair[0] + "_" + pair[1]).toLowerCase() as ScheduleTrip["status"],
        assignment: { manualTransportUnits: units },
        href: overtime && status === "PendingOtVerification" ? `/admin/ot-verification?request=${trip.id}` :
          `${overtime ? "/admin/ot-assignments" : "/admin/bookings"}?request=${trip.id}`,
      }));
    },
  });
  const bookings: ScheduleTrip[] = sqlServer ? sqlTrips.data ?? [] : data.bookings;

  const fleet = useFleet(sqlServer);
  const roster = sqlServer ? fleet.vehicles.map(v => ({ ...v, brand: "", model: "" })) : data.vehicles;
  const end = format(days[6], "yyyy-MM-dd");
  const weekBookings = bookings.filter((trip) => trip.usingDate >= start && trip.usingDate <= end);
  const focusedTrip = weekBookings.find(trip => trip.id === initialRequest);
  const platesById = new Map(roster.map((vehicle) => [vehicle.id, vehicle.licensePlate]));
  function tripPlates(trip: ScheduleTrip) {
    const assignedPlate = platesById.get(trip.assignment?.vehicleId ?? "");
    return [assignedPlate, ...(trip.assignment?.manualTransportUnits ?? []).map(unit => platesById.get(unit.vehicleId ?? "") ?? unit.licensePlate)]
      .map((plate) => plate?.trim().toUpperCase()).filter((plate): plate is string => Boolean(plate));
  }
  const plates = Array.from(new Set([
    ...roster.filter(vehicle => vehicle.active).map((vehicle) => vehicle.licensePlate.trim().toUpperCase()),
    ...weekBookings.flatMap(tripPlates), vehiclePlate,
  ].filter(Boolean))).sort((a, b) => a.localeCompare(b));
  const visibleBookings = vehiclePlate
    ? weekBookings.filter((trip) => tripPlates(trip).includes(vehiclePlate))
    : weekBookings;

  return (
    <div className="space-y-5">
      {focusedTrip && <section aria-label="Selected request" className="flex flex-wrap items-center justify-between gap-3 border border-line bg-brand-50 p-3 text-sm">
        <p><strong>{focusedTrip.bookingNo}</strong> · {focusedTrip.startTime} · {focusedTrip.destination}</p>
        <Link className="min-h-10 content-center font-semibold text-brand-700 underline"
          href={focusedTrip.href ?? `/admin/bookings/${focusedTrip.id}`}>Back to request</Link>
      </section>}
      <PageHeader
        title="Schedule"
        description="View trips and resource availability."
        action={
          <div role="group" aria-label="Schedule controls" className="flex min-w-0 flex-wrap items-center gap-2">
            <Field label="Resource" className="w-full min-w-0 sm:w-44">
              <Select value={viewMode === "week" && resource === "drivers" ? "vehicles" : resource} onChange={(event) => setResource(event.target.value)}>
                <option value="vehicles">All vehicles</option>
                {viewMode === "gantt" && <option value="drivers">All drivers</option>}
                <optgroup label="Vehicle plates">
                  {plates.map((plate) => <option key={plate} value={`plate:${plate}`}>{plate}</option>)}
                </optgroup>
              </Select>
            </Field>
            <div className="flex items-center max-w-full rounded border border-line bg-white p-0.5" role="group" aria-label="Schedule view">
              <button
                type="button"
                aria-pressed={viewMode === "gantt"}
                onClick={() => setViewMode("gantt")}
                className={`flex min-h-10 items-center gap-1.5 rounded-sm px-2.5 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-brand ${
                  viewMode === "gantt"
                    ? "bg-brand-50 text-brand-800"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Clock size={14} />
                <span>Day timeline</span>
              </button>

              <button
                type="button"
                aria-pressed={viewMode === "week"}
                onClick={() => setViewMode("week")}
                className={`flex min-h-10 items-center gap-1.5 rounded-sm px-2.5 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-brand ${
                  viewMode === "week"
                    ? "bg-brand-50 text-brand-800"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <CalendarIcon size={14} />
                <span>Week calendar</span>
              </button>
            </div>

            <Link href="/admin/calendar/setup" className="inline-flex min-h-10 items-center gap-1.5 rounded px-2 text-sm font-semibold text-brand-700 hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
                <CarFront size={15} />
                <span>Daily transport setup</span>
            </Link>
          </div>
        }
      />

      {sqlServer && (sqlTrips.isPending || fleet.loading) ? <p role="status">Loading schedule…</p> :
       sqlServer && (sqlTrips.isError || fleet.error) ? <div role="alert" className="space-y-2"><p>Unable to load the fleet schedule.</p><Button variant="secondary" onClick={() => { void sqlTrips.refetch(); void fleet.retry(); }}>Try again</Button></div> :
       viewMode === "gantt" ? (
        <FleetTimelineView
          date={date}
          setDate={setDate}
          bookings={visibleBookings}
          vehiclePlate={vehiclePlate}
          shownResource={resource === "drivers" ? "Drivers" : "Vehicles"}
          vehicles={roster}
          drivers={sqlServer ? [] : data.drivers}
        />
      ) : (
        <div className="space-y-4">
          {/* Week Navigation */}
          <div className="flex flex-wrap items-center gap-3 py-1">
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                aria-label="Previous week"
                className="size-11 p-0"
                onClick={() => setDate(format(addDays(parseISO(date), -7), "yyyy-MM-dd"))}
              >
                <ChevronLeft size={16} />
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setDate(today)}
                className="min-h-11 text-xs font-semibold"
              >
                This week
              </Button>
              <Button
                variant="secondary"
                size="sm"
                aria-label="Next week"
                className="size-11 p-0"
                onClick={() => setDate(format(addDays(parseISO(date), 7), "yyyy-MM-dd"))}
              >
                <ChevronRight size={16} />
              </Button>
            </div>
            <p className="text-sm font-semibold text-ink" aria-live="polite">
              Week of {format(days[0], "d MMM")} – {format(days[6], "d MMM yyyy")}
            </p>
          </div>

          {/* 7-day Grid */}
          <div className="grid gap-px overflow-hidden rounded-lg border border-gray-200 bg-gray-200 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-7">
            {days.map((d) => {
              const ds = format(d, "yyyy-MM-dd");
              const items = visibleBookings.filter((b) => b.usingDate === ds)
                .sort((a, b) => a.startTime.localeCompare(b.startTime));
              const isToday = today === ds;

              return (
                <div
                  key={ds}
                  className="min-w-0 bg-white px-3 py-2.5 xl:min-h-36"
                >
                  <div className="mb-3 flex items-center justify-between">
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        {format(d, "EEE")}
                      </p>
                      <p
                        className={`text-lg font-extrabold ${
                          isToday ? "text-brand" : "text-slate-900"
                        }`}
                      >
                        {format(d, "d")}
                      </p>
                    </div>
                    {items.length > 0 && (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                        {items.length} {items.length === 1 ? "trip" : "trips"}
                      </span>
                    )}
                  </div>

                  <div className="space-y-2">
                    {items.length === 0 ? (
                      <p className="text-xs text-slate-600">
                        No bookings
                      </p>
                    ) : (
                      items.map((b) => (
                        <Link
                          key={b.id}
                          href={b.href ?? `/admin/bookings/${b.id}`}
                          className="block min-h-11 rounded-lg border-l-2 border-brand-500 bg-brand-50 px-3 py-2.5 text-xs hover:bg-brand-100 focus-visible:outline-2 focus-visible:outline-brand"
                        >
                          <p className="font-semibold tabular-nums text-brand-800">{b.startTime}–{b.endTime}</p>
                          <p className="my-1 break-words text-sm font-semibold text-ink">{b.destination}</p>
                          {!vehiclePlate && <p className="break-words text-gray-700">{tripPlates(b).join(", ")}</p>}
                          <p className="mb-2 break-words text-gray-600">{b.bookingNo} · {b.requesterName}</p>
                          <Badge status={b.status}>{statusLabel(b.status)}</Badge>
                        </Link>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

