"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button, Field, Input, Select } from "./ui";
import { FormFeedback } from "./ga-feedback";
import { ownershipLabels, plateKey, useFleet, vehicleTypes, type FleetVehicle, type PreviousVehicle, type VehicleInput } from "@/lib/use-fleet";
import type { ServiceProvider } from "@/lib/types";

function EditorDialog({ title, children, onClose, onSave }: {
  title: string; children: ReactNode; onClose: () => void; onSave: () => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  async function submit(event: FormEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError("");
    try { await onSave(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to save."); }
    finally { saving.current = false; setBusy(false); }
  }
  return createPortal(<dialog aria-label={title} ref={dialog}
    onCancel={event => { event.preventDefault(); if (!saving.current) onClose(); }}
    className="fixed inset-0 m-auto max-h-[90dvh] w-[min(34rem,calc(100%-2rem))] overflow-y-auto rounded border border-line bg-white p-5 text-ink backdrop:bg-black/35 sm:p-6">
    <h2 className="mb-5 text-xl font-semibold">{title}</h2>
    <form onSubmit={submit} className="space-y-4">
      <fieldset disabled={busy} className="grid min-w-0 gap-4 sm:grid-cols-2">{children}</fieldset>
      <FormFeedback error>{error}</FormFeedback>
      <div className="flex justify-end gap-2 border-t border-line pt-4">
        <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save"}</Button>
      </div>
    </form>
  </dialog>, document.body);
}

function rosterType(type: string) {
  return Object.keys(vehicleTypes).find(key => key === type.trim().toLowerCase()) as FleetVehicle["vehicleType"] | undefined;
}

export function VehicleEditor({ sqlServer, vehicle, previous, onClose, onSaved }: {
  sqlServer: boolean; vehicle?: FleetVehicle; previous?: PreviousVehicle; onClose: () => void; onSaved: (saved: FleetVehicle) => void;
}) {
  const fleet = useFleet(sqlServer);
  const suggestions = useId();
  const [form, setForm] = useState<VehicleInput>(vehicle ?? { licensePlate: previous?.licensePlate ?? "", vehicleType: previous ? rosterType(previous.vehicleType) ?? "other" : "van", capacity: 0,
    ownership: "company", providerId: null, contactNumber: null, active: true });
  function set<K extends keyof VehicleInput>(key: K, value: VehicleInput[K]) {
    setForm(current => ({ ...current, [key]: value }));
  }
  return <EditorDialog title={vehicle ? "Edit vehicle" : "Add vehicle"} onClose={onClose}
    onSave={async () => onSaved(await fleet.saveVehicle(form))}>
    <div><Field label="License plate"><Input required maxLength={40} list={vehicle ? undefined : suggestions} value={form.licensePlate} onChange={e => {
      const licensePlate = e.target.value;
      const past = !vehicle && fleet.previousVehicles.find(v => plateKey(v.licensePlate) === plateKey(licensePlate));
      setForm(current => ({ ...current, licensePlate, vehicleType: past ? rosterType(past.vehicleType) ?? "other" : current.vehicleType }));
    }} /></Field>
      {!vehicle && <datalist id={suggestions}>{fleet.previousVehicles.map(v => <option key={v.licensePlate} value={v.licensePlate}>{v.vehicleType}</option>)}</datalist>}
    </div>
    <Field label="Vehicle type"><Select value={form.vehicleType} onChange={e => set("vehicleType", e.target.value as FleetVehicle["vehicleType"])}>
      {Object.entries(vehicleTypes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</Select></Field>
    <Field label="Passenger seats"><Input type="number" min={1} max={999} step={1} required value={form.capacity || ""} onChange={e => set("capacity", Number(e.target.value))} /></Field>
    <Field label="Vehicle ownership"><Select value={form.ownership} onChange={e => set("ownership", e.target.value as FleetVehicle["ownership"])}>
      {Object.entries(ownershipLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</Select></Field>
    <Field label="Service provider"><Select value={form.providerId ?? ""} onChange={e => set("providerId", e.target.value || null)}>
      <option value="">None</option>{fleet.providers.filter(p => p.active || p.id === form.providerId).map(p =>
        <option value={p.id} key={p.id}>{p.companyName}{p.active ? "" : " (archived)"}</option>)}</Select></Field>
    <Field label="Contact number"><Input type="tel" maxLength={40} value={form.contactNumber ?? ""} onChange={e => set("contactNumber", e.target.value)} /></Field>
  </EditorDialog>;
}

export function ProviderEditor({ sqlServer, provider, onClose, onSaved }: {
  sqlServer: boolean; provider?: ServiceProvider; onClose: () => void; onSaved: () => void;
}) {
  const fleet = useFleet(sqlServer);
  const [name, setName] = useState(provider?.companyName ?? "");
  const [contact, setContact] = useState(provider?.contactNumber ?? "");
  return <EditorDialog title={provider ? "Edit service provider" : "Add service provider"} onClose={onClose} onSave={async () => {
    await fleet.saveProvider({ id: provider?.id, active: provider?.active ?? true, companyName: name, contactNumber: contact });
    onSaved();
  }}>
    <Field label="Company name"><Input required maxLength={160} value={name} onChange={e => setName(e.target.value)} /></Field>
    <Field label="Contact number"><Input type="tel" maxLength={40} value={contact} onChange={e => setContact(e.target.value)} /></Field>
  </EditorDialog>;
}
