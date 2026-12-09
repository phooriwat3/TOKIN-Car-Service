import { createClient } from "npm:@supabase/supabase-js@2";
import { companyEmail } from "../_shared/company-email.ts";
import { corsHeaders, json } from "../_shared/http.ts";
import { getTeamsDestination, postTeamsNotification, teamsLinkCard } from "../_shared/teams-delivery.ts";

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (!["GET", "POST"].includes(request.method)) return json({ error: "Method not allowed." }, 405);
  try {
    const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();
    const url = Deno.env.get("SUPABASE_URL");
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!token || !url || !key) return json({ error: "Administrator sign-in is required." }, 401);
    const db = createClient(url, key, { auth: { persistSession: false } });
    const { data: identity } = await db.auth.getUser(token);
    const { data: admin } = await db.from("profiles").select("role,is_active,full_name")
      .eq("id", identity.user?.id ?? "").maybeSingle();
    if (!admin?.is_active || admin.role !== "admin") return json({ error: "Administrator access is required." }, 403);
    if (request.method === "GET") {
      const { data, error } = await db.from("email_delivery_logs")
        .select("id,request_no,request_type,recipient_email,event,status,created_at")
        .order("created_at", { ascending: false }).limit(100);
      if (error) throw error;
      return json({ history: data ?? [] });
    }
    const teams = getTeamsDestination(Deno.env);
    if (!teams) return json({ error: "Teams notification service is unavailable." }, 503);
    const body = await request.json();
    const recipientEmail = companyEmail(body.recipientEmail, "Teams account");
    const requestType = body.requestType === "overtime" ? "overtime" : body.requestType === "outside_company" ? "outside_company" : null;
    if (!requestType) throw new Error("Select a transport form.");
    const form = requestType === "overtime" ? "Overtime transport" : "Off-site business transport";
    const response = await postTeamsNotification(teams, {
      event: "admin.test_teams",
      audience: "admin",
      recipient: { email: recipientEmail },
      adaptiveCard: teamsLinkCard("TOKIN Transport test", `${form} notification test.`),
    });
    if (!response.ok) {
      await db.from("email_delivery_logs").insert({ recipient_email: recipientEmail, request_type: requestType, event: "admin.test_teams", status: "failed" });
      return json({ error: "Teams automation rejected the test message." }, 502);
    }
    await db.from("email_delivery_logs").insert({ recipient_email: recipientEmail, request_type: requestType, event: "admin.test_teams", status: "sent" });
    return json({ ok: true });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Unable to send Teams test message." }, 400);
  }
});
