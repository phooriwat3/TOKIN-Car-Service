import { GaNotifications } from "@/components/ga-notifications";
import { sqlServerBackendEnabled } from "@/lib/sqlserver-backend";

export const dynamic = "force-dynamic";
export default function NotificationsPage() {
  return <GaNotifications sqlServer={sqlServerBackendEnabled()} />;
}
