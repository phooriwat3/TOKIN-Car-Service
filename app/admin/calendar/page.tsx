import FleetCalendar from "@/components/fleet-calendar";
import { isValid, parseISO } from "date-fns";
import { sqlServerBackendEnabled } from "@/lib/sqlserver-backend";

export const dynamic = "force-dynamic";

export default async function CalendarPage({ searchParams }: PageProps<"/admin/calendar">) {
  const { date, request } = await searchParams;
  const initialDate = typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) && isValid(parseISO(date))
    ? date : undefined;
  const initialRequest = typeof request === "string" && /^[\w-]{1,64}$/.test(request) ? request : undefined;
  return <FleetCalendar key={`${initialDate}:${initialRequest}`} initialDate={initialDate}
    initialRequest={initialRequest} sqlServer={sqlServerBackendEnabled()} />;
}
