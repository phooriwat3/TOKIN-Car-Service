import { CalendarDays, Circle, Clock3, MapPin } from "lucide-react";
import { formatUsDate } from "@/lib/date-format";
import { destinationStops } from "@/lib/route-stops";

export function EmployeeTripOverview({
  service,
  pickup,
  destination,
  date,
  startTime,
  endTime,
  title = "Trip summary",
}: {
  service: string;
  pickup?: string;
  destination?: string;
  date?: string;
  startTime?: string;
  endTime?: string;
  title?: string;
}) {
  const stops = destinationStops(destination ?? "");
  const time = [startTime, endTime].filter(Boolean).join(" – ");

  return (
    <section aria-label={title} className="min-w-0 rounded-2xl overflow-hidden border border-line bg-white text-ink shadow-xs">
      <header className="border-b border-line bg-canvas px-5 py-4">
        <h2 className="text-xl font-bold tracking-tight">{title}</h2>
        <p className="mt-1 text-sm text-gray-600">{service}</p>
      </header>
      <ol className="relative mx-5 my-5 space-y-4 before:absolute before:bottom-4 before:left-[15px] before:top-4 before:border-l before:border-line-2" aria-label="Trip route">
        <li className="relative flex min-w-0 items-start gap-3">
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700"><Circle size={13} aria-hidden="true" /></span>
          <div className="min-w-0">
            <p className="text-xs text-gray-600">Pickup</p>
            <p className="break-words text-sm font-semibold">{pickup?.trim() || "Enter a pickup location"}</p>
          </div>
        </li>
        {(stops.length ? stops : [""]).map((stop, index) => (
          <li key={index} className="relative flex min-w-0 items-start gap-3">
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700"><MapPin size={16} aria-hidden="true" /></span>
            <div className="min-w-0">
              <p className="text-xs text-gray-600">{index === stops.length - 1 || stops.length < 2 ? "Destination" : `Stop ${index + 1}`}</p>
              <p className="break-words text-sm font-semibold">{stop || "Enter a destination"}</p>
            </div>
          </li>
        ))}
      </ol>
      <dl className="mx-5 grid grid-cols-2 gap-3 border-t border-line py-4">
        <div className="min-w-0">
          <dt className="flex items-center gap-1.5 text-xs text-gray-600"><CalendarDays size={14} aria-hidden="true" /> Date</dt>
          <dd className="mt-1 break-words text-sm font-semibold">{date ? formatUsDate(date) : "Select a date"}</dd>
        </div>
        <div className="min-w-0">
          <dt className="flex items-center gap-1.5 text-xs text-gray-600"><Clock3 size={14} aria-hidden="true" /> Time</dt>
          <dd className="mt-1 break-words text-sm font-semibold">{time || "Select a time"}</dd>
        </div>
      </dl>
    </section>
  );
}
