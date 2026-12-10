import Link from "next/link";
import { loadSqlTrip, type TrackedTrip } from "@/lib/public-assignment";
import { sqlServerBackendEnabled } from "@/lib/sqlserver-backend";
import { RequestStatusTimeline } from "@/components/request-status-timeline";
import { PublicFrame } from "@/components/public-request-form";
import PublicTrackRequest from "@/components/public-track-request";
import { loadRecoveredTracking } from "@/lib/tracking-recovery";

export const metadata = {
  referrer: "no-referrer" as const, robots: { index: false, follow: false },
  title: "Track Transport Request | TOKIN Transport",
  description: "Securely open and track a TOKIN employee transport request.",
};

export default async function TrackRequestPage({ searchParams }: { searchParams: Promise<{ token?: string; recovered?: string }> }) {
  const { token, recovered } = await searchParams;
  if (typeof recovered === "string" || (typeof token === "string" && sqlServerBackendEnabled())) {
    const trip = typeof recovered === "string" ? await loadRecoveredTracking(recovered)
      : await loadSqlTrip<TrackedTrip>("tracking", token!);
    return <PublicFrame employeeWorkspace>
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-6">
        <Link href="/request/track" className="font-semibold text-brand-700">Open a different link</Link>
        {trip ? <>
          <h1 className="text-3xl font-bold">Track your booking</h1>
          <p>{trip.requestNo} &middot; {trip.usingDate}</p>
          {trip.pickupLocation && trip.destination && <p>{trip.pickupLocation} &rarr; {trip.destination}</p>}
          <RequestStatusTimeline status={trip.status} requestType={trip.requestType} />
          {"assignmentToken" in trip && typeof trip.assignmentToken === "string" && <Link href={`/request/assignment?token=${encodeURIComponent(trip.assignmentToken)}`}
            className="inline-flex min-h-11 items-center rounded-md bg-brand px-4 font-semibold text-white">View trip assignment</Link>}
        </> : <><h1 className="text-xl font-bold">Tracking link unavailable or expired</h1>
          <Link href="/request/track#recover" className="font-semibold text-brand-700 underline">Recover tracking link</Link></>}
      </div>
    </PublicFrame>;
  }
  return <PublicTrackRequest />;
}
