import "server-only";
import { createHash, createHmac } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { sqlServerApiBaseUrl, sqlServerBackendEnabled } from "@/lib/sqlserver-backend";
import type { TrackedTrip } from "@/lib/public-assignment";
import { issueTrackingGrant, readTrackingGrant, trackingBookingNumber } from "./tracking-recovery-grant";

type Summary = Omit<TrackedTrip, "assignmentToken">;
type Backend = "sqlserver" | "supabase";
type Result = { status: 200; trip: Summary } | { status: 401 | 404 | 429 | 503 };

async function identity() {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) return null;
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user?.email || !user.email_confirmed_at) return null;
  return { supabase, account: user.id, email: user.email.trim().toLowerCase() };
}

async function lookup(user: NonNullable<Awaited<ReturnType<typeof identity>>>, backend: Backend,
  booking: string, view: boolean): Promise<Result> {
  if (backend === "supabase") {
    const { data, error } = await user.supabase.rpc("recover_own_tracking_summary", { p_booking_no: booking, p_view: view });
    if (error) return { status: 503 };
    if (data?.limited) return { status: 429 };
    return data ? { status: 200, trip: data } : { status: 404 };
  }

  const base = sqlServerApiBaseUrl();
  const gatewaySecret = process.env.GA_GATEWAY_SHARED_SECRET;
  if (!base || !gatewaySecret || gatewaySecret.length < 32) return { status: 503 };
  const { data: allowed, error } = await user.supabase.rpc("tracking_recovery_permit", { p_view: view });
  if (error) return { status: 503 };
  if (!allowed) return { status: 429 };
  const path = `/api/v1/employee/tracking-recovery?bookingNo=${encodeURIComponent(booking)}`;
  const now = Math.floor(Date.now() / 1000).toString();
  const bodyHash = createHash("sha256").update("").digest("hex");
  const canonical = `GET\n${path}\n${bodyHash}\n${now}\n${user.email}`;
  const signature = createHmac("sha256", gatewaySecret).update(canonical).digest("hex");
  try {
    const response = await fetch(new URL(path, base), {
      cache: "no-store", signal: AbortSignal.timeout(5000),
      headers: { "x-ga-email": user.email, "x-ga-timestamp": now, "x-ga-signature": signature },
    });
    if (response.status === 404 || response.status === 403) return { status: 404 };
    if (response.status === 429) return { status: 429 };
    return response.ok ? { status: 200, trip: await response.json() as Summary } : { status: 503 };
  } catch {
    return { status: 503 };
  }
}

export async function recoverTrackingLink(booking: string) {
  const secret = process.env.TRACKING_RECOVERY_SECRET;
  if (!secret || secret.length < 32) return { status: 503 } as const;
  const user = await identity();
  if (!user) return { status: 401 } as const;
  if (!trackingBookingNumber.test(booking)) return { status: 404 } as const;
  const source = sqlServerBackendEnabled() ? "sqlserver" : "supabase";
  const result = await lookup(user, source, booking, false);
  if (result.status !== 200) return { status: result.status };
  const grant = issueTrackingGrant({ account: user.account, booking, source }, secret);
  return { status: 200, href: `/request/track?recovered=${grant}` } as const;
}

export async function loadRecoveredTracking(token: string) {
  const secret = process.env.TRACKING_RECOVERY_SECRET;
  if (!secret || secret.length < 32) return null;
  const grant = readTrackingGrant(token, secret);
  if (!grant || (grant.source === "sqlserver") !== sqlServerBackendEnabled()) return null;
  const user = await identity();
  if (!user || grant.account !== user.account) return null;
  const result = await lookup(user, grant.source, grant.booking, true);
  return result.status === 200 ? result.trip : null;
}
