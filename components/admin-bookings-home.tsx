"use client";

import Link from "next/link";
import { Plus } from "lucide-react";
import { useApp } from "@/components/app-provider";
import { BookingTable } from "@/components/booking-table";
import { ErrorBoundary } from "@/components/error-boundary";
import { PageHeader } from "@/components/page-header";

export default function AllBookings() {
  const { data, configured } = useApp();
  return (
    <ErrorBoundary>
      <PageHeader
        title="Bookings"
        description="Review requests, verify overtime, and assign vehicles and drivers."
        action={
          <Link href="/admin/bookings/new" className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
            <Plus size={17} aria-hidden="true" /> Create booking
          </Link>
        }
      />
      <BookingTable
        basePath="/admin/bookings"
        bookings={data.bookings}
        serverMode={configured}
      />
    </ErrorBoundary>
  );
}
