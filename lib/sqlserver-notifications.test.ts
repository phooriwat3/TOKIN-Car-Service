import { createHash, createHmac } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { GET as history } from "@/app/api/transport/ga/notifications/route";
import { GET as booking } from "@/app/api/transport/ga/notifications/bookings/[id]/route";
import { POST as setRead } from "@/app/api/transport/ga/notifications/[id]/read/route";
import { GET as fleet } from "@/app/api/transport/ga/fleet/route";
import { POST as vehicle } from "@/app/api/transport/ga/fleet/vehicles/route";
import { POST as provider } from "@/app/api/transport/ga/fleet/providers/route";
import { POST as tripDriver } from "@/app/api/transport/ga/fleet/trip-driver/route";

const auth = vi.hoisted(() => ({ getUser: vi.fn(), maybeSingle: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth, from: () => ({ select: () => ({ eq: () => ({ maybeSingle: auth.maybeSingle }) }) }),
  }),
}));
const id = "019a2aa0-0000-7000-8000-000000000003";
const email = "ga@example.test";
const secret = "notification-gateway-test-secret-at-least-32";
const context = { params: Promise.resolve({ id }) };

function configure() {
  vi.stubEnv("CAR_SERVICE_BACKEND", "sqlserver");
  vi.stubEnv("CAR_SERVICE_API_URL", "https://backend.example.test");
  vi.stubEnv("GA_GATEWAY_SHARED_SECRET", secret);
  auth.getUser.mockResolvedValue({ data: { user: { id, email, email_confirmed_at: "2026-12-01" } } });
  auth.maybeSingle.mockResolvedValue({ data: { role: "admin", is_active: true } });
  const backend = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ ok: true }));
  vi.stubGlobal("fetch", backend);
  return backend;
}

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetAllMocks(); });

it("forwards fleet reads and signed, same-origin fleet commands to the private SQL API", async () => {
  const backend = configure();
  const origin = "https://portal.example.test";
  expect((await fleet(new Request(origin + "/api/transport/ga/fleet"))).ok).toBe(true);
  for (const [path, handler, input] of [
    ["vehicles", vehicle, { licensePlate: "GA-123", capacity: 4 }],
    ["providers", provider, { companyName: "Test transport" }],
    ["trip-driver", tripDriver, { bookingId: id, driverName: "Test Driver" }],
  ] as const) {
    const url = origin + "/api/transport/ga/fleet/" + path;
    const body = JSON.stringify(input);
    expect((await handler(new Request(url, { method: "POST", body }))).status).toBe(403);
    expect((await handler(new Request(url, { method: "POST", headers: { origin }, body }))).ok).toBe(true);
    const [signedUrl, options] = backend.mock.calls.at(-1)!;
    expect(new URL(String(signedUrl)).pathname).toBe("/api/v1/ga/fleet/" + path);
    expect(options?.body).toBe(body);
    expect(new Headers(options?.headers).get("x-ga-signature")).toMatch(/^[\da-f]{64}$/);
  }
  expect(backend).toHaveBeenCalledTimes(4);
});

it("signs the exact SQL history, linked booking and receipt paths with the verified administrator", async () => {
  const backend = configure();
  const origin = "https://portal.example.test";
  const body = JSON.stringify({ read: true });
  expect((await history(new Request(origin + "/api/transport/ga/notifications?page=1"))).status).toBe(200);
  expect((await booking(new Request(origin + "/api/transport/ga/notifications/bookings/" + id), context)).status).toBe(200);
  expect((await setRead(new Request(origin + "/api/transport/ga/notifications/" + id + "/read", {
    method: "POST", headers: { origin }, body,
  }), context)).status).toBe(200);
  const paths = ["/api/v1/ga/notifications?page=1", `/api/v1/ga/notifications/bookings/${id}`, `/api/v1/ga/notifications/${id}/read`];
  expect(backend).toHaveBeenCalledTimes(paths.length);
  backend.mock.calls.forEach(([url, init], index) => {
    expect(String(url)).toBe("https://backend.example.test" + paths[index]);
    const headers = new Headers(init?.headers);
    const hash = createHash("sha256").update(index === 2 ? body : "").digest("hex");
    const canonical = [index === 2 ? "POST" : "GET", paths[index], hash, headers.get("x-ga-timestamp"), email].join("\n");
    expect(headers.get("x-ga-email")).toBe(email);
    expect(headers.get("x-ga-signature")).toBe(createHmac("sha256", secret).update(canonical).digest("hex"));
  });
});

it("rejects expired sessions, inactive admins, other roles and cross-origin read changes before forwarding", async () => {
  const backend = configure();
  const req = new Request("https://portal.example.test/api/transport/ga/notifications");
  auth.getUser.mockResolvedValueOnce({ data: { user: null }, error: "expired" });
  expect((await history(req)).status).toBe(401);
  for (const profile of [{ role: "admin", is_active: false }, { role: "auditor", is_active: true }]) {
    auth.maybeSingle.mockResolvedValueOnce({ data: profile });
    expect((await booking(req, context)).status).toBe(403);
  }
  expect((await setRead(new Request(req.url, { method: "POST", headers: { origin: "https://elsewhere.example.test" } }), context)).status).toBe(403);
  expect(backend).not.toHaveBeenCalled();
});
