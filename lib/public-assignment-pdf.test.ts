import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "../app/api/request/assignment/pdf/route";

vi.mock("./sqlserver-backend", () => ({
  sqlServerBackendEnabled: () => true,
  sqlServerApiBaseUrl: () => new URL("http://127.0.0.1:9999"),
}));

afterEach(() => vi.unstubAllGlobals());

describe("SQL employee assignment PDF", () => {
  it("requires a token before making the assignment access request", async () => {
    const api = vi.fn();
    vi.stubGlobal("fetch", api);
    const result = await GET(new NextRequest("http://localhost/api/request/assignment/pdf"));
    expect(result.status).toBe(404);
    expect(api).not.toHaveBeenCalled();
  });

  it("honors a denied grant and never returns a document or the API response", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("private fixture details", { status: 404 })));
    const result = await GET(new NextRequest("http://localhost/api/request/assignment/pdf?token=synthetic"));
    expect(result.status).toBe(404);
    expect(result.headers.get("Cache-Control")).toContain("no-store");
    expect(await result.text()).not.toContain("private fixture details");
  });

  it("renders the booking-scoped SQL result as a private PDF", async () => {
    const assignment = {
      requestNo: "FIXTURE-1", usingDate: "2030-10-10", startTime: "08:00", endTime: "09:00",
      pickupLocation: "HQ", destination: "Factory", purpose: "", numPassengers: 1,
      requester: { name: "" }, vehicle: { licensePlate: "DEMO-1", brand: "Van", model: "", color: "" },
      driver: { name: "Demo driver", phone: "" }, passengers: [{ name: "Demo rider", seq: 1 }],
      assignedAt: "2030-10-09T08:00:00Z", notes: "",
    };
    const api = vi.fn(async () => Response.json({ assignment }));
    vi.stubGlobal("fetch", api);
    const result = await GET(new NextRequest("http://localhost/api/request/assignment/pdf?token=synthetic"));
    expect(api).toHaveBeenCalledWith(new URL("http://127.0.0.1:9999/api/v1/public/requests/assignment/access"),
      expect.objectContaining({ method: "POST", cache: "no-store", body: JSON.stringify({ token: "synthetic" }) }));
    expect(result.status).toBe(200);
    expect(result.headers.get("Content-Type")).toBe("application/pdf");
    expect(result.headers.get("Cache-Control")).toContain("no-store");
    expect((await result.text()).startsWith("%PDF-")).toBe(true);
  });
});
