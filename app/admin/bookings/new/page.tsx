import { AdminDirectBookingForm } from "@/components/admin-direct-booking-form";
import { sqlServerBackendEnabled } from "@/lib/sqlserver-backend";

export const dynamic = "force-dynamic";

export default function NewAdminBookingPage() {
  return <AdminDirectBookingForm sqlServer={sqlServerBackendEnabled()} />;
}
