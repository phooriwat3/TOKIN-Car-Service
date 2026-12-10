import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { recoverTrackingLink, loadRecoveredTracking } from "./tracking-recovery";

const auth = vi.hoisted(() => ({ getUser: vi.fn(), rpc: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: auth.getUser }, rpc: auth.rpc }),
}));

const owner = { id: "owner-id", email: "owner@yageo.com", email_confirmed_at: "2026-12-01" };
const trip = { requestNo: "CSR-2026-000101", status: "approved", requestType: "outside_company",
  usingDate: "2026-12-15", pickupLocation: "TOKIN", destination: "UAT supplier" };

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "local-public-key");
  vi.stubEnv("TRACKING_RECOVERY_SECRET", "disposable-test-secret-with-at-least-32-characters");
  vi.stubEnv("CAR_SERVICE_BACKEND", "supabase");
  auth.getUser.mockResolvedValue({ data: { user: owner }, error: null });
  auth.rpc.mockResolvedValue({ data: trip, error: null });
});
afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); vi.useRealTimers(); });

describe("authenticated Supabase tracking recovery", () => {
  it("issues a scoped link only after a verified session and owner lookup", async () => {
    const result = await recoverTrackingLink(trip.requestNo);
    expect(result.status).toBe(200);
    expect(auth.rpc).toHaveBeenCalledWith("recover_own_tracking_summary",
      { p_booking_no: trip.requestNo, p_view: false });
    if (typeof result.href !== "string") throw new Error("No recovered link");
    const token = new URL(result.href, "http://localhost").searchParams.get("recovered")!;
    expect(await loadRecoveredTracking(token)).toEqual(trip);
    expect(auth.rpc).toHaveBeenLastCalledWith("recover_own_tracking_summary",
      { p_booking_no: trip.requestNo, p_view: true });
    auth.getUser.mockResolvedValue({ data: { user: { ...owner, id: "another-id" } }, error: null });
    expect(await loadRecoveredTracking(token)).toBeNull();
    auth.getUser.mockResolvedValue({ data: { user: null }, error: null });
    expect(await loadRecoveredTracking(token)).toBeNull();
  });

  it("rejects unverified sessions, unknown requests, rate limits and expired grants", async () => {
    auth.getUser.mockResolvedValueOnce({ data: { user: { ...owner, email_confirmed_at: null } }, error: null });
    expect((await recoverTrackingLink(trip.requestNo)).status).toBe(401);
    auth.rpc.mockResolvedValueOnce({ data: null, error: null });
    expect((await recoverTrackingLink("CSR-2026-999999")).status).toBe(404);
    auth.rpc.mockResolvedValueOnce({ data: { limited: true }, error: null });
    expect((await recoverTrackingLink(trip.requestNo)).status).toBe(429);
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T04:00:00Z"));
    const result = await recoverTrackingLink(trip.requestNo);
    if (typeof result.href !== "string") throw new Error("No recovered link");
    const token = new URL(result.href, "http://localhost").searchParams.get("recovered")!;
    vi.setSystemTime(new Date("2026-12-10T04:15:00Z"));
    expect(await loadRecoveredTracking(token)).toBeNull();
  });
});
