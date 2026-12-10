"use client";

import { useState } from "react";
import { Button, Field, Input } from "./ui";

export function SqlTripDriverEditor({ bookingId, unitId, driverName, driverPhone, onSaved }: {
  bookingId: string;
  unitId?: string;
  driverName: string | null;
  driverPhone: string | null;
  onSaved: () => Promise<void>;
}) {
  const [name, setName] = useState(driverName ?? "");
  const [phone, setPhone] = useState(driverPhone ?? "");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  async function save() {
    setSaving(true);
    setMessage("");
    try {
      const response = await fetch("/api/transport/ga/fleet/trip-driver", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId, unitId, driverName: name.trim(), driverPhone: phone.trim() }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.detail || body.error || body.title || "Unable to save trip driver.");
      }
      await onSaved();
      setMessage("Trip driver saved.");
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Unable to save trip driver.");
    } finally {
      setSaving(false);
    }
  }

  return <div className="my-4 space-y-3">
    {!driverName && <p className="font-medium text-amber-800">Driver pending</p>}
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Driver name (optional)"><Input maxLength={160} value={name} onChange={e => setName(e.target.value)} /></Field>
      <Field label="Driver phone (optional)"><Input type="tel" maxLength={40} value={phone} onChange={e => setPhone(e.target.value)} /></Field>
    </div>
    <Button type="button" variant="outline" disabled={saving} onClick={() => void save()}>Save trip driver</Button>
    {message && <p role="status" className="text-sm">{message}</p>}
  </div>;
}
