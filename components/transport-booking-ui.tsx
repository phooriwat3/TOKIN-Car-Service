import type { ReactNode } from "react";
import { ArrowRight, Check, TicketCheck } from "lucide-react";
import { cn } from "@/lib/utils";

type JourneyStep = {
  label: string;
  complete?: boolean;
};

export function TransportBookingHero({
  title,
  description,
  serviceLabel,
  action,
}: {
  title: string;
  description: string;
  serviceLabel: string;
  action?: ReactNode;
}) {
  return (
    <header className="flex min-w-0 flex-col items-start gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <p className="text-xs font-semibold text-brand-700">{serviceLabel}</p>
        <h1 className="mt-1 break-words text-2xl font-bold leading-tight tracking-tight text-ink sm:text-[30px]">{title}</h1>
        <p className="mt-1.5 max-w-2xl text-sm leading-5 text-slate-600">{description}</p>
      </div>
      {action && <div className="flex flex-wrap gap-2 sm:shrink-0">{action}</div>}
    </header>
  );
}

export function BookingJourney({
  steps,
  activeStep,
}: {
  steps: JourneyStep[];
  activeStep: number;
}) {
  return (
    <nav
      aria-label="Request progress"
      className="overflow-hidden rounded-lg border border-slate-200 bg-white px-3 py-3 sm:px-5"
    >
      <ol className="grid grid-cols-3">
        {steps.map((step, index) => {
          const number = index + 1;
          const active = number === activeStep;
          const complete = number < activeStep || Boolean(step.complete);
          return (
            <li
              key={step.label}
              aria-current={active ? "step" : undefined}
              className="flex min-w-0 flex-col items-center px-1 text-center sm:flex-row sm:text-left"
            >
              <span
                className={cn(
                  "grid h-7 w-7 shrink-0 place-items-center rounded-full border text-xs font-bold",
                  active
                    ? "border-brand-600 bg-brand-600 text-white"
                    : complete
                      ? "border-brand-200 bg-brand-50 text-brand-700"
                      : "border-slate-300 bg-white text-slate-500",
                )}
              >
                {complete && !active ? <Check size={13} /> : number}
              </span>
              <span
                className={cn(
                  "mt-1.5 min-w-0 px-1 text-[11px] leading-4 sm:ml-2 sm:mt-0 sm:text-xs",
                  active ? "font-bold text-slate-900" : "text-slate-500",
                )}
              >
                {step.label}
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export function DigitalTransportTicket({
  requestNo,
  serviceLabel,
  statusLabel,
  origin,
  destination,
  date,
  time,
  children,
  footer,
}: {
  requestNo: string;
  serviceLabel: string;
  statusLabel: string;
  origin?: string;
  destination?: string;
  date?: string;
  time?: string;
  children?: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <section className="relative overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="flex flex-col gap-3 border-b border-slate-200 px-4 py-4 text-ink sm:flex-row sm:items-center sm:justify-between sm:px-7">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700">
            <TicketCheck size={21} aria-hidden="true" />
          </span>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.15em] text-slate-600">
              {serviceLabel}
            </p>
            <h1 className="mt-0.5 text-xl font-bold tracking-tight">
              {requestNo}
            </h1>
          </div>
        </div>
        <span className="inline-flex w-fit items-center rounded-full border border-brand-200 bg-brand-50 px-3 py-1.5 text-xs font-bold text-brand-800">
          {statusLabel}
        </span>
      </div>

      {(origin || destination || date || time) && (
        <div className="border-b border-slate-200 px-5 py-5 sm:px-7">
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto] sm:items-center">
            <TicketPlace label="From" value={origin || "TOKIN Thailand"} />
            <ArrowRight className="hidden text-brand-400 sm:block" size={20} aria-hidden="true" />
            <TicketPlace label="To" value={destination || "Pending destination"} />
            {(date || time) && (
              <div className="grid grid-cols-2 gap-4 border-t border-slate-100 pt-4 sm:grid-cols-1 sm:border-l sm:border-t-0 sm:pl-6 sm:pt-0">
                {date && <TicketPlace label="Date" value={date} compact />}
                {time && <TicketPlace label="Time" value={time} compact />}
              </div>
            )}
          </div>
        </div>
      )}

      {children && <div className="px-5 py-5 sm:px-7">{children}</div>}
      {footer && (
        <div className="border-t border-slate-200 bg-slate-50 px-5 py-4 sm:px-7">
          {footer}
        </div>
      )}
    </section>
  );
}

function TicketPlace({
  label,
  value,
  compact = false,
}: {
  label: string;
  value: string;
  compact?: boolean;
}) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500">
        {label}
      </p>
      <p
        className={cn(
          "mt-1 break-words font-bold text-slate-900",
          compact ? "text-sm" : "text-base sm:text-lg",
        )}
      >
        {value}
      </p>
    </div>
  );
}
