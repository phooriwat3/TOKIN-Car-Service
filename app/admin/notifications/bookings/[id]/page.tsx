import { notFound } from "next/navigation";
import { NotificationBooking } from "@/components/notification-booking";
import { sqlServerBackendEnabled } from "@/lib/sqlserver-backend";

export default async function NotificationBookingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!sqlServerBackendEnabled() || !/^[0-9a-f-]{36}$/i.test(id)) notFound();
  return <NotificationBooking id={id} />;
}
