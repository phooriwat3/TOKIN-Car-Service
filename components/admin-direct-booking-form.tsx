"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useApp } from "@/components/app-provider";
import { PageHeader } from "@/components/page-header";
import { Button, Field, Input, Select, Textarea, TimeMaskInput } from "@/components/ui";
import { createClient } from "@/lib/supabase/client";
import { demoUsers } from "@/lib/mock-data";
import { getBangkokDateString } from "@/lib/date-format";
import type { Booking, OtVerificationMode, RequestType, User } from "@/lib/types";

type Employee = Pick<User, "id" | "employeeId" | "fullName" | "department" | "email">;

async function sqlRequest(path: string, options?: RequestInit) {
  const response = await fetch("/api/transport/ga/" + path, { cache: "no-store", ...options });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || Object.values(result.errors ?? {}).flat().join(" ") || result.detail || result.title || "Unable to complete request.");
  return result;
}

async function searchEmployees(sqlServer: boolean, configured: boolean, query: string): Promise<Employee[]> {
  if (sqlServer) return sqlRequest("booking-employees?q=" + encodeURIComponent(query));
  if (!configured) return demoUsers.filter(person =>
    [person.employeeId, person.fullName].some(value => value.toLowerCase().includes(query.toLowerCase())));
  const client = createClient();
  if (!client) throw new Error("Employee directory unavailable.");
  const directory = () => client.from("profiles")
    .select("id,employee_id,full_name,email,department:departments(name)")
    .eq("is_active", true).order("full_name").order("id").limit(50);
  const pattern = "%" + query.replace(/[\\%_]/g, "\\$&") + "%";
  const responses = await Promise.all(query
    ? [directory().ilike("full_name", pattern), directory().ilike("employee_id", pattern)]
    : [directory()]);
  const employees = new Map<string, Employee>();
  for (const response of responses) {
    if (response.error) throw new Error(response.error.message);
    for (const row of response.data ?? []) {
      const department = Array.isArray(row.department) ? row.department[0] : row.department;
      if (row.email && row.employee_id && department?.name) employees.set(row.id, {
        id: row.id, fullName: row.full_name, employeeId: row.employee_id, email: row.email, department: department.name,
      });
    }
  }
  return Array.from(employees.values()).sort((a, b) => a.fullName.localeCompare(b.fullName));
}

export function AdminDirectBookingForm({ sqlServer }: { sqlServer: boolean }) {
  const { addBooking, configured, refresh, data, user } = useApp();
  const router = useRouter();
  const cache = useQueryClient();
  const [type, setType] = useState<RequestType>("outside_company");
  const overtime = type === "overtime";
  const [query, setQuery] = useState("");
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [selected, setSelected] = useState<Employee[]>([]);
  const [directoryError, setDirectoryError] = useState("");
  const [usingDate, setUsingDate] = useState(getBangkokDateString());
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("10:00");
  const [pickupLocation, setPickupLocation] = useState("TOKIN Main Office");
  const [destination, setDestination] = useState("");
  const [purpose, setPurpose] = useState("");
  const [verificationMode, setVerificationMode] = useState<OtVerificationMode>("tiger_space");
  const singleEmployee = overtime && verificationMode === "tiger_space";
  const [meetingPoint, setMeetingPoint] = useState<Booking["meetingPoint"]>("front_area");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const locked = useRef(false);
  const attempt = useRef({ payload: "", key: "" });

  useEffect(() => {
    let active = true;
    setEmployees([]);
    setDirectoryError("");
    const timer = setTimeout(() => {
      void searchEmployees(sqlServer, configured, query.trim()).then(rows => {
        if (active) setEmployees(rows);
      }).catch(cause => {
        if (active) setDirectoryError(cause instanceof Error ? cause.message : "Unable to load employees.");
      });
    }, 180);
    return () => { active = false; clearTimeout(timer); };
  }, [configured, query, sqlServer]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (locked.current) return;
    setError("");
    const lead = selected[0];
    if (!lead) return setError("Select at least one employee.");
    if (singleEmployee && selected.length > 1) return setError("Tiger OpenSpace verification requires a separate booking for each employee.");
    if (endTime <= startTime) return setError("End time must be later than start time.");
    if (!destination.trim() || !purpose.trim() || !pickupLocation.trim()) return setError("Enter the route and purpose.");
    const details = { requestType: type, employeeIds: selected.map(person => person.id), usingDate, startTime, endTime,
      pickupLocation: pickupLocation.trim(), destination: destination.trim(), purpose: purpose.trim(), meetingPoint,
      verificationMode: overtime ? verificationMode : "tiger_space" };
    const payload = JSON.stringify(details);
    locked.current = true;
    setSubmitting(true);
    try {
      // Retain the command key after an ambiguous response, including a reload in this tab.
      // Store a digest so that employee identities and trip details stay out of session storage.
      const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(payload));
      const digest = Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
      const storageKey = "ga-booking:" + user.id + ":" + digest;
      if (attempt.current.payload !== payload) attempt.current = { payload, key: crypto.randomUUID() };
      try {
        const saved = sessionStorage.getItem(storageKey);
        if (saved && /^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(saved)) attempt.current.key = saved;
        sessionStorage.setItem(storageKey, attempt.current.key);
      } catch { /* The in-memory key supports retries when browser storage is disabled. */ }
      const command = { ...details, key: attempt.current.key };
      if (sqlServer) {
        await sqlRequest("bookings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(command) });
      } else if (configured) {
        const client = createClient();
        if (!client) throw new Error("Booking service unavailable.");
        const result = await client.rpc("create_ga_assisted_booking", { p_command: command });
        if (result.error) throw new Error(result.error.message);
        await refresh();
      } else {
        const approver = demoUsers.find(person => person.department === lead.department && person.role === "approver");
        if (!overtime && !approver) throw new Error("No department approver is available for this employee.");
        await addBooking({
          id: command.key, bookingNo: "CSR-" + usingDate.slice(0, 4) + "-" + String(data.bookings.length + 1).padStart(6, "0"),
          requesterId: lead.id, requesterName: lead.fullName, requesterEmail: lead.email, requesterEmployeeId: lead.employeeId,
          department: lead.department, createdById: user.id, createdByName: user.fullName, requestOrigin: "hr_direct",
          requestType: type, status: overtime ? "approved" : "pending_approval", category: overtime ? "overtime_transport" : "business_trip",
          approverId: overtime ? undefined : approver?.id, approverEmail: overtime ? undefined : approver?.email,
          approverName: overtime ? undefined : approver?.fullName,
          usingDate, startTime, endTime, pickupLocation: command.pickupLocation, destination: command.destination, purpose: command.purpose,
          numPassengers: selected.length, passengerList: selected.map(person => person.fullName), meetingPoint,
          vehicleTypePref: "any", driverRequired: true, afterHours: overtime, overtimeTransport: overtime,
          sourceSystem: "transport_portal", createdAt: new Date().toISOString(),
          ...(overtime && { otVerificationMode: verificationMode, otVerificationStatus: verificationMode === "manager_exception" ? "not_required" : "pending",
            overtimeEmployees: selected.map(person => ({ employeeId: person.employeeId, employeeName: person.fullName,
              employeeEmail: person.email, workDescription: command.purpose, workStart: startTime, workEnd: endTime,
              totalWeeklyHours: 0, transportRequired: true, busStop: command.destination })) }),
        });
      }
      await Promise.all([cache.invalidateQueries({ queryKey: ["bookings"] }), cache.invalidateQueries({ queryKey: ["ga-notifications"] })]);
      try { sessionStorage.removeItem(storageKey); } catch { /* Optional storage. */ }
      router.push("/admin/bookings");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to create booking.");
      locked.current = false;
      setSubmitting(false);
    }
  }

  return <>
    <PageHeader title="Create booking" description="Arrange a shared journey on behalf of one or more employees." />
    <form onSubmit={submit} className="max-w-4xl space-y-5">
      <fieldset disabled={submitting} className="space-y-5 rounded border border-line bg-white p-4 sm:p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Booking type"><Select value={type} onChange={event => setType(event.target.value as RequestType)}>
            <option value="outside_company">Off-site</option><option value="overtime">Overtime</option></Select></Field>
          {overtime && <Field label="HR verification"><Select value={verificationMode} onChange={event => setVerificationMode(event.target.value as OtVerificationMode)}>
            <option value="tiger_space">Verify in Tiger OpenSpace</option><option value="manager_exception">Manager exception for all selected employees</option>
          </Select></Field>}
        </div>
        <section aria-label="Employees" className="space-y-3">
          <h2 className="text-sm font-semibold">Employees</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Search by name or employee ID"><Input type="search" maxLength={100} value={query} onChange={event => setQuery(event.target.value)} /></Field>
            <Field label="Add employee"><Select value="" disabled={selected.length >= (singleEmployee ? 1 : 20)} onChange={event => {
              const person = employees.find(item => item.id === event.target.value);
              if (person) setSelected(current => [...current, person]);
            }}><option value="">Select employee</option>
              {employees.filter(person => !selected.some(item => item.id === person.id) && (!selected.length || person.department === selected[0].department))
                .map(person => <option key={person.id} value={person.id}>{person.employeeId} - {person.fullName} ({person.department})</option>)}
            </Select></Field>
          </div>
          {directoryError && <p role="alert" className="text-sm text-red-700">{directoryError}</p>}
          {selected.length > 0 && <ul className="divide-y divide-gray-100">{selected.map((person, index) =>
            <li key={person.id} className="flex items-center justify-between gap-2 py-1 text-sm">
              <span>{person.fullName} <span className="text-gray-600">· {person.employeeId}{index === 0 ? " · Requester" : ""}</span></span>
              <button type="button" className="min-h-10 px-2 text-brand-800" aria-label={"Remove " + person.fullName}
                onClick={() => setSelected(current => current.filter(item => item.id !== person.id))}>Remove</button>
            </li>)}</ul>}
          <p className="text-xs text-gray-600">{singleEmployee ? "Create a separate booking for each employee who needs Tiger OpenSpace verification." : "Select up to 20 employees from the same department who share this journey."}</p>
        </section>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Travel date"><Input required min={getBangkokDateString()} type="date" value={usingDate} onChange={event => setUsingDate(event.target.value)} /></Field>
          <Field label="Start time"><TimeMaskInput required value={startTime} onChange={setStartTime} /></Field>
          <Field label="End time"><TimeMaskInput required value={endTime} onChange={setEndTime} /></Field>
          <Field label="Pickup location"><Input required maxLength={500} value={pickupLocation} onChange={event => setPickupLocation(event.target.value)} /></Field>
          <Field label="Destination"><Input required maxLength={overtime ? 300 : 500} value={destination} onChange={event => setDestination(event.target.value)} /></Field>
          <Field label="Meeting point"><Select value={meetingPoint} onChange={event => setMeetingPoint(event.target.value as Booking["meetingPoint"])}>
            <option value="front_area">Front Area</option><option value="loading_area">Loading Area</option></Select></Field>
        </div>
        <Field label="Purpose"><Textarea required maxLength={1000} value={purpose} onChange={event => setPurpose(event.target.value)} /></Field>
        {!overtime && <p className="text-sm text-gray-600">This request requires department approval before assignment.</p>}
      </fieldset>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="flex justify-end"><Button type="submit" disabled={submitting} size="lg">{submitting ? "Creating…" : "Create booking"}</Button></div>
    </form>
  </>;
}
