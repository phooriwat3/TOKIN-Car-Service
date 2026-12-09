import { adminNotification, type AdminNotificationInput } from "./admin-notification.ts";
import { approvalAdaptiveCard, type ApprovalCardInput } from "./approval-adaptive-card.ts";
import { assistedReviewToken } from "./assisted-review-token.ts";
import { sha256Hex } from "./request-access.ts";

export async function prepareAssistedDelivery(
  event: string, payload: Record<string, unknown>, environment: { get(name: string): string | undefined },
  supabaseUrl: string, secret: string, issueLink: (action: string, hash: string) => Promise<void>,
): Promise<Record<string, unknown>> {
  const publicBase = environment.get("APP_BASE_URL")?.trim() || "https://carservice.tokin.co.th";
  if (event === "request.approval_requested") {
    const { cardInput, ...envelope } = payload;
    if (typeof envelope.actionId !== "string") throw new Error("Missing approval action.");
    const token = await assistedReviewToken(envelope.actionId, secret);
    const review = new URL("/request/approve", publicBase);
    review.searchParams.set("token", token);
    const adaptiveCard = approvalAdaptiveCard({ ...(cardInput as Omit<ApprovalCardInput, "reviewUrl">), reviewUrl: review.href });
    await issueLink(envelope.actionId, await sha256Hex(token));
    return { ...envelope, adaptiveCard, callbackUrl: supabaseUrl + "/functions/v1/approval-callback" };
  }
  if (event === "admin.request_ready" && payload.assistedOt === true) {
    const recipientEmail = environment.get("POWER_AUTOMATE_ADMIN_RECIPIENT_EMAIL")?.trim();
    if (!recipientEmail) throw new Error("GA notification recipient is unavailable.");
    const review = new URL("/admin/bookings/" + encodeURIComponent(String(payload.requestId)), publicBase);
    return adminNotification({ ...(payload as Omit<AdminNotificationInput, "recipientEmail" | "recipientName" | "reviewUrl">),
      recipientEmail, recipientName: environment.get("POWER_AUTOMATE_ADMIN_RECIPIENT_NAME")?.trim() || "GA Administrator",
      reviewUrl: review.href });
  }
  return payload;
}
