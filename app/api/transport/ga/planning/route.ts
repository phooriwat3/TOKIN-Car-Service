import { forwardGaRequest } from "@/lib/sqlserver-ga-gateway";

export function GET(request: Request) {
  const date = new URL(request.url).searchParams.get("date");
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return Response.json({ error: "Select a service date." }, { status: 400 });
  }
  return forwardGaRequest(request, `/api/v1/ga/planning?date=${date}`, "GET");
}

export function POST(request: Request) {
  return forwardGaRequest(request, "/api/v1/ga/planning", "POST");
}
