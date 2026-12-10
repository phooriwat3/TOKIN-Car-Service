import { expect, it, vi } from "vitest";
import { assistedReviewToken } from "../supabase/functions/_shared/assisted-review-token";
import { prepareAssistedDelivery } from "../supabase/functions/_shared/assisted-delivery";

it("reuses an approval link on delivery retry and separates different actions and secrets", async () => {
  const token = await assistedReviewToken("action-a", "fixture-secret");
  expect(token).toMatch(/^[a-f0-9]{64}$/);
  expect(await assistedReviewToken("action-a", "fixture-secret")).toBe(token);
  expect(await assistedReviewToken("action-b", "fixture-secret")).not.toBe(token);
  expect(await assistedReviewToken("action-a", "another-secret")).not.toBe(token);
});

const environment = { get: (name: string) => ({
  APP_BASE_URL: "https://portal.example", POWER_AUTOMATE_ADMIN_RECIPIENT_EMAIL: "ga@example.org",
} as Record<string, string>)[name] };
const summary = { actionId: "action", requestId: "request", expectedVersion: 1, expiresAt: "2030-01-01T00:00:00Z",
  requestNo: "CSR-1", requestType: "outside_company", requesterName: "Employee", requesterDepartment: "Engineering",
  usingDate: "2029-01-01", startTime: "09:00", endTime: "10:00", pickupLocation: "Office",
  destination: "Bang Na", purpose: "Visit", numPassengers: 2 };

it("binds the approval card to its registered action and registers only a token hash", async () => {
  const issue = vi.fn(async () => {});
  const card = await prepareAssistedDelivery("request.approval_requested", { actionId: "action", cardInput: summary },
    environment, "https://db.example", "test-secret", issue);
  const token = await assistedReviewToken("action", "test-secret");
  expect(issue).toHaveBeenCalledWith("action", expect.stringMatching(/^[a-f0-9]{64}$/));
  expect(issue).not.toHaveBeenCalledWith("action", token);
  expect(card.callbackUrl).toBe("https://db.example/functions/v1/approval-callback");
  expect(JSON.stringify(card.adaptiveCard)).toContain("https://portal.example/request/approve?token=" + token);
  expect(card).not.toHaveProperty("cardInput");
});

it("creates the OT card for the configured GA recipient and preserves existing cards", async () => {
  const issue = vi.fn(async () => {});
  const payload = { ...summary, requestType: "overtime", assistedOt: true };
  const card = await prepareAssistedDelivery("admin.request_ready", payload, environment, "", "", issue);
  expect(card.recipient).toMatchObject({ email: "ga@example.org" });
  expect(JSON.stringify(card.adaptiveCard)).toContain("https://portal.example/admin/bookings/request");
  expect(await prepareAssistedDelivery("existing.event", summary, environment, "", "", issue)).toBe(summary);
  expect(issue).not.toHaveBeenCalled();
});
