import Link from "next/link";
import { ExternalLink } from "lucide-react";

export function BookingScheduleLink({ date, request }: { date: string; request?: string }) {
  return (
    <Link href={{ pathname: "/admin/calendar", query: request ? { date, request } : { date } }} target="_blank" rel="noopener noreferrer"
      className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-brand-700 hover:underline focus-visible:outline-2 focus-visible:outline-brand">
      Check day schedule <ExternalLink size={14} aria-hidden="true" />
      <span className="sr-only">for {date} (opens in a new tab)</span>
    </Link>
  );
}
