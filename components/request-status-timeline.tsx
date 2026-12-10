import { ArrowRight, Check, Circle, CircleX } from "lucide-react";
import type { BookingStatus, RequestType } from "@/lib/types";
import {
  requestJourneySteps,
  requestStatusPresentation,
  type RequestStatusTone,
} from "@/lib/request-status";

const toneStyles: Record<RequestStatusTone, string> = {
  active: "border-brand-200 bg-brand-50 text-brand-900",
  success: "border-emerald-200 bg-emerald-50 text-emerald-950",
  warning: "border-amber-200 bg-amber-50 text-amber-950",
  danger: "border-rose-200 bg-rose-50 text-rose-950",
  neutral: "border-slate-200 bg-slate-50 text-slate-800",
};

export function RequestStatusTimeline({
  status,
  requestType,
  nextAction,
}: {
  status: BookingStatus;
  requestType: RequestType;
  nextAction?: string;
}) {
  const presentation = requestStatusPresentation(status, requestType);
  const steps = requestJourneySteps(requestType);

  return (
    <section
      className="min-w-0 rounded-2xl border border-line bg-white px-4 py-5 sm:px-5"
      aria-labelledby="request-progress-title"
    >
      <div>
        <p className="mb-2 text-sm font-medium text-gray-600">Current status</p>
        <h2 id="request-progress-title" className={`inline-block rounded-lg border px-3 py-1.5 text-base font-bold ${toneStyles[presentation.tone]}`}>
          {presentation.label}
        </h2>
        <p className="mt-2.5 text-[15px] leading-snug text-gray-600">{presentation.summary}</p>
      </div>

      <div className="mt-4 flex items-start gap-3 rounded-xl bg-brand-50 p-3.5 text-sm leading-relaxed text-ink">
        <ArrowRight size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-brand-700" />
        <div>
          <p className="font-bold">Your next step</p>
          <p className="mt-0.5">{nextAction ?? presentation.nextAction}</p>
        </div>
      </div>

      <ol className="mt-5 grid sm:grid-cols-4" aria-label="Request progress">
        {steps.map((step, index) => {
          const complete = index < presentation.currentStep;
          const current = index === presentation.currentStep && !presentation.terminal;
          const stopped = presentation.terminal && index === presentation.currentStep;
          return (
            <li
              key={step.title}
              className="relative flex min-w-0 gap-3 pb-3.5 last:pb-0 sm:block sm:pb-0 sm:pr-3"
              aria-current={current || stopped ? "step" : undefined}
            >
              {index < steps.length - 1 && (
                <span
                  aria-hidden="true"
                  className={`absolute inset-y-0 left-[13px] w-0.5 sm:inset-y-auto sm:left-7 sm:right-0 sm:top-[13px] sm:h-0.5 sm:w-auto ${
                    complete ? "bg-success" : "bg-slate-200"
                  }`}
                />
              )}
              <span
                aria-hidden="true"
                className={`relative z-10 grid size-7 shrink-0 place-items-center rounded-full border-2 sm:mb-2 ${
                  stopped
                    ? presentation.tone === "danger" ? "border-rose-600 bg-rose-600 text-white" : "border-slate-500 bg-white text-slate-700"
                    : complete
                      ? "border-success bg-success text-white"
                      : current
                        ? "border-brand-600 bg-white text-brand-700"
                        : "border-slate-300 bg-white text-slate-300"
                }`}
              >
                {stopped ? <CircleX size={13} /> : complete ? <Check size={13} /> : <Circle size={10} fill="currentColor" />}
              </span>
              <span className="min-w-0">
                <span className={`block text-sm font-semibold ${current ? "text-brand-800" : "text-ink"}`}>
                  {step.title}
                  {complete && <span className="sr-only"> completed</span>}
                  {stopped && <span className="sr-only"> stopped</span>}
                </span>
                <span className="mt-0.5 block text-xs leading-4 text-gray-600">
                  {step.description}
                </span>
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
