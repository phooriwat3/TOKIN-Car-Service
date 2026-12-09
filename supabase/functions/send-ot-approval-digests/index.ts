import { createClient } from "npm:@supabase/supabase-js@2";
import { json } from "../_shared/http.ts";
import { getTeamsDestination, postTeamsNotification, teamsLinkCard } from "../_shared/teams-delivery.ts";
import { randomToken, sha256Hex } from "../_shared/request-access.ts";

type Booking = {
  id: string;
  booking_no: string;
  revision_no: number;
  department_id: string;
  requester_name: string;
  requester_department: string;
  using_date: string;
  start_time: string;
  end_time: string;
  num_passengers: number;
  purpose: string;
};

type Approver = {
  id: string;
  full_name: string;
  email: string;
};

const appBaseUrl = () => Deno.env.get("APP_BASE_URL")?.trim().replace(/\/+$/, "") ||
  "https://carservice.tokin.co.th";

const bangkokDate = () => new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit",
}).format(new Date());
const approvalTokenExpiry = () =>
  new Date(Date.now() + 48 * 60 * 60_000).toISOString();


Deno.serve(async (request: Request) => {
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const expectedSecret = Deno.env.get("OT_DIGEST_CRON_SECRET");
  if (!expectedSecret || request.headers.get("x-cron-secret") !== expectedSecret) {
    return json({ error: "Unauthorized." }, 401);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const teams = getTeamsDestination(Deno.env);
    if (!supabaseUrl || !serviceRoleKey || !teams) {
      return json({ error: "Digest configuration is incomplete." }, 500);
    }
    const db = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
    const today = bangkokDate();
    const { data, error } = await db.from("bookings")
      .select("id,booking_no,revision_no,department_id,requester_name,requester_department,using_date,start_time,end_time,num_passengers,purpose")
      .eq("request_type", "overtime")
      .eq("status", "pending_approval")
      .is("approval_digest_sent_at", null)
      .gte("using_date", today)
      .order("created_at");
    if (error) throw error;

    const byDepartment = new Map<string, Booking[]>();
    for (const booking of (data ?? []) as Booking[]) {
      byDepartment.set(booking.department_id, [...(byDepartment.get(booking.department_id) ?? []), booking]);
    }

    let teamsMessagesSent = 0;
    let requestsQueued = 0;
    let departmentsSkipped = 0;
    for (const [departmentId, bookings] of byDepartment) {
      const { data: department, error: departmentError } = await db
        .from("departments")
        .select("name,code")
        .eq("id", departmentId)
        .single();
      if (departmentError) throw departmentError;

      const { data: assignments, error: assignmentError } = await db
        .from("department_approvers")
        .select("approver_id")
        .eq("department_id", departmentId)
        .eq("is_active", true);
      if (assignmentError) throw assignmentError;

      const approverIds = [...new Set(
        (assignments ?? []).map((assignment) => String(assignment.approver_id)),
      )];
      if (!approverIds.length) {
        departmentsSkipped += 1;
        continue;
      }

      const { data: approvers, error: approverError } = await db
        .from("profiles")
        .select("id,full_name,email")
        .in("id", approverIds)
        .eq("role", "approver")
        .eq("is_active", true)
        .order("full_name");
      if (approverError) throw approverError;
      if (!approvers?.length) {
        departmentsSkipped += 1;
        continue;
      }

      let departmentSucceeded = true;
      for (const approver of approvers as Approver[]) {
        const linked: Array<Booking & { approvalUrl: string }> = [];
        for (const booking of bookings) {
          const approverEmail = approver.email.trim().toLowerCase();
          const { error: revokeError } = await db
            .from("request_access_tokens")
            .update({ revoked_at: new Date().toISOString() })
            .eq("booking_id", booking.id)
            .eq("token_type", "approval")
            .ilike("subject_email", approverEmail)
            .is("used_at", null)
            .is("revoked_at", null);
          if (revokeError) throw revokeError;

          const rawToken = randomToken();
          const tokenHash = await sha256Hex(rawToken);
          const expiresAt = approvalTokenExpiry();
          const { error: tokenError } = await db
            .from("request_access_tokens")
            .insert({
              booking_id: booking.id,
              token_type: "approval",
              token_hash: tokenHash,
              revision_no: booking.revision_no,
              subject_email: approverEmail,
              expires_at: expiresAt,
            });
          if (tokenError) throw tokenError;

          linked.push({
            ...booking,
            approvalUrl:
              `${appBaseUrl()}/request/approve?token=${encodeURIComponent(rawToken)}`,
          });
        }
        const response = await postTeamsNotification(teams, {
          event: "ot.approval_digest",
          audience: "approver",
          recipient: { email: approver.email.trim().toLowerCase() },
          adaptiveCard: teamsLinkCard(
            `OT requests awaiting approval · ${department?.code ?? today}`,
            `${linked.length} requests · ${today}`,
            linked.map((item) => ({
              title: `${item.booking_no} · ${item.requester_name}`,
              url: item.approvalUrl,
            })),
          ),
        });
        if (!response.ok) departmentSucceeded = false;
        else teamsMessagesSent += 1;
      }

      if (departmentSucceeded) {
        const ids = bookings.map((booking) => booking.id);
        const { error: updateError } = await db.from("bookings").update({
          approval_digest_sent_at: new Date().toISOString(),
          approval_email_status: "sent",
        }).in("id", ids);
        if (updateError) throw updateError;
        requestsQueued += ids.length;
      }
    }

    return json({
      ok: true,
      date: today,
      departments: byDepartment.size,
      departmentsSkipped,
      teamsMessagesSent,
      requestsQueued,
    });
  } catch (cause) {
    const errorMessage = cause instanceof Error
      ? cause.message
      : cause && typeof cause === "object" && "message" in cause
      ? String((cause as { message?: unknown }).message ?? "Unknown database error.")
      : "Unable to send OT approval digests.";

    console.error("Unable to send OT approval digests", cause);
    return json({ error: errorMessage }, 500);
  }
});
