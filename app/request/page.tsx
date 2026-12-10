import PublicRequestForm from "@/components/public-request-form";
import { sqlServerBackendEnabled } from "@/lib/sqlserver-backend";
import { getBangkokDateString } from "@/lib/date-format";

export const dynamic = "force-dynamic";

export default function RequestPage() {
  return <PublicRequestForm initialDate={getBangkokDateString()} sqlServerMode={sqlServerBackendEnabled()} />;
}
