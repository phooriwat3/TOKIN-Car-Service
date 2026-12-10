import { forwardGaRequest } from "@/lib/sqlserver-ga-gateway";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ error: "Invalid notification." }, { status: 400 });
  return forwardGaRequest(request, `/api/v1/ga/notifications/${id}/read`, "POST");
}
