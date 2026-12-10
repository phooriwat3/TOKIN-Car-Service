import { recoverTrackingLink } from "@/lib/tracking-recovery";

const headers = { "Cache-Control": "private, no-store" };
const unavailable = "A tracking link could not be recovered for this request.";

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin)
    return Response.json({ error: unavailable }, { status: 403, headers });
  const type = request.headers.get("content-type") ?? "";
  if (!type.startsWith("text/plain") || !request.body)
    return Response.json({ error: unavailable }, { status: 400, headers });
  const reader = request.body.getReader();
  let booking = "";
  try {
    const decoder = new TextDecoder("utf-8", { fatal: true });
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.length > 64 || booking.length + value.length > 64) {
        void reader.cancel().catch(() => undefined);
        return Response.json({ error: unavailable }, { status: 400, headers });
      }
      booking += decoder.decode(value, { stream: true });
    }
    booking += decoder.decode();
  } catch {
    return Response.json({ error: unavailable }, { status: 400, headers });
  } finally {
    reader.releaseLock();
  }
  try {
    const result = await recoverTrackingLink(booking.trim().toUpperCase());
    if (result.status === 200 && "href" in result) return Response.json({ href: result.href }, { headers });
    const error = result.status === 429 ? "Too many attempts. Try again in 15 minutes."
      : result.status === 401 ? "Sign in with your verified employee account." : unavailable;
    return Response.json({ error }, { status: result.status, headers });
  } catch {
    return Response.json({ error: unavailable }, { status: 503, headers });
  }
}
