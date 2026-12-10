import { createHash, createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forwardGaRequest } from "./sqlserver-ga-gateway";

const profile = vi.hoisted(() => ({ role: "admin", is_active: true }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/sqlserver-backend", () => ({ sqlServerApiBaseUrl: () => "http://127.0.0.1:5211" }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "qa", email: "ga@example.test", email_confirmed_at: "today" } } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: profile }) }) }) }),
  }),
}));

const origin = "http://127.0.0.1:3211";
const path = "/api/v1/ga/planning";
const secret = "test-only-signing-key-0000000000000";
const large = JSON.stringify({ runs: Array.from({ length: 85 }, (_, i) => ({
  id: i, pickup: String.fromCodePoint(0x0e08).repeat(180), passengerKeys: Array.from({ length: 10 }, () => crypto.randomUUID()),
})) });
const request = (body: BodyInit) => new Request(origin + "/api/transport/ga/planning", { method: "POST", headers: { origin }, body });

describe("signed planning gateway", () => {
  const send = vi.fn<typeof fetch>();
  beforeEach(() => {
    profile.is_active = true;
    send.mockReset().mockImplementation(async () => Response.json({ version: 1 }));
    vi.stubGlobal("fetch", send);
    vi.stubEnv("GA_GATEWAY_SHARED_SECRET", secret);
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it("signs and forwards a large 850-passenger plan unchanged", async () => {
    expect(Buffer.byteLength(large)).toBeGreaterThan(65_536);
    expect((await forwardGaRequest(request(large), path, "POST")).status).toBe(200);
    const init = send.mock.calls[0][1]!;
    expect(init.body).toBe(large);
    const headers = new Headers(init.headers);
    const canonical = ["POST", path, createHash("sha256").update(large).digest("hex"), headers.get("x-ga-timestamp"), "ga@example.test"].join("\n");
    expect(headers.get("x-ga-signature")).toBe(createHmac("sha256", secret).update(canonical).digest("hex"));
  });

  it("enforces both bounded bodies without forwarding or privileged calls for a disabled GA", async () => {
    expect((await forwardGaRequest(request(large), path + "/orders", "POST")).status).toBe(413);
    expect((await forwardGaRequest(request("x".repeat(262145)), path, "POST")).status).toBe(413);
    profile.is_active = false;
    expect((await forwardGaRequest(request(large), path, "POST")).status).toBe(403);
    expect(send).not.toHaveBeenCalled();
  });
});
