import { forwardGaRequest } from "@/lib/sqlserver-ga-gateway";
import { parseBookingListQuery } from "@/lib/booking-query";

export function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const page = params.get("page") ?? "1";
  if (!/^[1-9]\d{0,3}$/.test(page) && page !== "10000")
    return Response.json({ error: "Invalid page." }, { status: 400 });
  const { status, search, requestType, usingDate } = parseBookingListQuery(params);
  const query = new URLSearchParams({ page });
  if (status) query.set("status", status);
  if (search) query.set("search", search);
  if (requestType) query.set("requestType", requestType);
  if (usingDate) query.set("usingDate", usingDate);
  const sort = params.get("sort");
  if (sort === "earliest" || sort === "latest") query.set("sort", sort);
  return forwardGaRequest(request, `/api/v1/ga/bookings?${query}`, "GET");
}

export function POST(request: Request) {
  return forwardGaRequest(request, "/api/v1/ga/bookings", "POST");
}
