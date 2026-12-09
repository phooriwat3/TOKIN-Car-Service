import { createClient } from "npm:@supabase/supabase-js@2";
import { json } from "../_shared/http.ts";
import { getTeamsDestination, postTeamsNotification } from "../_shared/teams-delivery.ts";
import { prepareAssistedDelivery } from "../_shared/assisted-delivery.ts";

type ClaimedMessage = {
  id: string;
  booking_id: string | null;
  event_type: string;
  schema_version: number;
  payload: Record<string, unknown>;
  attempt_no: number;
  correlation_id: string;
  started_at: string;
};

const safeError = (cause: unknown) => {
  const message = cause instanceof Error ? cause.message : "Delivery failed.";
  return message.replace(/https?:\/\/\S+/gi, "[redacted-url]").slice(0, 500);
};

Deno.serve(async (request: Request) => {
  if (request.method !== "POST")
    return json({ error: "Method not allowed." }, 405);

  const expectedSecret = Deno.env.get("WORKFLOW_OUTBOX_SECRET");
  if (!expectedSecret || request.headers.get("x-workflow-secret") !== expectedSecret)
    return json({ error: "Unauthorized." }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey)
    return json({ error: "Service configuration is missing." }, 500);

  const teams = getTeamsDestination(Deno.env);
  const approvals = getTeamsDestination(Deno.env, "approval");
  if (!teams && !approvals) return json({ error: "Teams notification service is unavailable." }, 503);

  const db = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });
  const workerId = crypto.randomUUID();
  const { data, error } = await db.rpc("claim_workflow_outbox", {
    p_worker_id: workerId,
    p_limit: 20,
    p_lease_seconds: 60,
  });
  if (error) {
    console.error("Unable to claim workflow messages.", { message: error.message });
    return json({ error: "Unable to claim workflow messages." }, 500);
  }

  const claimed = (data ?? []) as ClaimedMessage[];
  const results = await Promise.all(claimed.map(async (message) => {
    let success = false;
    let httpStatus: number | null = null;
    let workflowRunId: string | null = null;
    let deliveryError: string | null = null;
    let permanentFailure = false;

    try {
      const approval = message.event_type === "request.approval_requested";
      const destination = approval ? approvals : teams;
      if (!destination) throw new Error("Teams destination is unavailable.");
      const payload = await prepareAssistedDelivery(message.event_type, message.payload, Deno.env, supabaseUrl,
        expectedSecret, async (action, hash) => {
          const { error } = await db.rpc("issue_ga_assisted_review_link", { p_action_key: action, p_token_hash: hash });
          if (error) throw new Error("Unable to issue approval review link.");
        });
      if (message.payload.transportOrderId) {
        const { data: authorized, error } = await db.rpc("authorize_transport_notice_delivery", {
          p_outbox_id: message.id,
          p_worker_id: workerId,
          p_attempt_no: message.attempt_no,
        });
        if (error) throw new Error("Unable to verify the employee notice recipient.");
        if (authorized !== true) {
          permanentFailure = true;
          throw new Error("The employee notice recipient or trip has changed.");
        }
      }
      const response = await postTeamsNotification(destination, {
        ...payload,
        event: message.event_type,
        delivery: {
          messageId: message.id,
          attempt: message.attempt_no,
          correlationId: message.correlation_id,
        },
      }, {
        "X-Correlation-ID": message.correlation_id,
        "X-Idempotency-Key": message.id,
      });
      httpStatus = response.status;
      workflowRunId = response.headers.get("x-ms-workflow-run-id") ||
        response.headers.get("x-ms-workflow-run-tracking-id");
      success = response.ok;
      if (!success) {
        deliveryError = `Power Automate returned HTTP ${response.status}.`;
        permanentFailure = [400, 401, 403, 404, 410, 422].includes(
          response.status,
        );
      }
    } catch (cause) {
      deliveryError = safeError(cause);
    }

    const { data: completion, error: completionError } = await db.rpc(
      "complete_workflow_delivery",
      {
        p_outbox_id: message.id,
        p_worker_id: workerId,
        p_attempt_no: message.attempt_no,
        p_success: success,
        p_workflow_run_id: workflowRunId,
        p_http_status: httpStatus,
        p_sanitized_error: deliveryError,
        p_permanent_failure: permanentFailure,
      },
    );
    if (completionError) {
      console.error("Unable to complete workflow delivery.", {
        outboxId: message.id,
        message: completionError.message,
      });
      return {
        id: message.id,
        eventType: message.event_type,
        ok: false,
        status: "completion_failed",
        httpStatus,
        error: "Unable to record the delivery result.",
      };
    }
    return {
      id: message.id,
      eventType: message.event_type,
      ok: success,
      status: (completion as { status?: string } | null)?.status ?? "unknown",
      httpStatus,
      error: deliveryError,
    };
  }));

  return json({
    ok: true,
    claimed: claimed.length,
    delivered: results.filter((result) => result.ok).length,
    failed: results.filter((result) => !result.ok).length,
    results,
  });
});
