import { forwardGaRequest } from "@/lib/sqlserver-ga-gateway";

export async function GET(request: Request) {
  const page = new URL(request.url).searchParams.get("page") ?? "0";
  if (!/^\d+$/.test(page) || Number(page) > Math.floor(2147483647 / 25))
    return Response.json({ error: "Invalid page." }, { status: 400 });
  return forwardGaRequest(request, `/api/v1/ga/notifications?page=${Number(page)}`, "GET");
}
