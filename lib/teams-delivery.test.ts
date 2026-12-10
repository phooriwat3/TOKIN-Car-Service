import { describe, expect, it, vi } from "vitest";
import { getTeamsDestination, postTeamsNotification } from "../supabase/functions/_shared/teams-delivery";

const recipient = { email: "employee@example.invalid" };
const adaptiveCard = { type: "AdaptiveCard", body: [] };
const secret = "a".repeat(32);
const destination = { url: new URL("https://teams.example.invalid/flow"), secret };

describe("Teams workflow delivery", () => {
  it("requires dedicated Teams configuration", () => {
    const legacy: Record<string, string> = {
      POWER_AUTOMATE_REQUESTER_MANAGE_FLOW_URL: destination.url.href,
      POWER_AUTOMATE_APPROVAL_FLOW_URL: destination.url.href,
      POWER_AUTOMATE_TEAMS_SHARED_SECRET: secret,
    };
    const legacyEnvironment = { get: (name: string) => legacy[name] };
    expect(getTeamsDestination(legacyEnvironment)).toBeNull();
    expect(getTeamsDestination(legacyEnvironment, "approval")).toBeNull();
    const configured: Record<string, string> = {
      ...legacy,
      POWER_AUTOMATE_TEAMS_FLOW_URL: destination.url.href,
    };
    expect(getTeamsDestination({ get: (name) => configured[name] })).toEqual(destination);
  });

  it("posts a Teams card without the legacy email fallback content", async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 200 }));
    const response = await postTeamsNotification(destination, {
      event: "request.confirmed",
      recipient,
      adaptiveCard,
      emailSubject: "Email fallback",
      emailBodyHtml: "<p>Email fallback</p>",
    }, { "X-Idempotency-Key": "delivery-1" }, send);

    expect(response.ok).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
    const [url, init] = send.mock.calls[0];
    expect(url).toEqual(destination.url);
    expect(init?.redirect).toBe("error");
    expect(new Headers(init?.headers).get("x-workflow-secret")).toBe(secret);
    expect(new Headers(init?.headers).get("x-idempotency-key")).toBe("delivery-1");
    expect(JSON.parse(String(init?.body))).toEqual({
      schemaVersion: 1,
      channel: "teams",
      event: "request.confirmed",
      recipient,
      adaptiveCard,
    });
  });

  it("does not send to another endpoint after a Teams error", async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 503 }));
    const response = await postTeamsNotification(destination, {
      event: "request.confirmed", recipient, adaptiveCard,
    }, {}, send);
    expect(response.status).toBe(503);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
