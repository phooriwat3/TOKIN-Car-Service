"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { assertDemoTripAvailable, prepareDemoTrip, snapshotLegacyTrips } from "@/lib/demo-trip-assignment";
import { canConfirmTransport } from "@/lib/operations-queue";
import { applyDemoPlan, demoPlanningDay } from "@/lib/demo-planning";
import { compatibleDestination, routeKey, type VerifiedRoute } from "@/lib/planning-recommendations";
import type { PlanningDay, PlanningRun } from "@/lib/transport-planning";
import { demoOrderCommand } from "@/lib/demo-transport-orders";
import type { TransportOrder, OrderCommand } from "@/lib/transport-orders";
import { seedData, demoUsers } from "@/lib/mock-data";
import { withUatDemoData } from "@/lib/uat-demo-data";
import type {
  AppData,
  Booking,
  Driver,
  Role,
  ServiceProvider,
  User,
  Vehicle,
} from "@/lib/types";
import { createClient, isDemoModeEnabled, isSupabaseConfigured } from "@/lib/supabase/client";
import {
  deleteAllBookings as persistDeleteAllBookings,
  deleteAllFleetResources as persistDeleteAllFleetResources,
  insertBooking,
  loadAppData,
  loadProfile,
  persistBookingUpdate,
  persistDriver,
  persistVehicle,
} from "@/lib/supabase/repository";
import { resubmitBooking as persistResubmission } from "@/lib/supabase/resubmit";

type Ctx = {
  data: AppData;
  role: Role;
  user: User;
  configured: boolean;
  authenticated: boolean;
  loading: boolean;
  dataReady: boolean;
  error: string | null;
  enterLocalAdmin: () => void;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  deleteAllBookings: () => Promise<number>;
  deleteAllFleetResources: () => Promise<{ vehicles: number; drivers: number }>;
  updateBooking: (id: string, patch: Partial<Booking>) => Promise<void>;
  setTripDriver: (bookingId: string, unitId: string, driverName: string, driverPhone: string) => Promise<void>;
  addBooking: (booking: Booking) => Promise<Booking>;
  refresh: () => Promise<void>;
  resubmitBooking: (booking: Booking) => Promise<void>;
  saveDemoPlan: (date: string, version: number, runs: PlanningRun[]) => PlanningDay;
  saveVehicle: (vehicle: Vehicle) => Promise<void>;
  importDemoVehicles: (vehicles: Vehicle[]) => void;
  saveDemoServiceProvider: (provider: ServiceProvider) => void;
  verifyDemoRoute: (route: VerifiedRoute & {active: boolean}) => void;
  executeDemoOrder: (cmd: OrderCommand) => TransportOrder;
  saveDriver: (driver: Driver) => Promise<void>;
  reset: () => void;
};

const AppContext = createContext<Ctx | null>(null);
const uatDemoEnabled = isDemoModeEnabled && !isSupabaseConfigured && process.env.NEXT_PUBLIC_ENABLE_UAT_FIXTURES === "true";
const demoSeed = () => uatDemoEnabled ? withUatDemoData(seedData) : seedData;
const DATA_KEY = uatDemoEnabled ? "csrs-uat-data-v1" : "csrs-mvp-data";
const ROLE_KEY = "csrs-role";

export function AppProvider({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const focusedBooking = path.match(/^\/admin\/bookings\/([0-9a-f-]{36})$/i)?.[1];
  const omitBookings = path === "/admin/bookings" || path === "/admin/bookings/new"
    || path === "/request" || path.startsWith("/request/");
  const queryClient = useQueryClient();
  const supabase = useMemo(() => createClient(), []);
  const [data, setData] = useState<AppData>(seedData);
  const [role, setRoleState] = useState<Role>("requester");
  const [user, setUser] = useState<User>(demoUsers[0]);
  const [authenticated, setAuthenticated] = useState(!isSupabaseConfigured);
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [error, setError] = useState<string | null>(null);
  const [demoReady, setDemoReady] = useState(false);

  const refresh = async () => {
    if (!supabase) return;
    setData(await loadAppData(supabase, { omitBookings, bookingId: focusedBooking }));
    void queryClient.invalidateQueries({ queryKey: ["bookings"] });
  };

  useEffect(() => {
    if (!supabase) {
      try {
        const saved = localStorage.getItem(DATA_KEY);
        setData(snapshotLegacyTrips(saved ? JSON.parse(saved) : demoSeed()));
        const savedRole = localStorage.getItem(ROLE_KEY) as Role | null;
        if (savedRole === "admin" || savedRole === "requester") {
          setRoleState(savedRole);
          setUser(
            demoUsers.find((item) => item.role === savedRole) ?? demoUsers[0],
          );
        }
      } finally {
        setDemoReady(true);
      }
      return;
    }

    let active = true;
    const hydrate = async () => {
      try {
        setLoading(true);
        const { data: authData, error: authError } =
          await supabase.auth.getUser();
        if (authError || !authData.user) {
          if (active) setAuthenticated(false);
          return;
        }
        const [profile, appData] = await Promise.all([
          loadProfile(supabase),
          loadAppData(supabase, { omitBookings, bookingId: focusedBooking }),
        ]);
        if (active) {
          setUser(profile);
          setRoleState(profile.role);
          setData(appData);
          setAuthenticated(true);
          setError(null);
        }
      } catch (cause) {
        if (active)
          setError(
            cause instanceof Error
              ? cause.message
              : "Unable to load application data.",
          );
      } finally {
        if (active) setLoading(false);
      }
    };

    void hydrate();
    const { data: listener } = supabase.auth.onAuthStateChange(
      (event: any) => {
        if (
          event === "SIGNED_IN" ||
          event === "TOKEN_REFRESHED" ||
          event === "USER_UPDATED"
        ) {
          window.setTimeout(() => void hydrate(), 0);
        }
        if (event === "SIGNED_OUT") {
          setAuthenticated(false);
          setLoading(false);
        }
      },
    );
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [supabase, omitBookings, focusedBooking]);

  useEffect(() => {
    if (!supabase && demoReady)
      localStorage.setItem(DATA_KEY, JSON.stringify(data));
  }, [data, demoReady, supabase]);

  const enterLocalAdmin = () => {
    if (supabase || !isDemoModeEnabled) return;
    setRoleState("admin");
    setUser(demoUsers.find(item => item.role === "admin")!);
    localStorage.setItem(ROLE_KEY, "admin");
  };

  const signIn = async (email: string, password: string) => {
    if (!supabase) return;
    setError(null);
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    if (signInError) {
      setError(signInError.message);
      throw signInError;
    }
  };

  const signOut = async () => {
    if (supabase) {
      await supabase.auth.signOut();
    }
  };

  const deleteAllBookings = async (): Promise<number> => {
    if (role !== "admin") throw new Error("Admin role required.");
    const count = data.bookings.length;
    if (!supabase) {
      setData((current) => ({ ...current, bookings: [] }));
      return count;
    }
    const deleted = await persistDeleteAllBookings(supabase);
    await refresh();
    return deleted;
  };

  const deleteAllFleetResources = async (): Promise<{
    vehicles: number;
    drivers: number;
  }> => {
    if (role !== "admin") throw new Error("Admin role required.");
    if (data.bookings.length) {
      throw new Error("Delete all bookings before clearing fleet resources.");
    }
    const counts = { vehicles: data.vehicles.length, drivers: data.drivers.length };
    if (!supabase) {
      setData((current) => ({ ...current, vehicles: [], drivers: [] }));
      return counts;
    }
    const deleted = await persistDeleteAllFleetResources(supabase);
    await refresh();
    return deleted;
  };

  const updateBooking = async (id: string, patch: Partial<Booking>) => {
    if (!supabase) {
      if (patch.assignment?.manualTransportUnits?.length && patch.status === "assigned") {
        const target = data.bookings.find(booking => booking.id === id);
        if (role !== "admin" || !target || !canConfirmTransport(target))
          throw new Error("This booking is not ready for GA assignment.");
        patch = { ...patch, assignment: { ...patch.assignment,
          manualTransportUnits: prepareDemoTrip(data, target, patch.assignment.manualTransportUnits),
        } };
      }
      setData((current) => ({
        ...current,
        bookings: current.bookings.map((booking) =>
          booking.id === id ? { ...booking, ...patch } : booking,
        ),
      }));
      return;
    }
    try {
      await persistBookingUpdate(supabase, id, patch);
      await refresh();
      setError(null);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Unable to update booking.",
      );
      throw cause;
    }
  };

  const setTripDriver = async (bookingId: string, unitId: string, driverName: string, driverPhone: string) => {
    if (role !== "admin") throw new Error("GA access required.");
    if (driverPhone && !driverName) throw new Error("Enter a driver name with the phone number.");
    if (supabase) {
      const { error } = await supabase.rpc("ga_set_trip_driver", {
        p_command: { bookingId, unitId, driverName, driverPhone },
      });
      if (error) throw new Error(error.message);
      await refresh();
      return;
    }
    const target = data.bookings.find(booking => booking.id === bookingId);
    if (target?.status !== "assigned" || !canConfirmTransport(target) || !target.assignment?.manualTransportUnits?.some(unit => unit.unitId === unitId))
      throw new Error("This trip is no longer available for driver changes.");
    const existing = target.assignment.manualTransportUnits.find(unit => unit.unitId === unitId)!;
    if (existing.driverName === driverName && existing.driverPhone === driverPhone) return;
    const units = target.assignment.manualTransportUnits.map(unit =>
      unit.unitId === unitId ? { ...unit, driverName, driverPhone } : unit);
    assertDemoTripAvailable(data, target, units);
    setData(current => ({
      ...current,
      bookings: current.bookings.map(booking => booking.id !== bookingId || !booking.assignment ? booking : ({
        ...booking,
        assignment: { ...booking.assignment, driverId: undefined, accepted: false, manualTransportUnits: units },
      })),
    }));
  };

  const addBooking = async (booking: Booking) => {
    if (!supabase) {
      setData((current) => ({
        ...current,
        bookings: [booking, ...current.bookings],
      }));
      return booking;
    }
    const created = await insertBooking(supabase, booking);
    await refresh();
    return created;
  };

  const resubmitBooking = async (booking: Booking) => {
    if (!supabase) {
      setData((current) => ({
        ...current,
        bookings: current.bookings.map((item) =>
          item.id === booking.id
            ? {
                ...booking,
                status: "pending_approval",
                rejectReason: undefined,
              }
            : item,
        ),
      }));
      return;
    }
    await persistResubmission(supabase, booking);
    await refresh();
  };

  const saveVehicle = async (vehicle: Vehicle) => {
    if (!supabase) {
      setData(current => {
        const previous = current.vehicles.find(item => item.id === vehicle.id);
        if (!previous) return { ...current, vehicles: [...current.vehicles, vehicle] };
        const { bookings } = snapshotLegacyTrips(current);
        return { ...current, bookings, vehicles: current.vehicles.map(item => item.id === vehicle.id ? vehicle : item) };
      });
      return;
    }
    await persistVehicle(supabase, vehicle);
    await refresh();
  };

  const saveDriver = async (driver: Driver) => {
    if (!supabase) {
      setData((current) => ({
        ...current,
        drivers: current.drivers.some((item) => item.id === driver.id)
          ? current.drivers.map((item) =>
              item.id === driver.id ? driver : item,
            )
          : [...current.drivers, driver],
      }));
      return;
    }
    await persistDriver(supabase, driver);
    await refresh();
  };

  const reset = () => {
    if (supabase) return;
    setData(snapshotLegacyTrips(demoSeed()));
    localStorage.removeItem(DATA_KEY);
  };

  const value = useMemo<Ctx>(
    () => ({
      data,
      role,
      user,
      configured: isSupabaseConfigured,
      authenticated,
      dataReady: supabase ? !loading : demoReady,
      loading,
      error,
      enterLocalAdmin,
      signIn,
      signOut,
      deleteAllBookings,
      deleteAllFleetResources,
      updateBooking,
      setTripDriver,
      addBooking,
      refresh,
      resubmitBooking,
      saveVehicle,
      verifyDemoRoute: ({pickup,destinationA,destinationB,active}) => {
        if (supabase || role !== "admin") throw new Error("Demo administrator required.");
        if (![pickup,destinationA,destinationB].every(s => routeKey(s)) || routeKey(destinationA) === routeKey(destinationB))
          throw new Error("Enter a pickup and two distinct destinations.");
        setData(current => {
          const routes = (current.verifiedRoutes ?? []).filter(r => !compatibleDestination(pickup,destinationA,destinationB,[r]));
          return {...current, verifiedRoutes: active ? [...routes, {pickup,destinationA,destinationB}] : routes};
        });
      },
      executeDemoOrder: (cmd) => {
        if (supabase || role !== "admin") throw new Error("Demo administrator required.");
        const {result, records} = demoOrderCommand(data,cmd,user,demoUsers);
        if (cmd.action !== "preview") setData(current => ({...current,transportOrders:records}));
        return result;
      },
      saveDemoPlan: (date, version, runs) => {
        if (supabase || role !== "admin") throw new Error("Demo administrator required.");
        const next = applyDemoPlan(data, date, version, runs);
        setData(next);
        return demoPlanningDay(next, date);
      },
      importDemoVehicles: (vehicles) => {
        if (supabase || role !== "admin") throw new Error("Demo administrator required.");
        setData(current => ({ ...current, vehicles: [...current.vehicles, ...vehicles] }));
      },
      saveDemoServiceProvider: (provider) => {
        if (supabase || role !== "admin") throw new Error("Demo administrator required.");
        setData(current => ({ ...current, serviceProviders: [
          ...(current.serviceProviders ?? []).filter(item => item.id !== provider.id), provider,
        ] }));
      },
      saveDriver,
      reset,
    }),
    [data, role, user, authenticated, loading, error, demoReady, supabase],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) throw new Error("useApp must be used inside AppProvider");
  return context;
};
