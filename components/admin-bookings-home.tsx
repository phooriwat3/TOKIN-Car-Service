"use client";

import Link from "next/link";
import { Plus } from "lucide-react";
import { useApp } from "@/components/app-provider";
import { BookingTable } from "@/components/booking-table";
import { ErrorBoundary } from "@/components/error-boundary";
import { PageHeader } from "@/components/page-header";
import { getBangkokDateString } from "@/lib/date-format";

export default function AllBookings() {
  const { data, configured } = useApp();
  return (
    <ErrorBoundary>
      <PageHeader
        title="Bookings"
        description="See what each request needs next and open the right tool from the queue."
        action={
          <Link href="/admin/bookings/new" className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
            <Plus size={17} aria-hidden="true" /> Create booking
          </Link>
        }
      />
      <nav aria-label="Daily booking shortcuts" className="mb-4 flex flex-wrap gap-2 border-y border-line py-2">
        <Link className="min-h-10 content-center px-3 text-sm font-semibold text-brand-700 hover:underline" href="/admin/bookings?queue=ot_verification">Review OT queue</Link>
        <Link className="min-h-10 content-center px-3 text-sm font-semibold text-brand-700 hover:underline"
          href={`/admin/calendar?date=${getBangkokDateString()}`}>Today’s schedule</Link>
        <Link className="min-h-10 content-center px-3 text-sm font-semibold text-brand-700 hover:underline"
          href={`/admin/planning?date=${getBangkokDateString()}`}>Plan today’s trips</Link>
      </nav>
      <BookingTable
        basePath="/admin/bookings"
        bookings={data.bookings}
        serverMode={configured}
      />
    </ErrorBoundary>
  );
}
