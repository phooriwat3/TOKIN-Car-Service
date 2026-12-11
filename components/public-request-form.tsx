"use client";

import { departmentCode } from "@/lib/department-code";
import { formatUsDate, getBangkokDateString } from "@/lib/date-format";

const getTodayString = () => getBangkokDateString();

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CheckCircle2,
  HelpCircle,
  ShieldCheck,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  Button,
  Card,
  Field,
  Input,
  Select,
  Textarea,
  WeeklyHoursInput,
  TimeMaskInput,
} from "@/components/ui";
import { OtGuidelines } from "@/components/ot-guidelines";
import { CarServiceGuidelines } from "@/components/car-service-guidelines";
import { GoogleMapLinks } from "@/components/google-map-links";
import {
  CompanyUserField,
  type CompanyUser,
} from "@/components/company-user-field";
import type { OvertimeEmployee, RequestType } from "@/lib/types";
import { isOtRequestWindowOpen } from "@/lib/request-window";
import {
  PublicOvertimeRequestForm,
  type RequesterField,
} from "@/components/public-overtime-request-form";
import { PublicCarServiceRequestForm } from "@/components/public-car-service-request-form";
import { overtimeDuration } from "@/lib/overtime";
import { PublicFooter, PublicHeader } from "@/components/brand";
import { companyEmailHint, isCompanyEmail } from "@/lib/company-email";
import { confirmationDeliveryNextAction } from "@/lib/request-status";
import { RequestStatusTimeline } from "@/components/request-status-timeline";
import { PublicRequestLanding } from "@/components/public-request-landing";
import { DigitalTransportTicket } from "@/components/transport-booking-ui";
import { PublicBookingWorkspace, type BookingStep } from "@/components/public-booking-workspace";
import { EmployeeTripOverview } from "@/components/employee-trip-overview";

const emptyEmployee = (): OvertimeEmployee => ({
  employeeId: "",
  employeeName: "",
  employeeEmail: "",
  workDescription: "",
  workStart: "17:20",
  workEnd: "20:00",
  totalWeeklyHours: 0,
  transportRequired: true,
  busStop: "",
});



export default function PublicRequestForm({
  initialType,
  initialDate,
  sqlServerMode = false,
}: {
  initialType?: RequestType;
  initialDate: string;
  sqlServerMode?: boolean;
}) {
  const [minimumDate, setMinimumDate] = useState(initialDate);
  const [requestType, setRequestType] = useState<RequestType | null>(
    initialType ?? null,
  );
  const tripStep = requestType === "overtime" ? 1 : 2;
  const [requesterName, setRequesterName] = useState("");
  const [directorySelected, setDirectorySelected] = useState(false);
  const [confirmedSelf, setConfirmedSelf] = useState(false);
  const [requesterEmail, setRequesterEmail] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [department, setDepartment] = useState("");
  const [approverName, setApproverName] = useState("");
  const approverLookupVersion = useRef(0);
  const [approverEmail, setApproverEmail] = useState("");
  const [approverDirectorySelected, setApproverDirectorySelected] = useState(false);
  const [approverReference, setApproverReference] = useState("");
  const [sqlDepartments, setSqlDepartments] = useState<{ code: string; name: string }[]>([]);
  const [sqlApprovers, setSqlApprovers] = useState<{ reference: string; displayName: string }[]>([]);
  const [referenceError, setReferenceError] = useState("");
  const idempotencyKey = useRef<string | null>(null);
  const idempotencyPayload = useRef<string | null>(null);
  const [usingDate, setUsingDate] = useState(initialDate);
  const [startTime, setStartTime] = useState("08:00");
  const [endTime, setEndTime] = useState("17:00");
  const [pickupLocation, setPickupLocation] = useState("TOKIN Main Office");
  const [destination, setDestination] = useState("");
  const [firstDestination, setFirstDestination] = useState("");
  const [purpose, setPurpose] = useState("");
  const [meetingPoint, setMeetingPoint] = useState<
    "front_area" | "loading_area"
  >("front_area");
  const [withStaff, setWithStaff] = useState(false);
  const [passengers, setPassengers] = useState("");
  const [employees, setEmployees] = useState<OvertimeEmployee[]>([
    emptyEmployee(),
  ]);
  const [website, setWebsite] = useState("");
  const [error, setError] = useState("");
  const [errorField, setErrorField] = useState<string>();
  const [bookingFocus, setBookingFocus] = useState<{ id: string }>();
  const submitLock = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [bookingStep, setBookingStep] = useState<BookingStep>(1);
  const guidelinesRef = useRef<HTMLDialogElement>(null);
  const [success, setSuccess] = useState<{
    requestNo: string;
    requestType: RequestType;
    confirmationDeliveryStatus?: string;
    submittedAt: string;
  } | null>(null);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [requestType]);
  useEffect(() => {
    setMinimumDate(getTodayString());
  }, []);
  useEffect(() => {
    if (!sqlServerMode) return;
    const controller = new AbortController();
    fetch("/api/transport/reference/departments", { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Departments are unavailable. Please try again later.");
        return response.json();
      })
      .then((data: { code: string; name: string }[]) => setSqlDepartments(data))
      .catch((cause) => { if (!controller.signal.aborted) setReferenceError(cause instanceof Error ? cause.message : "Departments are unavailable."); });
    return () => controller.abort();
  }, [sqlServerMode]);
  useEffect(() => {
    if (!sqlServerMode) return;
    setSqlApprovers([]);
    setApproverReference("");
    setApproverName("");
    if (!department) return;
    const controller = new AbortController();
    fetch(`/api/transport/reference/departments/${encodeURIComponent(department)}/approvers`, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Approvers are unavailable for this department.");
        return response.json();
      })
      .then((data: { approvers: { reference: string; displayName: string }[] }) => { setSqlApprovers(data.approvers); setReferenceError(""); })
      .catch((cause) => { if (!controller.signal.aborted) setReferenceError(cause instanceof Error ? cause.message : "Approvers are unavailable."); });
    return () => controller.abort();
  }, [sqlServerMode, department]);
  const updateEmployee = <K extends keyof OvertimeEmployee>(
    index: number,
    key: K,
    value: OvertimeEmployee[K],
  ) =>
    setEmployees((current) =>
      current.map((item, i) =>
        i === index ? { ...item, [key]: value } : item,
      ),
    );

  const reset = () => {
    idempotencyKey.current = null;
    idempotencyPayload.current = null;
    setRequestType(null);
    setUsingDate(getTodayString());
    setDestination("");
    setFirstDestination("");
    setPurpose("");
    setPassengers("");
    setEmployees([emptyEmployee()]);
    setDirectorySelected(false);
    setConfirmedSelf(false);
    setSuccess(null);
    setBookingStep(1);
    setError("");
    setErrorField(undefined);
  };

  useLayoutEffect(() => {
    if (!bookingFocus) return;
    const target = document.getElementById(bookingFocus.id) ?? document.getElementById("validation-summary");
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "nearest", behavior: "instant" });
  }, [bookingFocus]);

  const goToStep = (target: BookingStep) => {
    setError("");
    setErrorField(undefined);
    setBookingStep(target);
    const id = target === 1 ? "employee-section-heading" : target === 2 ? "trip-section-heading" : "review-heading";
    setBookingFocus({ id });
  };

  const failValidation = (target: BookingStep, message: string, fieldId?: string) => {
    setBookingStep(target);
    setError(message);
    setErrorField(fieldId);
    setBookingFocus({ id: fieldId ?? "validation-summary" });
    return false;
  };

  const validateEmployee = () => {
    if (!requesterName.trim())
      return failValidation(
        1,
        "Select your company email from the directory.",
        "company-email",
      );
    if (!employeeId.trim())
      return failValidation(1, "Employee number is required.", "employee-number");
    if (!/^\d{7}$/.test(employeeId))
      return failValidation(
        1,
        "Employee number must contain exactly 7 digits.",
        "employee-number",
      );
    if (!requesterEmail.trim())
      return failValidation(1, "Company email is required.", "company-email");
    if (!isCompanyEmail(requesterEmail))
      return failValidation(
        1,
        `Use your company email (${companyEmailHint()}).`,
        "company-email",
      );
    if (!department.trim())
      return failValidation(1, "Department is required.", "department");

    if (requestType === "overtime") {
      if (!confirmedSelf)
        return failValidation(
        1,
          "Confirm this ride is for you and that you have submitted or will submit your OT in Tiger OpenSpace.",
          "confirm-self",
        );
    } else {
      if (sqlServerMode && !approverReference)
        return failValidation(1, "Select an approver for your department.", "approver-email");
      if (!approverName.trim())
        return failValidation(
        1,
          "Select your approver email from the directory.",
          "approver-email",
        );
      if (!sqlServerMode && !approverEmail.trim())
        return failValidation(
        1,
          "Approver company email is required.",
          "approver-email",
        );
      if (!sqlServerMode && !isCompanyEmail(approverEmail))
        return failValidation(
        1,
          `The approver must use a company email (${companyEmailHint()}).`,
          "approver-email",
        );
      if (!confirmedSelf)
        return failValidation(
        1,
          "Confirm that this request is for official business travel.",
          "confirm-self",
        );
    }
    return true;
  };

  const validateTrip = (employee: OvertimeEmployee) => {
    if (requestType === "overtime") {
      if (!isOtRequestWindowOpen())
        return failValidation(
          tripStep,
          "OT requests can be submitted only from 08:00 to 16:00.",
        );
      if (!usingDate)
        return failValidation(
          tripStep,
          "OT / holiday work date is required.",
          "using-date",
        );
      if (usingDate < getTodayString())
        return failValidation(
          tripStep,
          "OT / holiday work date cannot be in the past.",
          "using-date",
        );
      if (!employee.workStart)
        return failValidation(tripStep, "OT start time is required.", "ot-start");
      if (!employee.workEnd)
        return failValidation(tripStep, "OT end time is required.", "ot-end");
      if (!overtimeDuration(employee.workStart, employee.workEnd))
        return failValidation(
          tripStep,
          "OT end time must be after the start time.",
          "ot-end",
        );

      if (employee.transportRequired && !employee.employeePhone?.trim())
        return failValidation(
          tripStep,
          "Passenger mobile phone number is required for driver coordination.",
          "passenger-phone",
        );
      if (
        employee.transportRequired &&
        employee.employeePhone?.trim() &&
        !/^0[689]\d{8}$/.test(employee.employeePhone.replace(/[-\s]/g, ""))
      )
        return failValidation(
          tripStep,
          "Please enter a valid 10-digit Thai mobile number (e.g. 081-234-5678).",
          "passenger-phone",
        );
      if (employee.transportRequired && !employee.busStop.trim())
        return failValidation(
          tripStep,
          "Drop-off location is required when transportation is requested.",
          "drop-off-location",
        );
    } else {
      if (!usingDate)
        return failValidation(tripStep, "Using date is required.", "using-date");
      if (usingDate < getTodayString())
        return failValidation(
          tripStep,
          "Using date cannot be in the past.",
          "using-date",
        );
      if (!startTime)
        return failValidation(tripStep, "Start time is required.", "start-time");
      if (!endTime) return failValidation(tripStep, "End time is required.", "end-time");
      if (endTime <= startTime)
        return failValidation(
          tripStep,
          "End time must be after the start time.",
          "end-time",
        );
      if (!pickupLocation.trim())
        return failValidation(
          tripStep,
          "Pickup location is required.",
          "pickup-location",
        );
      if (!destination.trim() || !firstDestination.trim())
        return failValidation(tripStep, "Destination is required.", "destination");
      if (!purpose.trim())
        return failValidation(tripStep, "Purpose is required.", "purpose");
    }
    return true;
  };

  const submit = async (event?: React.FormEvent, confirmed = false) => {
    event?.preventDefault();
    if (submitting || submitLock.current || !requestType || (bookingStep === 3 && !confirmed)) return;
    setError("");
    setErrorField(undefined);
    const employee = employees[0] ?? emptyEmployee();

    if (!validateEmployee()) return;
    if (bookingStep < tripStep) {
      goToStep(tripStep);
      return;
    }
    if (!validateTrip(employee)) return;
    if (!confirmed) {
      goToStep(3);
      return;
    }

    submitLock.current = true;
    setSubmitting(true);
    try {
      const passengerList = passengers.split("\n").map((item) => item.trim()).filter(Boolean);
      if (sqlServerMode && requestType === "outside_company") {
        const body = JSON.stringify({
          requestType,
          requester: { name: requesterName, email: requesterEmail, employeeId, department, phone: employee.employeePhone?.trim() || null },
          approver: { reference: approverReference },
          usingDate, startTime, endTime, pickupLocation, destination, purpose,
          meetingPoint, withStaff,
          passengers: passengerList, overtimeEmployees: [], tigerSpaceConfirmed: false, website,
        });
        if (idempotencyPayload.current !== body) {
          idempotencyKey.current = crypto.randomUUID();
          idempotencyPayload.current = body;
        }
        const response = await fetch("/api/transport/requests", {
          method: "POST",
          headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey.current! },
          body,
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || Object.values(result.errors ?? {}).flat().join(" ") || result.detail || result.title || "Unable to submit request.");
        setSuccess({ requestNo: result.requestNo, requestType, confirmationDeliveryStatus: "queued", submittedAt: result.submittedAtUtc });
        setBookingStep(1);
        return;
      }
      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
      if (!supabaseUrl || !publishableKey)
        throw new Error("Public request service is not configured.");
      const overtimeEmployee = {
        ...employee,
        employeeId: employeeId.trim(),
        employeeName: requesterName.trim(),
        employeeEmail: requesterEmail.trim(),
        employeePhone: employee.employeePhone?.trim() || undefined,
        workDescription: employee.workDescription.trim() || "Transport Request",
      };
      const response = await fetch(
        `${supabaseUrl}/functions/v1/public-submit-request`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: publishableKey,
          },
          body: JSON.stringify({
            requestType,
            requester: {
              name: requesterName,
              email: requesterEmail,
              employeeId,
              department,
              phone: employee.employeePhone?.trim() || undefined,
            },
            approver: {
              name: approverName,
              email: approverEmail,
            },
            usingDate,
            startTime:
              requestType === "overtime"
                ? overtimeEmployee.workStart
                : startTime,
            endTime:
              requestType === "overtime" ? overtimeEmployee.workEnd : endTime,
            pickupLocation,
            destination:
              requestType === "overtime" ? employee.busStop.trim() : destination,
            purpose:
              requestType === "overtime"
                ? (employee.workDescription.trim()
                    ? `Overtime / Holiday Work: ${employee.workDescription.trim()}`
                    : "Overtime / Holiday Work"
                  ).slice(0, 2000)
                : purpose,
            meetingPoint,
            withStaff,
            passengers: requestType === "outside_company" ? passengerList : [],
            overtimeEmployees:
              requestType === "overtime" ? [overtimeEmployee] : [],
            tigerSpaceConfirmed: requestType === "overtime" && confirmedSelf,
            website,
          }),
        },
      );
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error || "Unable to submit request.");
      setSuccess({
        requestNo: result.requestNo,
        requestType,
        confirmationDeliveryStatus: result.confirmationDeliveryStatus,
        submittedAt: new Date().toISOString(),
      });
      setBookingStep(1);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Unable to submit request.",
      );
      window.setTimeout(
        () => document.getElementById("validation-summary")?.focus(),
        0,
      );
    } finally {
      submitLock.current = false;
      setSubmitting(false);
    }
  };
  if (success)
    return (
      <PublicFrame>
        <div className="mx-auto max-w-3xl">
          <div className="mb-5 flex items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3.5 text-emerald-950">
            <CheckCircle2 className="mt-0.5 shrink-0 text-success" size={21} />
            <h1 id="success-title" className="font-bold">Booking received</h1>
          </div>
          <DigitalTransportTicket
            requestNo={success.requestNo}
            serviceLabel={success.requestType === "overtime" ? "Overtime transport" : "Off-site business transport"}
            statusLabel="Awaiting your confirmation"
            origin={success.requestType === "overtime" ? "TOKIN Thailand" : pickupLocation}
            destination={success.requestType === "overtime" ? employees[0]?.busStop : destination}
            date={usingDate ? formatUsDate(usingDate) : undefined}
            time={
              success.requestType === "overtime"
                ? `${employees[0]?.workStart || ""} – ${employees[0]?.workEnd || ""}`
                : `${startTime} – ${endTime}`
            }
            footer={
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
                <Button type="button" variant="ghost" onClick={reset}>
                  Create another request
                </Button>
                <Link
                  href="/request/track"
                  className="text-center text-sm font-semibold text-brand-600 hover:text-brand-700"
                >
                  How to track this request
                </Link>
              </div>
            }
          >
            <dl className="grid gap-x-8 gap-y-4 text-sm sm:grid-cols-2">
              <Info
                label="Submitted"
                value={new Intl.DateTimeFormat("en-GB", {
                  dateStyle: "medium",
                  timeStyle: "short",
                  timeZone: "Asia/Bangkok",
                }).format(new Date(success.submittedAt))}
              />
              <Info label="Department" value={department} />
              <Info
                label="Approval route"
                value={success.requestType === "overtime" ? "HR/GA OT verification" : `${department} approver, then GA planning`}
              />
            </dl>
            <div className="mt-5 border-t border-slate-100 pt-5">
              <RequestStatusTimeline
                status="pending_requester_confirmation"
                requestType={success.requestType}
                nextAction={confirmationDeliveryNextAction(
                  success.confirmationDeliveryStatus,
                  requesterEmail,
                  success.requestNo,
                )}
              />
            </div>
          </DigitalTransportTicket>
        </div>
      </PublicFrame>
    );
  if (!requestType)
    return (
      <PublicFrame fullBleed employeeWorkspace>
        <PublicRequestLanding />
      </PublicFrame>
    );

  const overtime = requestType === "overtime";
  const overtimeEmployee = employees[0] ?? emptyEmployee();
  const serviceTitle = overtime ? "Overtime transport" : "Off-site booking";

  return (
    <PublicFrame employeeWorkspace>
      <form onSubmit={submit} noValidate>
        <PublicBookingWorkspace
          title={serviceTitle}
          tripStep={tripStep}
          onFocusError={() => errorField && setBookingFocus({ id: errorField })}
          step={bookingStep}
          submitting={submitting}
          error={error}
          errorField={errorField}
          onBack={() => goToStep(bookingStep === 3 ? tripStep : 1)}
          onConfirm={() => void submit(undefined, true)}
          summary={
            <EmployeeTripOverview
              service={serviceTitle}
              pickup={pickupLocation}
              destination={overtime ? overtimeEmployee.busStop : destination}
              date={usingDate}
              startTime={overtime ? overtimeEmployee.workStart : startTime}
              endTime={overtime ? overtimeEmployee.workEnd : endTime}
            />
          }
        >
          {requestType === "overtime" ? (
            <PublicOvertimeRequestForm
              sqlServerMode={sqlServerMode}
              requesterName={requesterName}
              requesterEmail={requesterEmail}
              employeeId={employeeId}
              department={department}
              directorySelected={directorySelected}
              confirmedSelf={confirmedSelf}
              usingDate={usingDate}
              employee={employees[0] ?? emptyEmployee()}
              step={bookingStep}
              error={error}
              errorField={errorField}
              minimumDate={minimumDate}
              onRequesterChange={(field: RequesterField, value: string) => {
                if (field === "name") {
                  setRequesterName(value);
                  setDirectorySelected(false);
                } else if (field === "email") {
                  setRequesterEmail(value);
                  setRequesterName("");
                  setEmployeeId("");
                  setDepartment("");
                  setDirectorySelected(false);
                }
                else if (field === "employeeId") setEmployeeId(value);
                else {
                  approverLookupVersion.current++;
                  setApproverReference("");
                  setDepartment(value);
                }
              }}
              onDirectorySelect={(person) => {
                setRequesterName(person.displayName);
                setRequesterEmail(person.mail);
                setEmployeeId(person.employeeId ?? "");
                setDepartment(departmentCode(person.department));
                setDirectorySelected(true);
              }}
              onConfirmedSelfChange={setConfirmedSelf}
              onUsingDateChange={setUsingDate}
              onEmployeeChange={(field, value) =>
                updateEmployee(0, field, value)
              }
              onShowGuidelines={() => guidelinesRef.current?.showModal()}
            />
          ) : (
            <PublicCarServiceRequestForm
              requesterName={requesterName}
              requesterEmail={requesterEmail}
              employeeId={employeeId}
              department={department}
              directorySelected={directorySelected}
              confirmedSelf={confirmedSelf}
              approverName={approverName}
              approverEmail={approverEmail}
              approverDirectorySelected={approverDirectorySelected}
              sqlServerMode={sqlServerMode}
              approverReference={approverReference}
              sqlDepartments={sqlDepartments}
              sqlApprovers={sqlApprovers}
              referenceError={referenceError}
              usingDate={usingDate}
              startTime={startTime}
              endTime={endTime}
              pickupLocation={pickupLocation}
              destination={destination}
              purpose={purpose}
              meetingPoint={meetingPoint}
              withStaff={withStaff}
              passengers={passengers}
              step={bookingStep}
              error={error}
              errorField={errorField}
              minimumDate={minimumDate}
              onRequesterChange={(field: RequesterField, value: string) => {
                if (field === "name") {
                  setRequesterName(value);
                  setDirectorySelected(false);
                } else if (field === "email") {
                  setRequesterEmail(value);
                  setRequesterName("");
                  setEmployeeId("");
                  setDepartment("");
                  setDirectorySelected(false);
                }
                else if (field === "employeeId") setEmployeeId(value);
                else {
                  approverLookupVersion.current++;
                  setApproverReference("");
                  setDepartment(value);
                }
              }}
              onDirectorySelect={(person) => {
                approverLookupVersion.current++;
                setApproverReference("");
                setRequesterName(person.displayName);
                setRequesterEmail(person.mail);
                setEmployeeId(person.employeeId ?? "");
                setDepartment(departmentCode(person.department));
                setDirectorySelected(true);
              }}
              onConfirmedSelfChange={setConfirmedSelf}
              onApproverChange={(field, value) => {
                if (field === "name") {
                  setApproverName(value);
                  setApproverDirectorySelected(false);
                } else {
                  approverLookupVersion.current++;
                  setApproverReference("");
                  setApproverEmail(value);
                  setApproverName("");
                  setApproverDirectorySelected(false);
                }
              }}
              onApproverDirectorySelect={async (person) => {
                const version = ++approverLookupVersion.current;
                setApproverReference("");
                setApproverName(person.displayName);
                setApproverEmail(person.mail);
                setApproverDirectorySelected(true);
                if (!sqlServerMode) return;
                try {
                  const response = await fetch("/api/transport/reference/approver-resolve", {
                    method: "POST", headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ department, email: person.mail }),
                  });
                  if (!response.ok) throw new Error("unavailable");
                  const result = await response.json();
                  if (version === approverLookupVersion.current && typeof result.reference === "string") {
                    setApproverReference(result.reference);
                    setApproverName(result.displayName);
                  }
                } catch {
                  if (version === approverLookupVersion.current) setError("Select an active approver for your department.");
                }
              }}
              onApproverReferenceChange={(reference) => {
                setApproverReference(reference);
                setApproverName(sqlApprovers.find((item) => item.reference === reference)?.displayName ?? "");
              }}
              onUsingDateChange={setUsingDate}
              onStartTimeChange={setStartTime}
              onEndTimeChange={setEndTime}
              onPickupLocationChange={setPickupLocation}
              onDestinationChange={(value, draftStops) => {
                setDestination(value);
                setFirstDestination(draftStops[0] ?? "");
              }}
              onPurposeChange={setPurpose}
              onMeetingPointChange={setMeetingPoint}
              onWithStaffChange={setWithStaff}
              onPassengersChange={setPassengers}
              onShowGuidelines={() => guidelinesRef.current?.showModal()}
            />
          )}

        </PublicBookingWorkspace>
          <div className="hidden" aria-hidden="true">
            <label>
              Website
              <input
                tabIndex={-1}
                autoComplete="off"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
              />
            </label>
          </div>
      </form>

      {/* Guidelines Modal Popup (OT & Car Service) */}
      <dialog
        ref={guidelinesRef}
        aria-label={requestType === "overtime" ? "Overtime transport rules" : "Off-site transport rules"}
        className="m-auto max-h-[90dvh] w-[calc(100%-1.5rem)] max-w-4xl overflow-hidden rounded-lg border border-slate-200 bg-white p-0 text-ink backdrop:bg-slate-900/50"
      >
        <div className="relative">
          <button
            type="button"
            onClick={() => guidelinesRef.current?.close()}
            aria-label="Close rules dialog"
            className="absolute right-2 top-2 z-20 grid size-11 place-items-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-brand"
          >
            <X size={17} aria-hidden="true" />
          </button>
          <div className="max-h-[calc(90dvh-4.5rem)] overflow-y-auto">
            {requestType === "overtime" ? <OtGuidelines /> : <CarServiceGuidelines />}
          </div>
          <div className="flex justify-end border-t border-slate-200 bg-white px-3 py-2.5 sm:px-5">
            <Button type="button" variant="secondary" size="lg" onClick={() => guidelinesRef.current?.close()}>
              I understand, continue
            </Button>
          </div>
        </div>
      </dialog>
    </PublicFrame>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs font-medium text-gray-500">{label}</dt>
      <dd className="mt-1 break-words font-medium text-ink">{value}</dd>
    </div>
  );
}
function SectionHeading({
  number,
  title,
  description,
}: {
  number: string;
  title: string;
  description: string;
}) {
  return (
    <div className="mb-4 flex items-start gap-3">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand text-xs font-bold text-white">
        {number}
      </span>
      <div>
        <h2 className="font-bold text-ink">{title}</h2>
        <p className="mt-0.5 text-xs leading-5 text-gray-500">{description}</p>
      </div>
    </div>
  );
}

function ApprovalRouteNotice({ department }: { department: string }) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-line bg-surface-2 px-4 py-3.5">
      <ShieldCheck className="mt-0.5 shrink-0 text-brand" size={19} />
      <div className="min-w-0">
        <p className="text-sm font-semibold text-ink">
          Approval is routed automatically
        </p>
        <p className="mt-0.5 text-xs leading-5 text-gray-600">
          {department
            ? `This request will be sent to the active approver(s) for ${department}.`
            : "Select a department and the system will send this request to its active approver(s)."}{" "}
          You do not need to enter a manager email.
        </p>
      </div>
    </div>
  );
}

export function PublicFrame({
  children,
  fullBleed = false,
  employeeWorkspace = false,
}: {
  children: React.ReactNode;
  fullBleed?: boolean;
  employeeWorkspace?: boolean;
}) {
  const pathname = usePathname();
  const helpHref = `/request/help?from=${encodeURIComponent(pathname || "/request")}`;

  return (
    <main className={cn("flex flex-col", fullBleed ? "min-h-dvh" : "min-h-screen", employeeWorkspace ? "bg-white" : "bg-canvas")}>
      <PublicHeader
        context="Employee transportation"
        employeeWorkspace={employeeWorkspace}
        currentPath={pathname ?? undefined}
        action={
          <Link
            href={helpHref}
            aria-label="Help & user guide"
            title="Help & user guide"
            className="grid size-11 place-items-center rounded-lg border border-line bg-white text-brand-700 transition hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            <HelpCircle size={20} aria-hidden="true" />
          </Link>
        }
      />
      <div
        className={
          fullBleed
            ? "flex min-w-0 flex-1 flex-col lg:justify-center"
            : cn("mx-auto w-full min-w-0 flex-1 px-4 py-5 sm:px-6 sm:py-7", employeeWorkspace ? "max-w-[1200px]" : "max-w-[960px]")
        }
      >
        {children}
      </div>
      <PublicFooter employeeWorkspace={employeeWorkspace} />
    </main>
  );
}
