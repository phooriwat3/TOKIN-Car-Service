"use client";

import { formatUsDate } from "@/lib/date-format";
import { CalendarDays, MapPin, Car } from "lucide-react";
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
import { GoogleMapLinks } from "@/components/google-map-links";
import { MultiStopDestinationField } from "@/components/multi-stop-destination-field";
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
export type ApproverField = "name" | "email";

export type PublicCarServiceRequestFormProps = {
  requesterName: string;
  requesterEmail: string;
  employeeId: string;
  department: string;
  directorySelected: boolean;
  confirmedSelf: boolean;
  approverName: string;
  approverEmail: string;
  approverDirectorySelected: boolean;
  sqlServerMode?: boolean;
  approverReference?: string;
  sqlDepartments?: { code: string; name: string }[];
  sqlApprovers?: { reference: string; displayName: string }[];
  referenceError?: string;
  usingDate: string;
  startTime: string;
  endTime: string;
  pickupLocation: string;
  destination: string;
  purpose: string;
  meetingPoint: "front_area" | "loading_area";
  withStaff: boolean;
  passengers: string;
  step: BookingStep;
  error: string;
  errorField?: string;
  minimumDate: string;
  onRequesterChange: (field: RequesterField, value: string) => void;
  onDirectorySelect: (person: CompanyUser) => void;
  onConfirmedSelfChange: (value: boolean) => void;
  onApproverChange: (field: ApproverField, value: string) => void;
  onApproverDirectorySelect: (person: CompanyUser) => void;
  onApproverReferenceChange?: (reference: string) => void;
  onUsingDateChange: (value: string) => void;
  onStartTimeChange: (value: string) => void;
  onEndTimeChange: (value: string) => void;
  onPickupLocationChange: (value: string) => void;
  onDestinationChange: (value: string, draftStops: string[]) => void;
  onPurposeChange: (value: string) => void;
  onMeetingPointChange: (value: "front_area" | "loading_area") => void;
  onWithStaffChange: (value: boolean) => void;
  onPassengersChange: (value: string) => void;
  onShowGuidelines?: () => void;
};

export function PublicCarServiceRequestForm(
  props: PublicCarServiceRequestFormProps,
) {
  return (
    <>
      {props.step !== 3 && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-1">
          <p className="flex items-center gap-2 text-sm font-medium text-ink"><Car size={17} className="text-brand-700" aria-hidden="true" /> Department approval required</p>
          {props.onShowGuidelines && <button type="button" onClick={props.onShowGuidelines} className="min-h-10 text-sm font-semibold text-brand-700 hover:underline">View transport rules</button>}
        </div>
      )}
      {props.step === 1 && (
        <section aria-labelledby="employee-section-heading">
          <BookingStepHeading
            title="Employee and approver"
            description={props.sqlServerMode
              ? "Enter your employee details, then choose your department approver."
              : "Choose your employee record and department approver."}
            id="employee-section-heading"
          />
          <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
            <div>
              {props.sqlServerMode ? (
                <Field label="Company email">
                  <Input
                    id="company-email"
                    aria-invalid={props.errorField === "company-email" || undefined}
                    type="email"
                    required
                    value={props.requesterEmail}
                    onChange={(event) => props.onRequesterChange("email", event.target.value)}
                  />
                </Field>
              ) : (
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
              )}
              {props.errorField === "company-email" ? (
                <p className="mt-1.5 text-xs font-semibold text-danger">
                  {props.error}
                </p>
              ) : (
                <p
                  id="company-email-help"
                  className="mt-1.5 text-xs text-gray-500"
                >
                  {props.sqlServerMode
                    ? "Enter your company email and employee details below."
                    : "Select your email from the directory to fill the fields below."}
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
                className={
                  props.errorField === "employee-number"
                    ? "border-danger ring-2 ring-danger/20"
                    : ""
                }
                value={props.employeeId}
                onChange={(event) => {
                  const val = event.target.value.replace(/\D/g, "").slice(0, 7);
                  props.onRequesterChange("employeeId", val);
                }}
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
                <option value="">Select Dept</option>
                {(props.sqlServerMode ? (props.sqlDepartments ?? []).map((item) => item.code) : DEPARTMENTS).map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
                {!props.sqlServerMode && props.department && !DEPARTMENTS.includes(props.department) && (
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
            {/* Approver Selection Sub-section */}
            <div className="sm:col-span-2 border-t border-line pt-4 mt-1">
              <p className="mb-3 text-sm font-semibold text-ink">
                Department approver (Chief / Supervisor / Sect.Manager /
                Dept.Manager)
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                {props.sqlServerMode ? (
                  <div className="sm:col-span-2">
                    <Field label="Approver">
                      <Select id="approver-search" required value={props.approverReference ?? ""}
                        onChange={(event) => props.onApproverReferenceChange?.(event.target.value)}>
                        <option value="">Select approver</option>
                        {(props.sqlApprovers ?? []).map((item) => (
                          <option key={item.reference} value={item.reference}>{item.displayName}</option>
                        ))}
                      </Select>
                    </Field>
                    {props.referenceError && <p role="alert" className="mt-1.5 text-xs text-danger">{props.referenceError}</p>}
                    {props.errorField === "approver-search" && <p className="mt-1.5 text-xs text-danger">{props.error}</p>}
                  </div>
                ) : <>
                <div>
                  <CompanyUserField
                    inputId="approver-search"
                    invalid={props.errorField === "approver-search"}
                    label="Approver name"
                    required
                    value={props.approverName}
                    onChange={(value) => props.onApproverChange("name", value)}
                    onSelectUser={props.onApproverDirectorySelect}
                    describedBy="approver-search-help"
                  />
                  {props.errorField === "approver-search" ? (
                    <p className="mt-1.5 text-xs font-semibold text-danger">
                      {props.error}
                    </p>
                  ) : (
                    <p
                      id="approver-search-help"
                      className="mt-1.5 text-xs text-gray-500"
                    >
                      Select approver from directory to auto-fill their company
                      email.
                    </p>
                  )}
                </div>
                <Field label="Approver email">
                  <Input
                    id="approver-email"
                    aria-invalid={props.errorField === "approver-email" || undefined}
                    required
                    type="email"
                    className={
                      props.errorField === "approver-email"
                        ? "border-danger ring-2 ring-danger/20"
                        : ""
                    }
                    value={props.approverEmail}
                    readOnly={
                      props.approverDirectorySelected &&
                      Boolean(props.approverEmail)
                    }
                    onChange={(event) =>
                      props.onApproverChange("email", event.target.value)
                    }
                  />
                  {props.errorField === "approver-email" && (
                    <p className="mt-1.5 text-xs font-semibold text-danger">
                      {props.error}
                    </p>
                  )}
                </Field>
                </>}
              </div>
            </div>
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
                    I confirm that this request is for official business travel.
                  </strong>{" "}
                  The employee information above will be used for approval and
                  transportation notifications.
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
      <div hidden={props.step !== 2}>
        <section aria-labelledby="trip-section-heading">
          <BookingStepHeading
            title="Trip and schedule"
            description="Provide the date, schedule, pickup, destination, and purpose for this trip."
            id="trip-section-heading"
          />
          <div className="space-y-5">
            <div className="grid min-w-0 gap-x-5 gap-y-4 sm:grid-cols-2">
              <div className="min-w-0 sm:col-span-2">
              <Field label="Travel date" icon={<CalendarDays size={18} />}>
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
              </div>
              <Field label="Start time">
                <TimeMaskInput
                  id="start-time"
                  required
                  value={props.startTime}
                  onChange={props.onStartTimeChange}
                />
                {props.errorField === "start-time" && (
                  <p className="mt-1.5 text-xs font-semibold text-danger">
                    {props.error}
                  </p>
                )}
              </Field>
              <Field label="End time">
                <TimeMaskInput
                  id="end-time"
                  required
                  value={props.endTime}
                  onChange={props.onEndTimeChange}
                />
                {props.errorField === "end-time" && (
                  <p className="mt-1.5 text-xs font-semibold text-danger">
                    {props.error}
                  </p>
                )}
              </Field>
              <div className="min-w-0 sm:col-span-2">
              <Field label="Pickup location" icon={<MapPin size={18} />}>
                  <Input
                    id="pickup-location"
                    aria-invalid={props.errorField === "pickup-location" || undefined}
                    required
                    placeholder="e.g. Tokin factory / Main office"
                    value={props.pickupLocation}
                    onChange={(e) => props.onPickupLocationChange(e.target.value)}
                  />
              </Field>
              </div>
              <div className="min-w-0 sm:col-span-2">
                <MultiStopDestinationField
                  guided
                  error={props.errorField === "destination" ? props.error : undefined}
                value={props.destination}
                onChange={props.onDestinationChange}
              />
              </div>
            </div>
            <div>
              <Field label="Purpose / work summary">
                <Textarea
                  id="purpose"
                  aria-invalid={props.errorField === "purpose" || undefined}
                  required
                  className="min-h-24"
                  placeholder="Describe the purpose of this business trip (e.g., Client meeting, On-site service, Document delivery)"
                  value={props.purpose}
                  onChange={(e) => props.onPurposeChange(e.target.value)}
                />
              </Field>
            </div>
            {props.destination.trim() && (
              <div>
                <GoogleMapLinks
                  origin={props.pickupLocation}
                  destination={props.destination}
                />
              </div>
            )}
            <details className="border-t border-gray-200">
              <summary className="min-h-11 cursor-pointer rounded-lg px-4 py-3 text-sm font-semibold text-ink marker:text-brand-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-brand">
                Additional trip options
                {props.meetingPoint === "loading_area" && <span className="ml-2 text-xs font-medium text-brand-700">Loading area</span>}
                {props.withStaff && <span className="ml-2 text-xs font-medium text-brand-700">GA staff included</span>}
              </summary>
              <div className="grid gap-4 border-t border-line p-4 sm:grid-cols-2">
                <Field label="Meeting point">
                  <Select
                    id="meeting-point"
                    value={props.meetingPoint}
                    onChange={(event) => props.onMeetingPointChange(event.target.value as "front_area" | "loading_area")}
                  >
                    <option value="front_area">Front area</option>
                    <option value="loading_area">Loading area</option>
                  </Select>
                </Field>
                <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-semibold text-ink sm:self-center">
                  <input
                    type="checkbox"
                    checked={props.withStaff}
                    onChange={(event) => props.onWithStaffChange(event.target.checked)}
                    className="h-4 w-4 shrink-0 accent-brand"
                  />
                  Travel with GA staff
                </label>
              </div>
            </details>
          </div>
        </section>
      </div>
      {props.step === 3 && (
        <section aria-labelledby="review-heading">
          <BookingStepHeading
            id="review-heading"
            title="Review and submit"
            description="After you confirm the request, your approver will receive it in Microsoft Teams."
          />
        <dl className="grid gap-x-6 gap-y-4 rounded-xl bg-canvas p-4 text-sm sm:grid-cols-2 sm:p-5">
          <Summary
            label="Requester"
            value={`${props.requesterName} (${props.employeeId})`}
          />
          <Summary label="Department" value={props.department} />
          <Summary label="Company email" value={props.requesterEmail} />
          <Summary
            label="Approver"
            value={props.sqlServerMode ? props.approverName : `${props.approverName} (${props.approverEmail})`}
          />
          <Summary label="Using date" value={formatUsDate(props.usingDate)} />
          <Summary
            label="Trip schedule"
            value={`${props.startTime} – ${props.endTime}`}
          />
          <Summary label="Pickup location" value={props.pickupLocation} />
          <Summary label="Destination" value={props.destination} />
          <Summary
            label="Meeting point"
            value={
              props.meetingPoint === "loading_area"
                ? "Loading area"
                : "Front area"
            }
          />
          <Summary
            label="Purpose / Work summary"
            value={props.purpose.trim() || "Not provided"}
          />
           {props.withStaff && <Summary label="Travel with GA staff" value="Yes" />}
        </dl>
        </section>
      )}
    </>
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
