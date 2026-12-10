import type { Booking } from "./types";

export type OperationalStage =
  | "all"
  | "needs_review"
  | "ready_to_plan"
  | "assigned"
  | "in_progress"
  | "completed";

export const operationalStageOrder: OperationalStage[] = [
  "all",
  "needs_review",
  "ready_to_plan",
  "assigned",
  "in_progress",
  "completed",
];

export const operationalStageLabels: Record<OperationalStage, string> = {
  all: "All requests",
  needs_review: "Needs review",
  ready_to_plan: "Awaiting assignment",
  assigned: "Assigned",
  in_progress: "In progress",
  completed: "Closed",
};

export const operationalStageDescriptions: Record<OperationalStage, string> = {
  all: "Every transport request available to this workspace.",
  needs_review: "Waiting for confirmation, approval, correction, or OT verification.",
  ready_to_plan: "Approved requests that still need a vehicle.",
  assigned: "A vehicle has been assigned.",
  in_progress: "Trips currently being carried out.",
  completed: "Completed, rejected, or cancelled requests kept for reference.",
};

export function isOperationalStage(value: string | null): value is OperationalStage {
  return Boolean(value && operationalStageOrder.includes(value as OperationalStage));
}
type QueueBooking = Pick<Booking, "status"> & Partial<Pick<Booking,
  "requestType" | "requestOrigin" | "otVerificationStatus" | "otVerificationMode">> & {
  assignment?: { vehicleId?: string; driverId?: string; manualTransportUnits?: readonly unknown[] };
};

export function canConfirmTransport(booking: QueueBooking): boolean {
  if (booking.status !== "approved" && booking.status !== "assigned") return false;
  return booking.requestType !== "overtime" || booking.otVerificationStatus === "verified" ||
    (booking.requestOrigin === "hr_direct" && booking.otVerificationMode === "manager_exception" &&
      booking.otVerificationStatus === "not_required");
}

export function hasTransportAssignment(booking: QueueBooking): boolean {
  return Boolean(
    booking.assignment?.vehicleId ||
      booking.assignment?.driverId ||
      booking.assignment?.manualTransportUnits?.length,
  );
}

export function getOperationalStage(
  booking: QueueBooking,
): Exclude<OperationalStage, "all"> | null {
  if (
    [
      "pending_requester_confirmation",
      "pending_approval",
      "pending_ot_verification",
      "changes_requested",
    ].includes(booking.status)
  ) {
    return "needs_review";
  }

  if (["approved", "assigned", "scheduled"].includes(booking.status)) {
    return hasTransportAssignment(booking) ? "assigned" : "ready_to_plan";
  }

  if (booking.status === "in_progress") return "in_progress";

  if (["completed", "rejected", "cancelled"].includes(booking.status)) {
    return "completed";
  }

  return null;
}

export function bookingMatchesOperationalStage(
  booking: QueueBooking,
  stage: OperationalStage,
): boolean {
  return stage === "all" || getOperationalStage(booking) === stage;
}

export function countBookingsByOperationalStage(bookings: Booking[]) {
  const counts: Record<OperationalStage, number> = {
    all: bookings.length,
    needs_review: 0,
    ready_to_plan: 0,
    assigned: 0,
    in_progress: 0,
    completed: 0,
  };

  for (const booking of bookings) {
    const stage = getOperationalStage(booking);
    if (stage) counts[stage] += 1;
  }

  return counts;
}

export function isBookingReadyForAssignment(booking: QueueBooking): boolean {
  return getOperationalStage(booking) === "ready_to_plan";
}
