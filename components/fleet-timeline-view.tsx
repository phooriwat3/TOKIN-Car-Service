"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { addDays, format, parseISO } from "date-fns";
import { AlertTriangle, ChevronLeft, ChevronRight } from "lucide-react";
import type { Booking, Driver, Vehicle } from "@/lib/types";
import { getBangkokDateString, getBangkokTimeString } from "@/lib/date-format";
import { statusLabel } from "@/lib/business";
import { getOperationalStage, isBookingReadyForAssignment } from "@/lib/operations-queue";
import { Badge, Button } from "./ui";

export type ScheduleTrip = Pick<Booking, "id" | "bookingNo" | "usingDate" | "startTime" | "endTime" | "status" | "destination" | "requesterName"> & {
  href?: string;
  assignment?: {
    vehicleId?: string;
    driverId?: string;
    manualTransportUnits?: { vehicleId?: string | null; licensePlate: string; driverName: string }[];
  };
};

const defaultStartHour = 6;
const scheduleEnd = 24 * 60;


type Resource = {
  id: string;
  label: string;
  description: string;
  active?: boolean;
  bookings: ScheduleTrip[];
};

function minutes(time: string) {
  const [hour, minute] = time.split(":").map(Number);
  return (hour || 0) * 60 + (minute || 0);
}

function resourceTrips(bookings: ScheduleTrip[], startHour: number) {
  const scheduleStart = startHour * 60;
  const laneEnds: number[] = [];
  return [...bookings].sort((a, b) => a.startTime.localeCompare(b.startTime)).map((booking) => {
    const start = minutes(booking.startTime);
    const end = minutes(booking.endTime);
    const otherTrips = bookings.filter((other) => other.id !== booking.id);
    const overlap = otherTrips.some((other) => start < minutes(other.endTime) && end > minutes(other.startTime));
    const shortGap = otherTrips.some((other) => {
      const gap = Math.max(start - minutes(other.endTime), minutes(other.startTime) - end);
      return gap >= 0 && gap < 30;
    });
    const barStart = Math.min(scheduleEnd - 30, Math.max(start, scheduleStart));
    const barEnd = Math.min(scheduleEnd, Math.max(end, barStart + 30));
    const lane = laneEnds.findIndex((laneEnd) => laneEnd <= barStart);
    const track = lane < 0 ? laneEnds.length : lane;
    laneEnds[track] = barEnd;
    return {
      booking,
      track,
      left: ((barStart - scheduleStart) / (scheduleEnd - scheduleStart)) * 100,
      width: ((barEnd - barStart) / (scheduleEnd - scheduleStart)) * 100,
      warning: overlap ? "Overlapping trips" : shortGap ? "Less than 30 min between trips" : undefined,
    };
  });
}

function addManualResources(
  resources: Resource[],
  bookings: ScheduleTrip[],
  field: "licensePlate" | "driverName",
) {
  const rosterLabels = new Set(resources.map((resource) => resource.label.trim().toLowerCase()));
  const rosterIds = new Set(resources.map(resource => resource.id));
  const external = new Map<string, Resource>();
  for (const booking of bookings) {
    for (const unit of booking.assignment?.manualTransportUnits ?? []) {
      if (field === "licensePlate" && unit.vehicleId && rosterIds.has(unit.vehicleId)) continue;
      const label = unit[field]?.trim();
      const key = label?.toLowerCase();
      if (!key || rosterLabels.has(key)) continue;
      const resource = external.get(key) ?? { id: `manual-${key}`, label, description: "Outside roster", bookings: [] };
      if (!resource.bookings.includes(booking)) resource.bookings.push(booking);
      external.set(key, resource);
    }
  }
  return resources.concat(Array.from(external.values()));
}

export function FleetTimelineView({
  bookings,
  vehicles,
  drivers,
  date,
  setDate,
  vehiclePlate,
  shownResource,
}: {
  bookings: ScheduleTrip[];
  vehicles: Pick<Vehicle, "id" | "licensePlate" | "brand" | "model" | "capacity" | "active">[];
  drivers: Driver[];
  vehiclePlate: string;
  shownResource: "Vehicles" | "Drivers";
  date: string;
  setDate: (date: string) => void;
}) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const refresh = () => setNow(new Date());
    refresh();
    const timer = window.setInterval(refresh, 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const today = getBangkokDateString(now ?? new Date());
  const currentTime = now && date === today ? getBangkokTimeString(now) : null;
  const dayBookings = bookings.filter((booking) => booking.usingDate === date &&
    booking.status !== "cancelled" && booking.status !== "rejected");
  const firstHour = currentTime ? Math.min(defaultStartHour, Math.floor(minutes(currentTime) / 60)) : defaultStartHour;
  const startHour = dayBookings.reduce((start, trip) => Math.min(start, Math.floor(minutes(trip.startTime) / 60)), firstHour);
  const nowPercent = currentTime ? (minutes(currentTime) - startHour * 60) / (scheduleEnd - startHour * 60) * 100 : null;
  const hours = Array.from({ length: 24 - startHour }, (_, i) => startHour + i);
  const vehicleRows = addManualResources(vehicles.map((vehicle): Resource => ({
    id: vehicle.id,
    label: vehicle.licensePlate,
    description: [[vehicle.brand, vehicle.model].filter(Boolean).join(" "), `${vehicle.capacity} seats`].filter(Boolean).join(" · "),
    active: vehicle.active,
    bookings: dayBookings.filter((booking) =>
      booking.assignment?.vehicleId === vehicle.id ||
      booking.assignment?.manualTransportUnits?.some((unit) =>
        unit.vehicleId ? unit.vehicleId === vehicle.id : unit.licensePlate?.trim().toLowerCase() === vehicle.licensePlate.trim().toLowerCase())),
  })).filter(row => row.active || row.bookings.length), dayBookings, "licensePlate");
  const driverRows = addManualResources(drivers.map((driver): Resource => ({
    id: driver.id,
    label: driver.fullName,
    description: [driver.phone, driver.employeeId].filter(Boolean).join(" · "),
    active: driver.active,
    bookings: dayBookings.filter((booking) =>
      booking.assignment?.driverId === driver.id ||
      booking.assignment?.manualTransportUnits?.some((unit) =>
        unit.driverName?.trim().toLowerCase() === driver.fullName.trim().toLowerCase())),
  })), dayBookings, "driverName");
  const visibleVehicles = vehiclePlate ? vehicleRows.filter((row) => row.label.trim().toUpperCase() === vehiclePlate) : vehicleRows;
  const freeVehicles = visibleVehicles.filter((item) => item.active && item.bookings.length === 0).length;
  const freeDrivers = driverRows.filter((item) => item.active && item.bookings.length === 0).length;
  const unassigned = dayBookings.filter(isBookingReadyForAssignment);
  const pendingReview = dayBookings.filter((booking) => getOperationalStage(booking) === "needs_review");
  const otherAssignments = dayBookings.filter((booking) =>
    booking.assignment?.manualTransportUnits?.length &&
    !vehicleRows.some((row) => row.bookings.includes(booking)) &&
    !driverRows.some((row) => row.bookings.includes(booking)));

  return (
    <div className="space-y-4">
      <section aria-label="Schedule date and availability" className="space-y-1">
        <div className="flex flex-wrap items-center gap-2 py-1">
          <Button type="button" variant="secondary" size="sm" className="size-11 p-0" aria-label="Previous day"
            onClick={() => setDate(format(addDays(parseISO(date), -1), "yyyy-MM-dd"))}>
            <ChevronLeft size={17} aria-hidden="true" />
          </Button>
          <Button type="button" variant={date === today ? "primary" : "secondary"} className="min-h-11" onClick={() => setDate(today)}>Today</Button>
          <Button type="button" variant="secondary" size="sm" className="size-11 p-0" aria-label="Next day"
            onClick={() => setDate(format(addDays(parseISO(date), 1), "yyyy-MM-dd"))}>
            <ChevronRight size={17} aria-hidden="true" />
          </Button>
          <input type="date" aria-label="Schedule date" value={date}
            className="min-h-11 max-w-full rounded-md border border-gray-200 bg-white px-3 text-sm font-medium text-ink focus-visible:outline-2 focus-visible:outline-brand"
            onChange={(event) => { if (/^\d{4}-\d{2}-\d{2}$/.test(event.target.value)) setDate(event.target.value); }} />

        </div>
        <ul className="flex flex-wrap gap-x-5 gap-y-1 py-1 text-sm text-slate-700" aria-label="Availability on the selected date">
          {vehiclePlate
            ? <li><strong>{dayBookings.length}</strong> {dayBookings.length === 1 ? "trip" : "trips"} for {vehiclePlate}</li>
            : <li><strong>{freeVehicles}</strong> active vehicles with no trips</li>}
          {!vehiclePlate && <li><strong>{freeDrivers}</strong> active drivers with no trips</li>}
          {!vehiclePlate && <li><strong>{unassigned.length}</strong> requests awaiting fleet</li>}
        </ul>
      </section>

      <section aria-labelledby="fleet-schedule-title" className="min-w-0 overflow-hidden rounded-lg border border-line bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
          <div>
            <h2 id="fleet-schedule-title" className="font-semibold text-ink">Daily fleet schedule</h2>
            <p className="mt-1 text-xs text-slate-600">{String(startHour).padStart(2, "0")}:00–24:00 · Thailand time</p>
          </div>
          {currentTime && <time className="text-xs font-semibold tabular-nums text-brand-700" dateTime={currentTime}>Now {currentTime}</time>}
        </div>
        <div className="overflow-x-auto overscroll-x-contain xl:focus-visible:outline-2 xl:focus-visible:outline-brand" tabIndex={0} role="region" aria-label="Fleet schedule by resource">
          <div className="relative xl:min-w-[920px]">
            <div className="hidden border-b border-line bg-slate-50 xl:flex" aria-hidden="true">
              <p className="w-48 shrink-0 px-3 py-2 text-xs font-semibold text-ink">{shownResource}</p>
              <div className="grid flex-1" style={{ gridTemplateColumns: `repeat(${hours.length}, minmax(0, 1fr))` }}>
                {hours.map((hour, index) => <span key={hour} className="py-2 text-[11px] tabular-nums text-slate-600">{index % 2 === 0 ? `${String(hour).padStart(2, "0")}:00` : ""}</span>)}
              </div>
            </div>
            {nowPercent !== null && (
              <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-48 right-0 z-10 hidden xl:block">
                <span className="absolute inset-y-0 w-px bg-brand-600" style={{ left: `${nowPercent}%` }}>
                  <span className="absolute -left-1 top-0 size-2 rounded-full bg-brand-600" />
                </span>
              </div>
            )}
            <ResourceRows title={shownResource} resources={shownResource === "Vehicles" ? visibleVehicles : driverRows} startHour={startHour} />
          </div>
        </div>
      </section>

      {unassigned.length > 0 && <DateQueue title="Requests awaiting fleet" bookings={unassigned} />}
      {pendingReview.length > 0 && <DateQueue title="Requests awaiting review" bookings={pendingReview} />}
      {otherAssignments.length > 0 && <DateQueue title="Other assigned trips" bookings={otherAssignments} />}
    </div>
  );
}

function ResourceRows({ title, resources, startHour }: { title: string; resources: Resource[]; startHour: number }) {
  return (
    <section aria-label={title}>
      <h3 className="sr-only">{title} ({resources.length})</h3>
      {resources.length === 0 && <p className="px-3 py-3 text-sm text-slate-600">No {title.toLowerCase()} in the roster.</p>}
      <ul className="divide-y divide-gray-100">
        {resources.map((resource) => {
          const trips = resourceTrips(resource.bookings, startHour);
          const laneCount = Math.max(1, ...trips.map((trip) => trip.track + 1));
          return (
            <li key={resource.id} className="min-w-0 xl:flex">
              <div className="min-w-0 px-3 py-2.5 xl:w-48 xl:shrink-0 xl:border-r xl:border-gray-100">
                <p className="break-words text-sm font-semibold text-ink">{resource.label}</p>
                {resource.description && <p className="mt-0.5 break-words text-xs text-slate-600">{resource.description}</p>}
                {resource.active === false && <p className="mt-0.5 text-xs font-medium text-amber-800">Inactive</p>}
                {resource.active && trips.length === 0 && <p className="mt-0.5 text-xs font-medium text-green-800">Available all day</p>}
              </div>
              <div className="relative hidden min-w-0 flex-1 xl:block" style={{ backgroundImage: "linear-gradient(to right, #f0f0f0 1px, transparent 1px)", backgroundSize: `${200 / (24 - startHour)}% 100%`, minHeight: laneCount * 44 + 8 }}>
                {trips.map(({ booking, track, left, width, warning }) => (
                  <Link
                    key={booking.id}
                    href={booking.href ?? `/admin/bookings/${booking.id}`}
                    className={`absolute flex h-10 min-w-0 items-center gap-1 overflow-hidden rounded-md border-l-2 px-2 text-xs font-semibold focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-ink ${warning ? "border-amber-500 bg-amber-100 text-amber-950" : "border-brand bg-brand-50 text-brand-900 hover:bg-brand-100"}`}
                    style={{ left: `${left}%`, width: `${width}%`, top: 4 + track * 44 }}
                    title={`${booking.bookingNo} · ${booking.startTime}–${booking.endTime} · ${booking.destination}${warning ? ` · ${warning}` : ""}`}
                  >
                    {warning && <AlertTriangle size={13} className="shrink-0" aria-hidden="true" />}
                    {warning && <span className="sr-only">{warning}. </span>}
                    <span className="min-w-0"><span className="block truncate">{booking.destination}</span><span className="block truncate text-[10px] font-normal tabular-nums">{booking.startTime}–{booking.endTime}</span></span>
                  </Link>
                ))}
              </div>
              {trips.length > 0 && (
                <ul className="divide-y divide-gray-100 border-t border-line bg-slate-50 px-3 xl:hidden">
                  {trips.map(({ booking, warning }) => <li key={booking.id}><TripLink booking={booking} warning={warning} /></li>)}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function TripLink({ booking, warning }: { booking: ScheduleTrip; warning?: string }) {
  return (
    <Link href={booking.href ?? `/admin/bookings/${booking.id}`} className="block min-h-11 rounded-sm py-2.5 text-sm text-ink hover:text-brand-800 focus-visible:outline-2 focus-visible:outline-brand">
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-semibold tabular-nums">{booking.startTime}–{booking.endTime}</span>
        <Badge status={booking.status}>{statusLabel(booking.status)}</Badge>
      </span>
      <span className="mt-1 block break-words">{booking.destination}</span>
      <span className="text-xs text-slate-600">{booking.bookingNo} · {booking.requesterName}</span>
      {warning && <span className="mt-1 flex items-center gap-1 text-xs font-semibold text-amber-900"><AlertTriangle size={14} aria-hidden="true" />{warning}</span>}
    </Link>
  );
}

function DateQueue({ title, bookings }: { title: string; bookings: ScheduleTrip[] }) {
  return (
    <section aria-label={title} className="rounded-lg border border-line bg-white px-3">
      <h2 className="border-b border-line py-3 text-sm font-semibold text-ink">{title}</h2>
      <ul className="divide-y divide-gray-100">
        {bookings.map((booking) => <li key={booking.id}><TripLink booking={booking} /></li>)}
      </ul>
    </section>
  );
}
