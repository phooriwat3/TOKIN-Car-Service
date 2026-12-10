import { createHmac, timingSafeEqual } from "node:crypto";

const lifetimeMs = 15 * 60_000;
export const trackingBookingNumber = /^[A-Z0-9][A-Z0-9-]{2,63}$/;

type RecoveryGrant = { account: string; booking: string; source: "supabase" | "sqlserver"; expires: number };

function sign(payload: string, secret: string) {
  return createHmac("sha256", secret).update(`tokin:track:v1:${payload}`).digest();
}

export function issueTrackingGrant(grant: Omit<RecoveryGrant, "expires">, secret: string, now = Date.now()) {
  const payload = Buffer.from(JSON.stringify({ ...grant, expires: now + lifetimeMs })).toString("base64url");
  return `${payload}.${sign(payload, secret).toString("base64url")}`;
}

export function readTrackingGrant(token: string, secret: string, now = Date.now()): RecoveryGrant | null {
  if (!/^[\w-]{1,512}\.[\w-]{43}$/.test(token)) return null;
  const [payload, signature] = token.split(".");
  const supplied = Buffer.from(signature, "base64url");
  const expected = sign(payload, secret);
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return null;
  try {
    const grant = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Partial<RecoveryGrant>;
    if (typeof grant.account !== "string" || typeof grant.booking !== "string" || !trackingBookingNumber.test(grant.booking)
      || (grant.source !== "sqlserver" && grant.source !== "supabase")
      || !Number.isSafeInteger(grant.expires) || grant.expires! <= now || grant.expires! > now + lifetimeMs) return null;
    return grant as RecoveryGrant;
  } catch {
    return null;
  }
}
