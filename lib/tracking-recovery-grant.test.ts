import { describe, expect, it } from "vitest";
import { issueTrackingGrant, readTrackingGrant } from "./tracking-recovery-grant";

describe("tracking recovery grants", () => {
  const secret = "a locally generated test-only tracking secret";
  const grant = { account: "employee-1", booking: "CSR-2026-000101", source: "supabase" } as const;
  const now = Date.UTC(2026, 11, 10, 3);

  it("binds a signed grant to the account, booking, backend and fifteen-minute window", () => {
    const token = issueTrackingGrant(grant, secret, now);
    expect(readTrackingGrant(token, secret, now + 899_999)).toEqual({ ...grant, expires: now + 900_000 });
    expect(readTrackingGrant(token, secret, now + 900_000)).toBeNull();
    expect(readTrackingGrant(token, secret, now - 1)).toBeNull();
  });

  it("rejects an altered booking, another signing key and malformed input", () => {
    const token = issueTrackingGrant(grant, secret, now);
    const [payload, signature] = token.split(".");
    const changed = Buffer.from(Buffer.from(payload, "base64url").toString().replace("000101", "000102")).toString("base64url");
    expect(readTrackingGrant(`${changed}.${signature}`, secret, now)).toBeNull();
    expect(readTrackingGrant(token, "a different locally generated key 12345", now)).toBeNull();
    expect(readTrackingGrant(token + ".", secret, now)).toBeNull();
  });
});
