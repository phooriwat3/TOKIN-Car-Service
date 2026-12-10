"use client";

import { useEffect, useRef, useState } from "react";
import type { PlanningRun } from "@/lib/transport-planning";
import type { FleetVehicle } from "@/lib/use-fleet";
import { FleetVehiclePicker } from "./fleet-vehicle-picker";
import { Button, Field, Select } from "./ui";

export function PlanningAssignmentDialog({ selected, runs, vehicles, sqlServer, onClose, onAssign }: {
  selected: string[];
  runs: PlanningRun[];
  vehicles: FleetVehicle[];
  sqlServer: boolean;
  onClose: () => void;
  onAssign: (target: string, vehicleId: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [target, setTarget] = useState("new");
  const [vehicleId, setVehicleId] = useState("");
  const selectedKeys = new Set(selected);
  const canUnassign = runs.some(run => run.passengerKeys.some(key => selectedKeys.has(key)));
  const run = runs.find(item => item.id === target);
  const vehicle = vehicles.find(v => v.id === (target === "new" ? vehicleId : run?.vehicleId));
  const occupied = selected.length + (run?.passengerKeys.filter(key => !selectedKeys.has(key)).length ?? 0);
  useEffect(() => {
    const node = ref.current;
    node?.showModal();
    return () => node?.close();
  }, []);
  return <dialog ref={ref} aria-labelledby="assignment-dialog-heading"
    onCancel={event => {
      if (event.target !== event.currentTarget) return;
      event.preventDefault();
      onClose();
    }}
    className="fixed inset-x-0 bottom-0 top-auto m-0 max-h-[90dvh] w-full max-w-none overflow-y-auto rounded-t-xl border border-line bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-ink shadow-lg backdrop:bg-black/35 sm:inset-0 sm:m-auto sm:h-fit sm:w-[30rem] sm:max-w-[calc(100%-2rem)] sm:rounded-xl sm:p-5">
    <h2 id="assignment-dialog-heading" className="text-lg font-semibold">Assign passengers</h2>
    <p className="mb-4 mt-1 text-sm text-slate-600">{selected.length} passenger{selected.length === 1 ? "" : "s"} selected</p>
    <div className="space-y-3">
      <Field label="Move passengers to"><Select autoFocus value={target} onChange={event => setTarget(event.target.value)}>
        <option value="new">New vehicle run</option>
        {runs.map((item, index) => <option key={item.id} value={item.id}>Run {index + 1} · {vehicles.find(v => v.id === item.vehicleId)?.licensePlate ?? "Choose vehicle"}</option>)}
        {canUnassign && <option value="">Unassigned passengers</option>}
      </Select></Field>
      {target === "new" && <FleetVehiclePicker sqlServer={sqlServer} value={vehicleId} onSelect={v => setVehicleId(v?.id ?? "")} />}
      {vehicle && <p aria-live="polite" className="text-sm text-slate-600">{occupied} of {vehicle.capacity} seats after assignment{occupied > vehicle.capacity && " · Over capacity. Split passengers before saving."}</p>}
    </div>
    <div className="mt-5 flex justify-end gap-2">
      <Button variant="secondary" onClick={onClose}>Cancel</Button>
      <Button onClick={() => onAssign(target, vehicleId)}>{target === "new" ? "Create run" : "Move selected"}</Button>
    </div>
  </dialog>;
}
