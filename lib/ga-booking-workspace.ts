import type { Booking } from "./types";
import { getOperationalStage } from "./operations-queue";

type QueueRow = Pick<Booking, "id" | "status" | "usingDate"> & Partial<Pick<Booking, "assignment" | "requestType">>;

export function bookingWorkspaceLinks(booking: QueueRow, sqlServer = false) {
  const id = encodeURIComponent(booking.id);
  const date = encodeURIComponent(booking.usingDate);
  const detail = sqlServer ? `/admin/bookings?request=${id}` : `/admin/bookings/${id}`;
  const schedule = `/admin/calendar?date=${date}&request=${id}`;
  const planning = `/admin/planning?date=${date}&request=${id}`;
  const fallback = { label: "View request", href: detail };

  switch (booking.status) {
    case "pending_requester_confirmation":
      return { ...fallback, label: "Check requester confirmation", detail, schedule, planning };
    case "pending_approval":
      return { ...fallback, label: "Check department approval", detail, schedule, planning };
    case "changes_requested":
      return { ...fallback, label: "Review requested changes", detail, schedule, planning };
    case "pending_ot_verification":
      return { label: "Verify overtime", href: sqlServer ? `/admin/ot-verification?request=${id}` : `${detail}#ot-verification`, detail, schedule, planning };
    default:
      if (getOperationalStage(booking) === "ready_to_plan" && booking.status === "approved")
        return { label: "Plan trip", href: planning, detail, schedule, planning };
      if (["assigned", "scheduled", "in_progress"].includes(booking.status))
        return { label: "Check schedule", href: schedule, detail, schedule, planning };
      return { ...fallback, detail, schedule, planning };
  }
}
