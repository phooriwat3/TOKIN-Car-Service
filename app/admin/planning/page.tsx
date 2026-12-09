import { TransportPlanning } from "@/components/transport-planning";
import { sqlServerBackendEnabled } from "@/lib/sqlserver-backend";

export const dynamic = "force-dynamic";

export default function Page() {
  return <TransportPlanning sqlServer={sqlServerBackendEnabled()} />;
}
