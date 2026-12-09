import { forwardGaRequest } from "@/lib/sqlserver-ga-gateway";

export async function GET(request: Request) {
  const start = new URL(request.url).searchParams.get("start");
  if (!start || !/^\d{4}-\d{2}-\d{2}$/.test(start))
    return Response.json({ error: "Choose a valid schedule date." }, { status: 400 });
  return forwardGaRequest(request, `/api/v1/ga/schedule?start=${start}`, "GET");
}
