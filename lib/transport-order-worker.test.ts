import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";

// Exercise the actual Deno entry point with local substitutes for its Deno
// globals, npm: import, database and Teams transport.
const worker = ts.transpileModule(
  readFileSync("supabase/functions/process-workflow-outbox/index.ts", "utf8"),
  { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } },
).outputText;

async function attempt(marker: boolean, authorized: boolean | null, error: string | null = null) {
  const rpc = vi.fn(async (name: string) => {
    switch (name) {
      case "claim_workflow_outbox":
        return { data: [{
          id: "event-id", event_type: "assignment.confirmed", attempt_no: 2,
          correlation_id: "correlation", payload: marker ? { transportOrderId: "order-id" } : {},
        }] };
      case "authorize_transport_notice_delivery":
        return { data: authorized, error };
      case "complete_workflow_delivery":
        return { data: { status: "recorded" } };
      default:
        throw new Error("Unexpected RPC " + name);
    }
  });
  const send = vi.fn(async () => new Response(null, { status: 202 }));
  const imports: Record<string, unknown> = {
    "npm:@supabase/supabase-js@2": { createClient: () => ({ rpc }) },
    "../_shared/teams-delivery.ts": { getTeamsDestination: () => ({}), postTeamsNotification: send },
    "../_shared/assisted-delivery.ts": { prepareAssistedDelivery: async (_: string, payload: unknown) => payload },
    "../_shared/http.ts": { json: (body: unknown) => body },
  };
  const serve = vi.fn<(handler: (request: Request) => Promise<unknown>) => void>();
  runInNewContext(worker, {
    exports: {}, require: (name: string) => imports[name],
    crypto: { randomUUID: () => "worker-id" }, console,
    Deno: { serve, env: { get: () => "local-secret" } },
  });
  const [handler] = serve.mock.calls[0];
  await handler(new Request("http://localhost", {
    method: "POST", headers: { "x-workflow-secret": "local-secret" },
  }));
  return { rpc, send };
}

describe("transport notice outbox delivery", () => {
  it("reauthorizes the active lease and sends the authorized retry once", async () => {
    const { rpc, send } = await attempt(true, true);
    expect(rpc).toHaveBeenCalledWith("authorize_transport_notice_delivery", {
      p_outbox_id: "event-id", p_worker_id: "worker-id", p_attempt_no: 2,
    });
    expect(send).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("complete_workflow_delivery", expect.objectContaining({ p_success: true }));
  });

  it("records a permanent failure without sending when authorization was revoked", async () => {
    const { rpc, send } = await attempt(true, false);
    expect(send).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledWith("complete_workflow_delivery", expect.objectContaining({ p_success: false, p_permanent_failure: true }));
  });

  it("allows a later retry without sending when the authorization lookup fails", async () => {
    const { rpc, send } = await attempt(true, null, "Temporary database error");
    expect(send).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledWith("complete_workflow_delivery", expect.objectContaining({ p_success: false, p_permanent_failure: false }));
  });

  it("preserves delivery of pre-existing workflow messages", async () => {
    const { rpc, send } = await attempt(false, null);
    expect(rpc.mock.calls.map(([name]) => name)).toEqual(["claim_workflow_outbox", "complete_workflow_delivery"]);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
