import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Check, CircleAlert } from "lucide-react";
import { Button } from "@/components/ui";
import styles from "./public-booking.module.css";

export type BookingStep = 1 | 2 | 3;

export function PublicBookingWorkspace({
  title,
  tripStep,
  step,
  submitting,
  error,
  errorField,
  summary,
  children,
  onBack,
  onConfirm,
  onFocusError,
}: {
  title: string;
  tripStep: 1 | 2;
  step: BookingStep;
  submitting: boolean;
  error: string;
  errorField?: string;
  summary: ReactNode;
  children: ReactNode;
  onBack: () => void;
  onConfirm: () => void;
  onFocusError: () => void;
}) {
  const steps = tripStep === 1
    ? [{ number: 1, label: "Request details" }, { number: 3, label: "Review" }]
    : [{ number: 1, label: "Employee and approver" }, { number: 2, label: "Trip and schedule" }, { number: 3, label: "Review" }];

  return (
    <>
      <header className={`mx-auto mb-4 flex w-full flex-wrap items-end justify-between gap-x-5 gap-y-2 md:mb-5 ${step === tripStep ? "max-w-[1200px]" : "max-w-[780px]"}`}>
        <div>
          <Link href="/request" className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-brand-700 hover:underline">
            <ArrowLeft size={16} aria-hidden="true" /> All transport services
          </Link>
          <h1 className="text-[30px] font-bold leading-tight tracking-tight text-ink sm:text-[36px]">{title}</h1>
        </div>
      </header>
      <div className={`mx-auto grid w-full min-w-0 gap-6 ${step === tripStep ? "max-w-[1200px] lg:grid-cols-[minmax(0,1fr)_minmax(300px,0.48fr)] lg:gap-8" : "max-w-[780px]"}`}>
        <div className="min-w-0">
          <nav aria-label="Booking progress" className="mb-4">
            <ol className={`grid gap-1 border-b border-gray-200 pb-1 ${tripStep === 1 ? "grid-cols-2" : "grid-cols-3"}`}>
              {steps.map(({ number, label }, index) => {
                const active = step === number;
                const completed = step > number;
                return (
                  <li key={label} aria-current={active ? "step" : undefined}
                    className={`flex min-w-0 flex-col items-start gap-1.5 rounded-lg px-2 py-2 text-xs leading-tight sm:flex-row sm:items-center sm:px-3 sm:text-sm ${active ? "bg-brand-50 font-semibold text-brand-800" : "text-gray-600"}`}>
                    <span aria-hidden="true" className={`grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold ${active ? "bg-brand-600 text-white" : completed ? "bg-brand-50 text-brand-700" : "bg-canvas text-gray-600"}`}>
                      {completed ? <Check size={14} /> : index + 1}
                    </span>
                    <span>{label}{completed && <span className="sr-only"> completed</span>}</span>
                  </li>
                );
              })}
            </ol>
          </nav>
          {error && (
            <div id="validation-summary" role="alert" tabIndex={-1} className="mb-5 flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-3.5 text-sm text-danger">
              <CircleAlert size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-semibold">Check your request</p>
                <p className="mt-1">{error}</p>
                {errorField && (
                  <button type="button" onClick={onFocusError} className="mt-1 min-h-9 font-semibold underline underline-offset-2">
                    Go to field
                  </button>
                )}
              </div>
            </div>
          )}
          <div className={styles.fields}>{children}</div>
          <div className="sticky bottom-0 z-20 mt-6 flex flex-wrap items-center justify-end gap-2 border-t border-line bg-white px-0 py-3 lg:static lg:border-0">
            {step !== 1 && (
              <Button type="button" variant="secondary" className="mr-auto" onClick={onBack} disabled={submitting}>
                <ArrowLeft size={16} aria-hidden="true" /> Back
              </Button>
            )}
            {step === 3 ? (
              <Button type="button" size="lg" className="min-h-12" onClick={onConfirm} disabled={submitting}>
                {submitting ? "Submitting…" : "Submit request"}
              </Button>
            ) : (
              <Button type="submit" size="lg" className="min-h-12" disabled={submitting}>
                {step === tripStep ? "Review request" : "Continue"} <ArrowRight size={16} aria-hidden="true" />
              </Button>
            )}
          </div>
        </div>
        {step === tripStep && (
          <aside className="hidden self-start lg:sticky lg:top-5 lg:block" aria-label="Booking overview">
            {summary}
          </aside>
        )}
      </div>
    </>
  );
}

export function BookingStepHeading({
  id,
  title,
  description,
}: {
  id: string;
  title: string;
  description?: string;
}) {
  return (
    <div className="mb-4 md:mb-5">
      <h2 id={id} tabIndex={-1} className="text-[22px] font-bold leading-tight tracking-tight text-ink sm:text-2xl">{title}</h2>
      {description && <p className="mt-1.5 text-sm leading-relaxed text-gray-600 md:text-[15px]">{description}</p>}
    </div>
  );
}

