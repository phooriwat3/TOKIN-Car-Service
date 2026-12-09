"use client";
import { formatUsDate } from "@/lib/date-format";
import { useEffect, useState } from "react";

import { CalendarDays, Clock3, MapPin } from "lucide-react";
import {
  Field,
  Input,
  Select,
  Textarea,
  TimeMaskInput,
} from "@/components/ui";
import {
  CompanyUserField,
  type CompanyUser,
} from "@/components/company-user-field";
import type { OvertimeEmployee } from "@/lib/types";
import { overtimeDuration } from "@/lib/overtime";
import {
  OT_REQUEST_END,
  OT_REQUEST_START,
  getOtCutoffCountdown,
} from "@/lib/request-window";
import { BookingStepHeading, type BookingStep } from "@/components/public-booking-workspace";

const DEPARTMENTS = [
  "MD",
  "HR",
  "SUST",
  "FA",
  "PLN",
  "PROC",
  "PE",
  "IT",
  "EE",
  "FAC",
  "QA",
  "TA MFG",
  "SC",
  "TE",
];

export type RequesterField = "name" | "email" | "employeeId" | "department";

export type PublicOvertimeRequestFormProps = {
  requesterName: string;
  requesterEmail: string;
  employeeId: string;
  department: string;
  directorySelected: boolean;
  confirmedSelf: boolean;
  usingDate: string;
  employee: OvertimeEmployee;
  step: BookingStep;
  error: string;
  errorField?: string;
  minimumDate: string;
  onRequesterChange: (field: RequesterField, value: string) => void;
  onDirectorySelect: (person: CompanyUser) => void;
  onConfirmedSelfChange: (value: boolean) => void;
  onUsingDateChange: (value: string) => void;
  onEmployeeChange: <K extends keyof OvertimeEmployee>(
    field: K,
    value: OvertimeEmployee[K],
  ) => void;
  onShowGuidelines: () => void;
};

export function PublicOvertimeRequestForm(
  props: PublicOvertimeRequestFormProps,
) {
  const duration = overtimeDuration(
    props.employee.workStart,
    props.employee.workEnd,
  );
  const [countdown, setCountdown] = useState<ReturnType<typeof getOtCutoffCountdown> | null>(null);
  useEffect(() => {
    const updateCountdown = () => setCountdown(getOtCutoffCountdown(new Date(), "en"));
    updateCountdown();
    const timer = window.setInterval(updateCountdown, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <>
      {props.step !== 3 && (
        <div className="mb-6 grid items-center gap-x-4 gap-y-1 py-1 sm:grid-cols-[1fr_auto]">
          <div className="grid gap-1 text-sm">
            <p className="flex items-center gap-2 font-semibold text-ink">
              <Clock3 size={17} aria-hidden="true" />
              <span>Booking window: {OT_REQUEST_START}–{OT_REQUEST_END}</span>
            </p>
            {countdown && <span className="pl-[25px] text-sm text-gray-600">{countdown.formattedText}</span>}
          </div>
          <button type="button" onClick={props.onShowGuidelines} className="min-h-10 justify-self-start text-sm font-semibold text-brand-700 hover:underline">View OT transport rules</button>
        </div>
      )}
      {props.step === 1 && (
        <section aria-labelledby="employee-section-heading">
          <BookingStepHeading
            title="Employee details"
            description="Start with your company email to find and fill your employee directory record."
            id="employee-section-heading"
          />
          <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
            <div>
              <CompanyUserField
                inputId="company-email"
                invalid={props.errorField === "company-email"}
                label="Company email"
                required
                value={props.requesterEmail}
                onChange={(value) => props.onRequesterChange("email", value)}
                onSelectUser={props.onDirectorySelect}
                describedBy="company-email-help"
              />
              {props.errorField === "company-email" ? (
                <p className="mt-1.5 text-xs font-semibold text-danger">
                  {props.error}
                </p>
              ) : (
                <p
                  id="company-email-help"
                  className="mt-1.5 text-xs text-gray-500"
                >
                  Select your email from the directory to fill the fields below.
                </p>
              )}
            </div>
            <Field label="Employee name">
              <Input
                id="employee-search"
                aria-invalid={props.errorField === "employee-search" || undefined}
                required
                className={
                  props.errorField === "employee-search"
                    ? "border-danger ring-2 ring-danger/20"
                    : ""
                }
                value={props.requesterName}
                readOnly={props.directorySelected && Boolean(props.requesterName)}
                onChange={(event) =>
                  props.onRequesterChange("name", event.target.value)
                }
              />
              {props.errorField === "employee-search" && (
                <p className="mt-1.5 text-xs font-semibold text-danger">
                  {props.error}
                </p>
              )}
            </Field>
            <Field label="Employee number">
              <Input
                id="employee-number"
                aria-invalid={props.errorField === "employee-number" || undefined}
                required
                inputMode="numeric"
                maxLength={7}
                pattern="[0-9]{7}"
                className={
                  props.errorField === "employee-number"
                    ? "border-danger ring-2 ring-danger/20"
                    : ""
                }
                value={props.employeeId}
                onChange={(event) =>
                  props.onRequesterChange(
                    "employeeId",
                    event.target.value.replace(/\D/g, "").slice(0, 7),
                  )
                }
              />
              {props.errorField === "employee-number" && (
                <p className="mt-1.5 text-xs font-semibold text-danger">
                  {props.error}
                </p>
              )}
            </Field>
            <Field label="Department">
              <Select
                id="department"
                aria-invalid={props.errorField === "department" || undefined}
                required
                className={
                  props.errorField === "department"
                    ? "border-danger ring-2 ring-danger/20"
                    : ""
                }
                value={props.department}
                onChange={(event) =>
                  props.onRequesterChange("department", event.target.value)
                }
              >
                <option value="">Select department</option>
                {DEPARTMENTS.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
                {props.department && !DEPARTMENTS.includes(props.department) && (
                  <option value={props.department}>{props.department}</option>
                )}
              </Select>
              {props.errorField === "department" ? (
                <p className="mt-1.5 text-xs font-semibold text-danger">
                  {props.error}
                </p>
              ) : (
                <p className="mt-1.5 text-xs text-gray-500"></p>
              )}
            </Field>
            <div className="sm:col-span-2">
              <label
                className={`flex min-h-11 cursor-pointer items-start gap-3 border px-3.5 py-3 text-sm text-gray-700 transition-colors ${
                  props.errorField === "confirm-self"
                    ? "border-danger bg-danger-light/40 text-danger ring-2 ring-danger/20"
                    : "border-line bg-slate-50"
                }`}
              >
                <input
                  id="confirm-self"
                  aria-invalid={props.errorField === "confirm-self" || undefined}
                  type="checkbox"
                  checked={props.confirmedSelf}
                  onChange={(event) =>
                    props.onConfirmedSelfChange(event.target.checked)
                  }
                  className="mt-0.5 h-4 w-4 shrink-0 accent-brand"
                />
                <span>
                  <strong className="font-semibold text-ink">
                    I confirm that this request is for me and that I have submitted or will submit my OT in Tiger OpenSpace.
                  </strong>{" "}
                  GA verifies the OT record before vehicle dispatch.
                </span>
              </label>
              {props.errorField === "confirm-self" && (
                <p className="mt-1.5 text-xs font-semibold text-danger">
                  {props.error}
                </p>
              )}
            </div>
          </div>
        </section>
      )}
      <div hidden={props.step !== 1} className="mt-6">
        <section aria-labelledby="ot-section-heading">
          <BookingStepHeading
            title="Trip and schedule"
            description="Enter the Tiger OpenSpace OT schedule and the drop-off point for this transport request."
            id="ot-section-heading"
          />
          <div className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="OT / holiday work date" icon={<CalendarDays size={18} />}>
                  <Input
                    id="using-date"
                    aria-invalid={props.errorField === "using-date" || undefined}
                    required
                    type="date"
                    lang="en-US"
                    className={
                      props.errorField === "using-date"
                        ? "border-danger ring-2 ring-danger/20"
                        : ""
                    }
                    min={props.minimumDate}
                    value={props.usingDate}
                    onChange={(event) =>
                      props.onUsingDateChange(event.target.value)
                    }
                  />
                {props.errorField === "using-date" && (
                  <p className="mt-1.5 text-xs font-semibold text-danger">
                    {props.error}
                  </p>
                )}
              </Field>
              <Field label="OT start time">
                <TimeMaskInput
                  id="ot-start"
                  required
                  value={props.employee.workStart}
                  onChange={(value) => props.onEmployeeChange("workStart", value)}
                  quickTimes={["08:00", "17:20"]}
                />
                {props.errorField === "ot-start" && (
                  <p className="mt-1.5 text-xs font-semibold text-danger">
                    {props.error}
                  </p>
                )}
              </Field>
              <Field label="OT end time">
                <TimeMaskInput
                  id="ot-end"
                  required
                  value={props.employee.workEnd}
                  onChange={(value) => props.onEmployeeChange("workEnd", value)}
                  quickTimes={["16:45", "19:00", "20:00"]}
                />
                {props.errorField === "ot-end" && (
                  <p className="mt-1.5 text-xs font-semibold text-danger">
                    {props.error}
                  </p>
                )}
              </Field>
            </div>
            <div className="flex items-center justify-between border-y border-line bg-slate-50 px-3.5 py-3 text-sm">
              <span className="text-gray-600">Calculated OT duration</span>
              <strong className={duration ? "text-ink" : "text-danger"}>
                {duration ?? "Check the time range"}
              </strong>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Passenger mobile phone *">
                <Input
                  id="passenger-phone"
                  aria-invalid={props.errorField === "passenger-phone" || undefined}
                  required
                  type="tel"
                  className={
                    props.errorField === "passenger-phone"
                      ? "border-danger ring-2 ring-danger/20"
                      : ""
                  }
                  placeholder="e.g. 081-234-5678"
                  value={props.employee.employeePhone ?? ""}
                  onChange={(event) =>
                    props.onEmployeeChange("employeePhone", event.target.value)
                  }
                />
                {props.errorField === "passenger-phone" && (
                  <p className="mt-1.5 text-xs font-semibold text-danger">
                    {props.error}
                  </p>
                )}
              </Field>
              <Field label="Drop-off location / bus stop *" icon={<MapPin size={18} />}>
                  <Input
                    id="drop-off-location"
                    aria-invalid={props.errorField === "drop-off-location" || undefined}
                    required
                    className={
                      props.errorField === "drop-off-location"
                        ? "border-danger ring-2 ring-danger/20"
                        : ""
                    }
                    placeholder="Enter your usual bus stop or drop-off point"
                    value={props.employee.busStop}
                    onChange={(event) =>
                      props.onEmployeeChange("busStop", event.target.value)
                    }
                  />
                {props.errorField === "drop-off-location" && (
                  <p className="mt-1.5 text-xs font-semibold text-danger">
                    {props.error}
                  </p>
                )}
              </Field>
            </div>
            <details className="rounded-lg border border-line">
              <summary className="min-h-11 cursor-pointer rounded-lg px-4 py-3 text-sm font-semibold text-ink marker:text-brand-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-brand">
                Optional work description
              </summary>
              <div className="border-t border-line p-4">
                <Field label="Work description">
                  <Textarea
                    id="work-description"
                    className="min-h-24"
                    placeholder="Briefly describe the overtime or holiday work"
                    value={props.employee.workDescription}
                    onChange={(event) => props.onEmployeeChange("workDescription", event.target.value)}
                  />
                </Field>
              </div>
            </details>
          </div>
        </section>
      </div>
      {props.step === 3 && (
        <section aria-labelledby="review-heading">
          <BookingStepHeading id="review-heading" title="Review and submit" description="Check your overtime schedule and drop-off point before submitting." />
        <dl className="grid gap-x-6 gap-y-4 rounded-xl bg-canvas p-4 text-sm sm:grid-cols-2 sm:p-5">
          <Summary
            label="Employee"
            value={`${props.requesterName} (${props.employeeId})`}
          />
          <Summary label="Department" value={props.department} />
          <Summary label="Company email" value={props.requesterEmail} />
          <Summary
            label="OT / holiday work date"
            value={formatUsDate(props.usingDate)}
          />
          {props.employee.workDescription.trim() && (
            <Summary label="Work description" value={props.employee.workDescription.trim()} />
          )}
          <Summary
            label="OT time"
            value={`${props.employee.workStart}–${props.employee.workEnd}`}
          />
          <Summary
            label="OT duration"
            value={duration ?? "Invalid time range"}
          />
          <Summary label="Contact phone" value={props.employee.employeePhone || "-"} />
          <Summary label="Drop-off location" value={props.employee.busStop} />
        </dl>
        </section>
      )}
    </>
  );
}

function QuickTime({
  options,
  onSelect,
}: {
  options: string[];
  onSelect: (value: string) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2">
      <span className="mr-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-500">
        Quick time
      </span>
      {options.map((time) => (
        <button
          key={time}
          type="button"
          onClick={() => onSelect(time)}
          className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition-colors hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700"
        >
          {time}
        </button>
      ))}
    </div>
  );
}
function RadioCard({
  checked,
  title,
  description,
  onChange,
}: {
  checked: boolean;
  title: string;
  description: string;
  onChange: () => void;
}) {
  return (
    <label
      className={`flex min-h-[76px] cursor-pointer gap-3 border p-3.5 transition-colors ${checked ? "border-brand bg-brand-light/60" : "border-gray-300 bg-white hover:border-gray-400"}`}
    >
      <input
        type="radio"
        name="transportation-required"
        checked={checked}
        onChange={onChange}
        className="mt-1 h-4 w-4 shrink-0 accent-brand"
      />
      <span>
        <strong className="block text-sm font-semibold text-ink">
          {title}
        </strong>
        <span className="mt-1 block text-xs leading-5 text-gray-500">
          {description}
        </span>
      </span>
    </label>
  );
}

function Summary({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs font-medium text-gray-500">{label}</dt>
      <dd className="mt-1 break-words font-medium text-ink">{value}</dd>
    </div>
  );
}
