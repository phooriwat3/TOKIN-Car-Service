import { forwardGaRequest } from "@/lib/sqlserver-ga-gateway";

export function POST(request: Request) {
  return forwardGaRequest(request, "/api/v1/ga/fleet/trip-driver", "POST");
}
