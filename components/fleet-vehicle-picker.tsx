"use client";

import { useState } from "react";
import { Field, Select, Button } from "./ui";
import { VehicleEditor } from "./fleet-editor";
import { useFleet, vehicleTypes, type FleetVehicle } from "@/lib/use-fleet";

export function FleetVehiclePicker({ sqlServer, value, onSelect }: {
  sqlServer: boolean; value?: string | null; onSelect: (vehicle: FleetVehicle | null) => void;
}) {
  const fleet = useFleet(sqlServer);
  const [selected, setSelected] = useState("");
  const [adding, setAdding] = useState(false);
  const selectedId = value === undefined ? selected : value ?? "";
  function choose(vehicle: FleetVehicle | null) {
    setSelected(vehicle?.id ?? "");
    onSelect(vehicle);
  }
  return <div className="space-y-2">
    <div className="flex flex-wrap items-center gap-2">
      <div className="min-w-40 flex-1"><Field label="Fleet vehicle"><Select value={selectedId}
        onChange={e => choose(fleet.vehicles.find(v => v.id === e.target.value) ?? null)}>
        <option value="">Select a vehicle</option>
        {fleet.vehicles.filter(v => v.active || v.id === selectedId).map(v => <option key={v.id} value={v.id} disabled={!v.active}>
          {v.licensePlate} · {vehicleTypes[v.vehicleType]} · {v.capacity} seats{v.active ? "" : " (archived)"}</option>)}
      </Select></Field></div>
      <Button type="button" variant="secondary" onClick={() => setAdding(true)}>Add vehicle</Button>
    </div>
    {fleet.error && <p role="alert" className="text-sm text-red-700">{fleet.error.message}</p>}
    {adding && <VehicleEditor sqlServer={sqlServer} onClose={() => setAdding(false)} onSaved={v => { choose(v); setAdding(false); }} />}
  </div>;
}
