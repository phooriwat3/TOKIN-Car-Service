"use client";

import { plateKey } from "./demo-trip-assignment";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useApp } from "@/components/app-provider";
import { createClient } from "@/lib/supabase/client";
import type { ServiceProvider, Vehicle, VehicleType } from "@/lib/types";

export type FleetVehicle = {
  id: string;
  licensePlate: string;
  vehicleType: VehicleType;
  capacity: number;
  ownership: NonNullable<Vehicle["ownership"]>;
  providerId: string | null;
  contactNumber: string | null;
  active: boolean;
};
export type VehicleInput = Omit<FleetVehicle, "id"> & { id?: string };
export type ProviderInput = Omit<ServiceProvider, "id"> & { id?: string };
export type PreviousVehicle = { licensePlate: string; vehicleType: string };
type Directory = { vehicles: FleetVehicle[]; providers: ServiceProvider[]; previousVehicles: PreviousVehicle[] };

async function sqlFleet<T>(path: string, body?: object): Promise<T> {
  const response = await fetch("/api/transport/ga/fleet" + path, { cache: "no-store",
    ...(body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || result.detail || Object.values(result.errors ?? {}).flat().join(" ") || result.title || "Fleet service unavailable.");
  return result;
}

async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const client = createClient();
  if (!client) throw new Error("Fleet service unavailable.");
  const { data, error } = await client.rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export { ownershipLabels, vehicleTypes } from "./fleet-labels";
export { plateKey } from "./demo-trip-assignment";

export function useFleet(sqlServer: boolean) {
  const app = useApp();
  const cache = useQueryClient();
  const demo = !sqlServer && !app.configured;
  const queryKey = ["ga-fleet", sqlServer, app.user.id];
  const query = useQuery({ queryKey, enabled: !demo && app.role === "admin",
    queryFn: () => sqlServer ? sqlFleet<Directory>("") : rpc<Directory>("ga_fleet_directory") });
  const vehicles = demo ? app.data.vehicles.map(v => ({ id: v.id, licensePlate: v.licensePlate, vehicleType: v.type,
    capacity: v.capacity, ownership: v.ownership ?? "company", providerId: v.providerId ?? null,
    contactNumber: v.contactNumber ?? null, active: v.active })) : query.data?.vehicles ?? [];
  const providers = demo ? app.data.serviceProviders ?? [] : query.data?.providers ?? [];
  let previousVehicles = query.data?.previousVehicles ?? [];
  if (demo) {
    const known = new Set(vehicles.map(v => plateKey(v.licensePlate)));
    const trips = app.data.bookings.flatMap(b => b.assignment?.manualTransportUnits ?? []);
    for (const unit of trips) if (unit.vehicleId) known.add(plateKey(unit.licensePlate));
    const past = [...trips, ...(app.data.transportMemories ?? [])];
    previousVehicles = [];
    for (const unit of past) {
      const key = plateKey(unit.licensePlate);
      if (key && !known.has(key)) {
        known.add(key);
        previousVehicles.push({ licensePlate: unit.licensePlate, vehicleType: unit.vehicleType });
      }
    }
  }

  async function saveVehicle(input: VehicleInput): Promise<FleetVehicle> {
    if (app.role !== "admin") throw new Error("Administrator access required.");
    const vehicle = { ...input, licensePlate: input.licensePlate.trim(), contactNumber: input.contactNumber?.trim() || null };
    if (!plateKey(vehicle.licensePlate) || !Number.isInteger(vehicle.capacity) || vehicle.capacity < 1 || vehicle.capacity > 999)
      throw new Error("Enter a license plate and a passenger capacity from 1 to 999.");
    const originalKey = vehicles.find(v => v.id === vehicle.id)?.licensePlate;
    if (plateKey(originalKey ?? "") !== plateKey(vehicle.licensePlate) &&
        vehicles.some(v => v.id !== vehicle.id && plateKey(v.licensePlate) === plateKey(vehicle.licensePlate)))
      throw new Error("This license plate already exists. Search the active and archived vehicles.");
    if (!demo) {
      const saved = sqlServer ? await sqlFleet<FleetVehicle>("/vehicles", vehicle)
        : await rpc<FleetVehicle>("ga_save_fleet_vehicle", { p_vehicle: vehicle });
      await cache.invalidateQueries({ queryKey });
      if (!sqlServer) await app.refresh();
      return saved;
    }
    const saved = { ...vehicle, id: vehicle.id ?? crypto.randomUUID() };
    const original = app.data.vehicles.find(v => v.id === saved.id);
    await app.saveVehicle({ brand: "", model: "", color: "",
      ...original, ...saved, type: saved.vehicleType });
    return saved;
  }

  async function importVehicles(rows: VehicleInput[]): Promise<void> {
    if (app.role !== "admin") throw new Error("Administrator access required.");
    if (!rows.length || rows.length > 100) throw new Error("Import between 1 and 100 vehicles.");
    if (new TextEncoder().encode(JSON.stringify({ vehicles: rows })).length > 65536)
      throw new Error("This batch is too large. Import fewer rows at a time.");
    const plates = new Set(vehicles.map(vehicle => plateKey(vehicle.licensePlate)));
    for (const row of rows) {
      const key = plateKey(row.licensePlate);
      if (plates.has(key)) throw new Error(`License plate ${row.licensePlate} already exists.`);
      plates.add(key);
      if (!key || row.id !== undefined || !row.active || !Number.isInteger(row.capacity) || row.capacity < 1 || row.capacity > 999)
        throw new Error("Each row must describe a new active vehicle with a valid seating capacity.");
      if (row.providerId && !providers.some(p => p.active && p.id === row.providerId))
        throw new Error("Select an active service provider.");
    }
    if (demo) {
      app.importDemoVehicles(rows.map(row => ({ ...row, id: crypto.randomUUID(), type: row.vehicleType, brand: "", model: "", color: "" })));
      return;
    }
    if (sqlServer) await sqlFleet("/import", { vehicles: rows });
    else await rpc("ga_import_fleet_vehicles", { p_vehicles: rows });
    await cache.invalidateQueries({ queryKey });
    if (!sqlServer) await Promise.allSettled([app.refresh()]);
  }

  async function saveProvider(input: ProviderInput): Promise<ServiceProvider> {
    if (app.role !== "admin") throw new Error("Administrator access required.");
    const provider = { ...input, companyName: input.companyName.trim(), contactNumber: input.contactNumber?.trim() || null };
    if (!provider.companyName) throw new Error("Enter the service provider’s company name.");
    if (providers.some(p => p.id !== provider.id && p.companyName.toLowerCase() === provider.companyName.toLowerCase()))
      throw new Error("A service provider with this name already exists.");
    if (!demo) {
      const saved = sqlServer ? await sqlFleet<ServiceProvider>("/providers", provider)
        : await rpc<ServiceProvider>("ga_save_fleet_provider", { p_provider: provider });
      await cache.invalidateQueries({ queryKey });
      return saved;
    }
    const saved = { ...provider, id: provider.id ?? crypto.randomUUID() };
    app.saveDemoServiceProvider(saved);
    return saved;
  }
  return { vehicles, providers, previousVehicles, saveVehicle, saveProvider, importVehicles, loading: !demo && query.isLoading,
    error: demo ? null : query.error, retry: query.refetch };
}
