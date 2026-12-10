import { forwardGaRequest } from "@/lib/sqlserver-ga-gateway";

export function GET(request: Request) {
  const query = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (query.length > 100) return Response.json({ error: "Search is too long." }, { status: 400 });
  return forwardGaRequest(request, `/api/v1/ga/booking-employees?q=${encodeURIComponent(query)}`, "GET");
}
