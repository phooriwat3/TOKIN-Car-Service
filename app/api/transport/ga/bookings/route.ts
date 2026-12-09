import { forwardGaRequest } from "@/lib/sqlserver-ga-gateway";

export function GET(request: Request) {
  const page = new URL(request.url).searchParams.get("page") ?? "1";
  if (!/^[1-9]\d{0,6}$/.test(page)) return Response.json({ error: "Invalid page." }, { status: 400 });
  return forwardGaRequest(request, `/api/v1/ga/bookings?page=${page}`, "GET");
}

export function POST(request: Request) {
  return forwardGaRequest(request, "/api/v1/ga/bookings", "POST");
}
