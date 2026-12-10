import { TransportPlanning } from "@/components/transport-planning";
import { sqlServerBackendEnabled } from "@/lib/sqlserver-backend";
import { isValid, parseISO } from "date-fns";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: PageProps<"/admin/planning">) {
  const { date, request } = await searchParams;
  const initialDate = typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) && isValid(parseISO(date)) ? date : undefined;
  const initialRequest = typeof request === "string" && /^[\w-]{1,64}$/.test(request) ? request : undefined;
  return <TransportPlanning key={`${initialDate}:${initialRequest}`} sqlServer={sqlServerBackendEnabled()}
    initialDate={initialDate} initialRequest={initialRequest} />;
}
