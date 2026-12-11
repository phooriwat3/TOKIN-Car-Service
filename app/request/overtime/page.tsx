import PublicRequestForm from "@/components/public-request-form";
import { getBangkokDateString } from "@/lib/date-format";
import { sqlServerBackendEnabled } from "@/lib/sqlserver-backend";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Overtime Transport Request | TOKIN Transport",
  description: "Submit an individual transportation request for overtime or holiday work.",
};

export default function OvertimeRequestPage() {
  return <PublicRequestForm initialType="overtime" initialDate={getBangkokDateString()} directorySqlServerMode={sqlServerBackendEnabled()} />;
}
