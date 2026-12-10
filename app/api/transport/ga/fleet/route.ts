import { forwardGaRequest } from "@/lib/sqlserver-ga-gateway";

export function GET(request: Request) {
  return forwardGaRequest(request, "/api/v1/ga/fleet", "GET");
}
