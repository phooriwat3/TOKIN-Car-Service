import type { ReactNode } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Car,
  CheckCircle2,
  Download,
  MapPin,
  Phone,
  UserRound,
} from "lucide-react";
import { Card } from "@/components/ui";
import { PublicFooter, PublicHeader } from "@/components/brand";
import { loadPublicAssignment } from "@/lib/public-assignment";
import { EmployeeTripOverview } from "@/components/employee-trip-overview";
import { statusLabel } from "@/lib/business";
import { buildGoogleMapsUrl } from "@/components/google-map-links";

export const metadata = { referrer: "no-referrer" as const, robots: { index: false, follow: false } };

export default async function AssignmentPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  const result = await loadPublicAssignment(token);

  if (!result.assignment) {
    return (
      <Page>
        <Card className="mx-auto max-w-md p-5 text-center sm:p-7">
          <AlertTriangle className="mx-auto text-amber-600" size={36} />
          <h1 className="mt-3 text-xl font-bold">Assignment unavailable</h1>
          <p className="mt-2 text-sm text-gray-600">
            {result.error || "Unable to load assignment."}
          </p>
          <Link href="/request/track" className="mt-4 inline-flex min-h-11 items-center rounded-md bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700">
            Open a different link
          </Link>
        </Card>
      </Page>
    );
  }

  const assignment = result.assignment;
  const pdfUrl = `/api/request/assignment/pdf?token=${encodeURIComponent(token || "")}`;
  const directionsUrl = buildGoogleMapsUrl("directions", assignment.pickupLocation, assignment.destination);

  return (
    <Page>
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3 sm:mb-6">
        <div>
          <p className="text-sm font-semibold text-brand-700">{assignment.requestNo}</p>
          <h1 className="mt-1 text-[30px] font-bold leading-tight tracking-tight sm:text-[36px]">Trip assignment</h1>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-sm font-semibold text-emerald-900">
          <CheckCircle2 size={16} aria-hidden="true" />
          {assignment.status === "assigned" ? "Vehicle assigned" : statusLabel(assignment.status)}
        </span>
      </header>
      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:gap-6">
        <div className="min-w-0">

      {assignment.transportUnits?.length ? (
        <div className="space-y-4">
          <h2 className="font-bold">
            Vehicles and drivers ({assignment.transportUnits.length})
          </h2>
          {assignment.transportUnits.map((unit, index) => (
            <div key={unit.unitId || index} className="grid gap-3 sm:grid-cols-2">
              <Card className="min-w-0 p-4">
                <div className="flex items-center gap-2 text-brand">
                  <Car size={20} />
                  <h3 className="font-bold">Vehicle {index + 1}</h3>
                </div>
                <p className="mt-2 break-words text-lg font-semibold">{unit.licensePlate}</p>
                <p className="mt-1 text-sm text-gray-600">
                  {unit.brand} {unit.vehicleType}
                </p>
                {unit.startTime && <p className="mt-2 text-sm">{unit.startTime}&ndash;{unit.endTime} &middot; {unit.pickup} &rarr; {unit.destination}</p>}
              </Card>
              <Card className="min-w-0 p-4">
                <div className="flex items-center gap-2 text-brand">
                  <UserRound size={20} />
                  <h3 className="font-bold">Driver {index + 1}</h3>
                </div>
                <p className="mt-2 break-words text-lg font-semibold">{unit.driverName || "Driver pending"}</p>
                {unit.driverPhone && <p className="mt-1 flex items-center gap-2 break-all text-sm text-gray-600">
                  <Phone size={15} className="shrink-0" aria-hidden="true" />
                  {unit.driverPhone}
                </p>}
              </Card>
              <Card className="min-w-0 p-4 sm:col-span-2">
                <div className="flex items-center gap-2 text-brand">
                  <UserRound size={20} />
                  <h3 className="font-bold">
                    Passengers ({unit.employeeIds?.length || 0})
                  </h3>
                </div>
                <div className="mt-4 grid gap-2 sm:grid-cols-2">
                  {(unit.employeeIds ?? []).map((employeeId) => {
                    const employee = assignment.overtimeEmployees.find(
                      (item) => item.employee_id === employeeId,
                    );
                    const passengerIndex = /^passenger[:-]\d+$/.test(employeeId)
                      ? Number(employeeId.slice(10))
                      : -1;
                    const passenger = passengerIndex >= 0
                      ? assignment.passengers[passengerIndex]
                      : undefined;
                    return (
                      <div
                        key={employeeId}
                        className="min-w-0 break-words rounded-md bg-slate-50 p-3 text-sm"
                      >
                        <p className="font-semibold">
                          {employee?.employee_name || passenger?.name || employeeId}
                        </p>
                        <p className="mt-1 text-xs text-gray-600">
                          Drop-off: {employee?.bus_stop || passenger?.destination || assignment.destination || "-"}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </Card>
            </div>
          ))}
        </div>
      ) : assignment.vehicle.licensePlate ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Card className="min-w-0 p-4">
            <div className="flex items-center gap-2 text-brand">
              <Car size={20} />
              <h2 className="font-bold">Vehicle</h2>
            </div>
            <p className="mt-2 break-words text-lg font-semibold">
              {assignment.vehicle.licensePlate}
            </p>
            <p className="mt-1 text-sm text-gray-600">
              {assignment.vehicle.brand} {assignment.vehicle.model}
            </p>
            {assignment.vehicle.color && (
              <p className="mt-3 text-xs text-gray-500">
                Color: {assignment.vehicle.color}
              </p>
            )}
          </Card>
          <Card className="min-w-0 p-4">
            <div className="flex items-center gap-2 text-brand">
              <UserRound size={20} />
              <h2 className="font-bold">Driver</h2>
            </div>
            <p className="mt-2 break-words text-lg font-semibold">{assignment.driver.name || "Driver pending"}</p>
            <p className="mt-1 flex items-center gap-2 break-all text-sm text-gray-600">
              <Phone size={15} className="shrink-0" aria-hidden="true" />
              {assignment.driver.phone || "-"}
            </p>
          </Card>
        </div>
      ) : null}

      {assignment.notes && (
        <Card className="mt-4 bg-amber-50 p-4">
          <h2 className="font-bold text-amber-900">Assignment notes</h2>
          <p className="mt-2 whitespace-pre-wrap break-words text-sm text-amber-950">
            {assignment.notes}
          </p>
        </Card>
      )}

      <Card className="mt-4 p-4">
        <div className="grid gap-4 sm:grid-cols-2">
          {assignment.requester.name && <Info label="Requester" value={assignment.requester.name} />}
          {assignment.requester.department && <Info label="Department" value={assignment.requester.department} />}
          <Info label="Passengers" value={String(assignment.numPassengers)} />
          {assignment.purpose && <Info label="Purpose" value={assignment.purpose} />}
        </div>
      </Card>
        </div>
        <div className="order-first min-w-0 lg:order-last">
          {assignment.pickupLocation || assignment.destination ? <EmployeeTripOverview
            service={assignment.requestType === "overtime" ? "Overtime transport" : "Off-site booking"}
            pickup={assignment.pickupLocation}
            destination={assignment.destination}
            date={assignment.usingDate}
            startTime={assignment.startTime}
            endTime={assignment.endTime}
            title="Confirmed trip"
          /> : <Card className="p-4">
            <h2 className="font-bold">Confirmed trip</h2>
            <p className="mt-2">{assignment.usingDate} &middot; {assignment.startTime}&ndash;{assignment.endTime}</p>
          </Card>}
        <div className="mt-6 flex flex-wrap gap-3">
          {assignment.pickupLocation && assignment.destination && <a
            href={directionsUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700"
          >
            <MapPin size={17} aria-hidden="true" />
            Get directions
          </a>}
          <a
            href={pdfUrl}
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg border border-line bg-white px-4 text-sm font-semibold text-ink hover:bg-canvas"
          >
            <Download size={17} aria-hidden="true" />
            Download PDF
          </a>
        </div>
        {result.expiresAt && (
          <p className="mt-4 text-xs text-gray-500">
            This secure document link expires on{" "}
            {new Date(result.expiresAt).toLocaleString("en-GB", {
              timeZone: "Asia/Bangkok",
            })}
            .
          </p>
        )}
        </div>
      </div>
    </Page>
  );
}

function Page({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-screen flex-col bg-white text-ink">
      <PublicHeader context="Secure assignment document" employeeWorkspace currentPath="/request/track" />
      <div className="mx-auto w-full min-w-0 max-w-[1200px] flex-1 px-4 py-5 sm:px-6 sm:py-7">
        {children}
      </div>
      <PublicFooter employeeWorkspace />
    </main>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase text-gray-500">{label}</p>
      <p className="mt-1 break-words text-sm">{value || "-"}</p>
    </div>
  );
}
