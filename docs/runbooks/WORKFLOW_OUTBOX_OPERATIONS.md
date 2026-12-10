# Workflow outbox operations

## Purpose

Approval decisions commit to PostgreSQL before Teams delivery. `process-workflow-outbox`
leases pending messages, calls the dedicated Teams workflow, and records every
completed attempt. Booking confirmations, approval requests and decisions,
assignment notices, and GA alerts go to individual company Teams accounts.
The company email address in `recipient.email` identifies the Teams account.

## Required secrets

Configure these as Supabase Edge Function secrets, never browser variables:

- `POWER_AUTOMATE_CALLBACK_SECRET`: authenticates the Teams approval callback.
- `WORKFLOW_OUTBOX_SECRET`: authenticates scheduled worker invocations.
- `POWER_AUTOMATE_TEAMS_FLOW_URL`: HTTPS notification workflow for the Teams
  Adaptive Card contract below.
- `POWER_AUTOMATE_TEAMS_APPROVAL_FLOW_URL`: separate HTTPS workflow for interactive
  `request.approval_requested` cards with an approval callback.
- `POWER_AUTOMATE_TEAMS_SHARED_SECRET`: at least 32 characters shared by the app
  and both Teams workflows. Sent in the `x-workflow-secret` header.
- `POWER_AUTOMATE_ADMIN_RECIPIENT_EMAIL` and
  `POWER_AUTOMATE_ADMIN_RECIPIENT_NAME`: controlled GA/Admin recipient used
  when the server builds the privacy-minimized notification.
- `APP_BASE_URL`: public application origin used for expiring links.

Use independent random values for delivery, callbacks and scheduled invocations.
Rotate each secret on the caller and receiver during the same maintenance window.
The .NET backend sends the same card envelope to `WorkflowDelivery__TeamsEndpointUrl`
using `WorkflowDelivery__SharedSecret`. It uses secure web actions in the card.

## Schedule

GitHub Actions workflow `Workflow Outbox Delivery` calls
`POST /functions/v1/process-workflow-outbox` every five minutes and also
supports a manual dispatch. It sends:

```text
x-workflow-secret: <WORKFLOW_OUTBOX_SECRET>
```

Configure the target project as the GitHub Actions repository variable
`SUPABASE_PROJECT_REF`. Keep staging and production repositories or GitHub
environments pointed at their matching Supabase project. The workflow fails
closed when this variable is missing or malformed; it never falls back to a
hardcoded project.

The job stays skipped until the repository variable `ENABLE_WORKFLOW_OUTBOX` is set to `true`. Set it only for an approved scheduler and target after confirming the existing trigger arrangement. Clear it to pause future jobs and review any invocation already in progress.

Only one schedule is required. Concurrent invocations are safe because rows are
leased with `FOR UPDATE SKIP LOCKED`. Do not place the secret in a query string.
Keep the same independently generated secret in the GitHub Actions repository
secret `WORKFLOW_OUTBOX_SECRET` and the Supabase Edge Function secret. Rotate
both values in the same maintenance window.

## Power Automate delivery rule

The dedicated workflows accept `schemaVersion: 1`, `channel: "teams"`, `event`,
`recipient.email`, and `adaptiveCard`. Optional request and delivery metadata
includes `requestId`, `requestNo`, `audience`, and `delivery`. An interactive
approval also carries `actionId`, `expectedVersion`, `expiresAt`, and `callbackUrl`.

```json
{
  "schemaVersion": 1,
  "channel": "teams",
  "event": "request.confirmed",
  "recipient": { "email": "pilot-employee@example.invalid" },
  "adaptiveCard": {
    "type": "AdaptiveCard",
    "version": "1.4",
    "body": [{ "type": "TextBlock", "text": "Your request is confirmed", "wrap": true }]
  }
}
```

1. Validate the shared secret and the supported event before posting.
2. Deduplicate on `X-Idempotency-Key` when supplied. The outbox also includes
   `delivery.messageId`.
3. Use the Teams connector to post the adaptive card in a direct chat with the
   account in `recipient.email`. Use the interactive approval workflow for
   cards that send a decision to the existing approval callback.
4. Report posting and identity-resolution failures through the workflow run
   and HTTP result. Return 2xx after accepting the Teams message. A successful
   HTTP response from an asynchronous flow records acceptance. Confirm that a
   message reached the intended chat during pilot testing.
5. Review every flow branch for Teams-only delivery, including errors and timeouts.
   Disable the old email-capable workflow triggers for this pilot before cutover.

The legacy email-enabled payload and flow settings describe earlier deployments.
Messages already in the outbox are sent through the Teams contract when the new
worker processes them.

The Edge worker times out after 10 seconds. An interactive approval workflow
should acknowledge acceptance promptly and process the later Teams response
through the callback. A timeout can be retried after the first workflow run
started, so use flow-level deduplication.

## Failure handling

- `failed`: waiting for the next exponential retry.
- `dead_letter`: automatic attempts are exhausted, the final lease expired, or
  Power Automate returned a permanent client error (`400`, `401`, `403`, `404`,
  `410`, or `422`).
- `delivered`: Power Automate returned a successful response.

Admins can call `admin_workflow_delivery_overview` to view message metadata,
attempt counts, correlation IDs, and sanitized errors. The function never
returns the payload or an expiring URL.

After correcting the destination, tenant permission, or flow error, an admin
can call `admin_retry_workflow_delivery(outbox_id)`. This preserves delivery
history and adds eight more attempts. Requeue only after checking the message ID
in Power Automate run history to avoid a duplicate human notification.

Do not repeatedly retry a permanent client error. Correct the payload contract,
credential, URL, or tenant permission first, then use the explicit admin retry.

## Incident checks

1. Find the outbox item by correlation ID or request ID.
2. Confirm its status and last sanitized error in the admin overview.
3. Check Power Automate run history using the correlation ID and message ID.
4. Confirm the flow's de-duplication record before requeueing.
5. If a payload contains an expired management link, issue a fresh link through
   the supported request workflow instead of editing the outbox payload.

Never copy outbox payloads, callback secrets, or signed URLs into tickets or
chat messages.
