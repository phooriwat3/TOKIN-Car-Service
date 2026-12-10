"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useApp } from "./app-provider";
import { Button, Card } from "./ui";

type Booking = {
  bookingNumber: string; requesterName: string; usingDate: string;
  pickupLocation: string; destination: string; status: string;
};

export function NotificationBooking({ id }: { id: string }) {
  const { role, authenticated, user } = useApp();
  const booking = useQuery<Booking>({
    queryKey: ["ga-notification-booking", user.id, id],
    enabled: role === "admin" && authenticated,
    queryFn: async () => {
      const response = await fetch(`/api/transport/ga/notifications/bookings/${id}`, { cache: "no-store" });
      if (!response.ok) throw new Error("Unable to load this booking.");
      return await response.json() as Booking;
    },
  });
  if (!authenticated || role !== "admin") return <p>Administrator access required.</p>;
  const item = booking.data;
  return <>
    <Link href="/admin/notifications" className="inline-flex py-3 text-sm font-semibold text-brand-700">Back to notifications</Link>
    <h1 className="mb-4 text-2xl font-bold">{item?.bookingNumber ?? "Booking details"}</h1>
    {booking.isError ? <div role="alert">Unable to load this booking. <Button onClick={() => void booking.refetch()}>Retry</Button></div> :
      !item ? <p role="status">Loading booking…</p> :
      <Card className="p-4"><dl className="grid gap-4 sm:grid-cols-2">
        {Object.entries({
          Requester: item.requesterName, "Travel date": item.usingDate,
          Pickup: item.pickupLocation, Destination: item.destination,
          Status: item.status.replace(/([a-z])([A-Z])/g, "$1 $2"),
        }).map(([label, value]) => <div key={label}><dt className="text-xs text-gray-600">{label}</dt><dd>{value}</dd></div>)}
      </dl></Card>}
  </>;
}
