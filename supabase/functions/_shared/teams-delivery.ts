type TeamsDestination = { url: URL; secret: string };

export function getTeamsDestination(
  environment: { get(name: string): string | undefined },
  kind: "notification" | "approval" = "notification",
): TeamsDestination | null {
  const endpoint = environment.get(kind === "approval"
    ? "POWER_AUTOMATE_TEAMS_APPROVAL_FLOW_URL"
    : "POWER_AUTOMATE_TEAMS_FLOW_URL");
  const secret = environment.get("POWER_AUTOMATE_TEAMS_SHARED_SECRET")?.trim();
  if (!endpoint || !secret || secret.length < 32) return null;

  try {
    const url = new URL(endpoint);
    if (url.protocol === "https:" && !url.username && !url.password && !url.hash) {
      return { url, secret };
    }
  } catch {
    // Invalid endpoints leave delivery disabled.
  }
  return null;
}

export function postTeamsNotification(
  destination: TeamsDestination,
  payload: Record<string, unknown>,
  deliveryHeaders: Record<string, string> = {},
  send: typeof fetch = fetch,
): Promise<Response> {
  const recipient = payload.recipient as { email?: unknown } | undefined;
  const card = payload.adaptiveCard as { type?: unknown } | undefined;
  if (typeof recipient?.email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient.email)
    || card?.type !== "AdaptiveCard" || typeof payload.event !== "string") {
    throw new Error("Teams recipient, event, or card is missing.");
  }

  return send(destination.url, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
    headers: {
      ...deliveryHeaders,
      "Content-Type": "application/json",
      "x-workflow-secret": destination.secret,
    },
    body: JSON.stringify({
      schemaVersion: 1,
      channel: "teams",
      event: payload.event,
      recipient: { email: recipient.email },
      adaptiveCard: card,
      requestId: payload.requestId,
      requestNo: payload.requestNo,
      audience: payload.audience,
      delivery: payload.delivery,
      actionId: payload.actionId,
      expectedVersion: payload.expectedVersion,
      expiresAt: payload.expiresAt,
      callbackUrl: payload.callbackUrl,
    }),
  });
}

export function teamsLinkCard(
  title: string,
  message: string,
  links: { title: string; url: string }[] = [],
) {
  return {
    type: "AdaptiveCard",
    version: "1.4",
    "$schema": "https://adaptivecards.io/schemas/adaptive-card.json",
    body: [
      { type: "TextBlock", text: title, weight: "Bolder", wrap: true },
      { type: "TextBlock", text: message, wrap: true },
      ...links.map((link) => ({
        type: "ActionSet",
        actions: [{ type: "Action.OpenUrl", ...link }],
      })),
    ],
  };
}
