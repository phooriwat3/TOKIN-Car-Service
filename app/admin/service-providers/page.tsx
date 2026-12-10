import { FleetDirectory } from "@/components/fleet-directory";
import { sqlServerBackendEnabled } from "@/lib/sqlserver-backend";

export const dynamic = "force-dynamic";

export default function Page() {
  return <FleetDirectory mode="providers" sqlServer={sqlServerBackendEnabled()} />;
}
