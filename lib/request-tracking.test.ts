import { describe, expect, it } from "vitest";
import { extractManageToken, resolveRequestTrackingLink } from "./request-tracking";

describe("extractManageToken", () => {
  const token = "secure-token-value-with-more-than-twenty-characters";

  it("extracts the token from a complete management link", () => {
    expect(
      extractManageToken(`https://transport.example/request/manage?token=${token}`),
    ).toBe(token);
  });

  it("accepts a direct secure token", () => {
    expect(extractManageToken(token)).toBe(token);
  });

  it("does not treat a request number as authorization", () => {
    expect(extractManageToken("CSR-2026-000017")).toBeNull();
  });

  it("rejects empty and malformed values", () => {
    expect(extractManageToken(" ")).toBeNull();
    expect(extractManageToken("not a secure link")).toBeNull();
  });
});

describe("resolveRequestTrackingLink", () => {
  it("opens a signed assignment link within this application", () => {
    expect(resolveRequestTrackingLink("https://transport.example/request/assignment?token=secure%2Btoken"))
      .toBe("/request/assignment?token=secure%2Btoken");
  });

  it("preserves the read-only tracking route when a notification link is pasted", () => {
    expect(resolveRequestTrackingLink("https://transport.example/request/track?token=fixture"))
      .toBe("/request/track?token=fixture");
  });

  it("uses the management route for existing tracking links and direct tokens", () => {
    const token = "secure-token-value-with-more-than-twenty-characters";
    expect(resolveRequestTrackingLink(token)).toBe(`/request/manage?token=${token}`);
    expect(resolveRequestTrackingLink(`/request/manage?token=${token}`)).toBe(`/request/manage?token=${token}`);
    expect(resolveRequestTrackingLink("CSR-2026-000017")).toBeNull();
  });
});
