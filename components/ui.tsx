"use client";

import React from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { Clock, TrendingDown, TrendingUp } from "lucide-react";
import { cn } from "@/lib/utils";
import styles from "./floating-field.module.css";

const buttonFocusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2";

/* ─── Button ─── */
export const Button = React.forwardRef<
  HTMLButtonElement,
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: "primary" | "secondary" | "danger" | "ghost" | "outline";
    size?: "sm" | "md" | "lg";
  }
>(({ className, variant = "primary", size = "md", ...p }, ref) => {
  return (
    <button
      ref={ref}
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-lg font-semibold transition-colors duration-150 disabled:cursor-not-allowed disabled:border-line disabled:bg-surface-3 disabled:text-gray-500 select-none",
        buttonFocusRing,
        size === "sm" && "h-9 px-3 text-xs",
        size === "md" && "h-10 px-4 text-sm",
        size === "lg" && "h-11 px-5 text-sm",
        variant === "primary" &&
          "bg-brand-600 text-white hover:bg-brand-700 active:bg-brand-800",
        variant === "secondary" &&
          "border border-line-2 bg-white text-ink hover:border-gray-400 hover:bg-surface-2",
        variant === "outline" &&
          "border border-brand-600 text-brand-700 hover:bg-brand-50",
        variant === "danger" &&
          "bg-danger text-white hover:bg-red-800",
        variant === "ghost" &&
          "text-slate-600 hover:bg-slate-100 hover:text-ink",
        className,
      )}
      {...p}
    />
  );
});
Button.displayName = "Button";

/* ─── Card ─── */
export const Card = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...p }, ref) => (
  <div
    ref={ref}
    className={cn(
      "rounded-lg border border-line bg-white transition-colors duration-150",
      className,
    )}
    {...p}
  />
));
Card.displayName = "Card";

export const CardHover = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...p }, ref) => (
  <div
    ref={ref}
    className={cn(
      "rounded-xl border border-line bg-white shadow-card transition-colors duration-200 hover:border-brand-400",
      className,
    )}
    {...p}
  />
));
CardHover.displayName = "CardHover";

type FieldContextValue = {
  label: React.ReactNode;
  icon?: React.ReactNode;
  errorId?: string;
  compact?: boolean;
};

const FieldContext = React.createContext<FieldContextValue | null>(null);

function useFieldControl(props: { id?: string; "aria-describedby"?: string; "aria-invalid"?: React.AriaAttributes["aria-invalid"] }) {
  const field = React.useContext(FieldContext);
  const generatedId = React.useId();
  const id = props.id ?? (field ? generatedId : undefined);
  return {
    field,
    id,
    describedBy: [props["aria-describedby"], field?.errorId].filter(Boolean).join(" ") || undefined,
    invalid: props["aria-invalid"] ?? (field?.errorId ? true : undefined),
  };
}

function FloatingControl({ field, id, children }: { field: FieldContextValue | null; id?: string; children: React.ReactNode }) {
  if (!field) return children;
  return (
    <div className={cn(styles.frame, field.icon && styles.withIcon, field.compact && styles.compact)}>
      {children}
      <label htmlFor={id} className={styles.label}><span>{field.label}</span></label>
      {field.icon && <span aria-hidden="true" className={styles.icon}>{field.icon}</span>}
    </div>
  );
}

const controlStyles = "h-11 w-full rounded-md border border-line-control bg-white px-3.5 text-sm text-ink outline-none transition-colors duration-150 focus:border-brand-600 focus:ring-1 focus:ring-brand-600 aria-invalid:border-danger disabled:cursor-not-allowed disabled:border-line-2 disabled:bg-surface-2 disabled:text-gray-500";

/* ─── Input ─── */
export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, placeholder, onInput, ...p }, ref) => {
  const { field, id, describedBy, invalid } = useFieldControl(p);
  const nativeDateOrTime = ["date", "datetime-local", "month", "time", "week"].includes(p.type ?? "");

  return (
    <FloatingControl field={field} id={id}>
      <input
        {...p}
        ref={ref}
        id={id}
        aria-describedby={describedBy}
        aria-invalid={invalid}
        placeholder={placeholder ?? (field && !nativeDateOrTime ? " " : undefined)}
        data-empty-date={field && nativeDateOrTime && String(p.value ?? p.defaultValue ?? "") === "" ? "" : undefined}
        onInput={(event) => {
          if (field && nativeDateOrTime && p.value === undefined) {
            event.currentTarget.toggleAttribute("data-empty-date", event.currentTarget.value === "");
          }
          onInput?.(event);
        }}
        className={cn(field ? styles.control : controlStyles, !field && "placeholder:text-gray-500", className)}
      />
    </FloatingControl>
  );
});
Input.displayName = "Input";

/* ─── Select ─── */
export const Select = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement>
>(({ className, ...p }, ref) => {
  const { field, id, describedBy, invalid } = useFieldControl(p);
  return (
    <FloatingControl field={field} id={id}>
      <select {...p} ref={ref} id={id} aria-describedby={describedBy} aria-invalid={invalid}
        className={cn(field ? styles.control : controlStyles, className)} />
    </FloatingControl>
  );
});
Select.displayName = "Select";

/* ─── Textarea ─── */
export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, placeholder, ...p }, ref) => {
  const { field, id, describedBy, invalid } = useFieldControl(p);
  return (
    <FloatingControl field={field} id={id}>
      <textarea {...p} ref={ref} id={id} aria-describedby={describedBy} aria-invalid={invalid}
        placeholder={placeholder ?? (field ? " " : undefined)}
        className={cn(field ? styles.control : `${controlStyles} h-auto min-h-28 py-3 leading-6 placeholder:text-gray-500`, className)} />
    </FloatingControl>
  );
});
Textarea.displayName = "Textarea";

/* ─── Field ─── */
export function DualLabel({ en, th }: { en: string; th: string }) {
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-1.5">
      <span className="font-semibold text-slate-800">{en}</span>
      <span className="text-[12px] font-normal text-slate-500">({th})</span>
    </span>
  );
}
export function Field({
  label,
  error,
  children,
  icon,
  compact,
  className,
}: {
  label: React.ReactNode;
  error?: string;
  children: React.ReactNode;
  icon?: React.ReactNode;
  compact?: boolean;
  className?: string;
}) {
  const id = React.useId();
  const errorId = error ? id : undefined;
  return (
    <FieldContext.Provider value={{ label, icon, errorId, compact }}>
      <div className={cn("min-w-0", className)}>
        {children}
        {error && <p id={errorId} className="mt-1.5 text-xs text-danger">{error}</p>}
      </div>
    </FieldContext.Provider>
  );
}

/* ─── Badge ─── */
const badgeVariants: Record<string, string> = {
  pending_requester_confirmation: "bg-amber-50 text-amber-900 border-amber-200",
  completed: "bg-emerald-50 text-emerald-700 border-emerald-200/70",
  rejected: "bg-red-50 text-red-700 border-red-200/70",
  cancelled: "bg-slate-100 text-slate-600 border-slate-200/70",
  pending_approval: "bg-amber-50 text-amber-900 border-amber-200",
  pending_ot_verification: "bg-amber-50 text-amber-900 border-amber-200",
  changes_requested: "bg-amber-50 text-amber-900 border-amber-200",
  approved: "bg-emerald-50 text-emerald-800 border-emerald-200",
  assigned: "bg-surface-2 text-ink border-line",
  scheduled: "bg-surface-2 text-ink border-line",
  in_progress: "bg-brand-50 text-brand-800 border-brand-200",
};

const badgeDotColors: Record<string, string> = {
  pending_requester_confirmation: "bg-warning",
  completed: "bg-emerald-500",
  rejected: "bg-red-500",
  cancelled: "bg-slate-400",
  pending_approval: "bg-warning",
  pending_ot_verification: "bg-warning",
  changes_requested: "bg-warning",
  approved: "bg-success",
  assigned: "bg-gray-500",
  scheduled: "bg-gray-500",
  in_progress: "bg-brand-600",
};

export function Badge({
  children,
  status,
}: {
  children: React.ReactNode;
  status?: string;
}) {
  const cls =
    (status && badgeVariants[status]) ||
    "bg-slate-100 text-slate-600 border-slate-200/70";
  const dotColor = (status && badgeDotColors[status]) || "bg-slate-400";

  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium leading-tight",
        cls,
      )}
    >
      <span
        className={cn(
          "h-1.5 w-1.5 shrink-0 rounded-full",
          dotColor,
        )}
        aria-hidden="true"
      />
      {children}
    </span>
  );
}

/* ─── Section Label ─── */
export function SectionLabel({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <p
      className={cn(
        "text-xs font-semibold tracking-wide text-gray-600",
        className,
      )}
    >
      {children}
    </p>
  );
}

/* ─── Stat (KPI metric card) ─── */
export type StatTone = "blue" | "amber" | "green" | "violet" | "red";

export function Stat({
  label,
  value,
  href,
  className,
}: {
  label: string;
  value: number | string;
  icon?: React.ReactNode;
  tone?: StatTone;
  trend?: { value: number; label: string };
  href?: string;
  className?: string;
}) {
  const card = (
    <div
      className={cn(
        "rounded-xl border border-line bg-white p-5 pt-6 transition-colors duration-150",
        href && "hover:border-slate-300 hover:shadow-sm cursor-pointer",
        className,
      )}
    >
      <p className="text-xs font-semibold text-slate-500">{label}</p>
      <p className="mt-2.5 text-3xl font-bold font-sans tracking-tight text-slate-900 tabular-nums sm:text-[32px]">
        {value}
      </p>
    </div>
  );

  if (href) {
    return (
      <Link
        href={href}
        className="block rounded-xl focus-visible:outline-2 focus-visible:outline-brand-600"
      >
        {card}
      </Link>
    );
  }

  return card;
}

/* ─── Empty State ─── */
export function Empty({ title, body }: { title: string; body: string }) {
  return (
    <div className="py-16 text-center">
      <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-lg bg-brand-50 p-4">
        <svg
          className="text-brand-400"
          width="22"
          height="22"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          viewBox="0 0 24 24"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"
          />
        </svg>
      </div>
      <p className="text-base font-semibold text-slate-800">{title}</p>
      <p className="mt-1 text-sm text-slate-500">{body}</p>
    </div>
  );
}

/* ─── Weekly Hours Input – left-to-right positional masked entry (Max 60.00) ─── */
/*
 * Positions:  [0][1].[2][3]  →  display "XX.XX"
 * Pressing a digit fills the current position then advances cursor.
 * Example:  3 → "30.00"  then  4 → "34.00"  then  6 → "34.60"  then  7 → "34.67"
 * Focus resets cursor to position 0 so user can re-enter the value.
 * Backspace moves cursor back one position and clears it.
 */
export function WeeklyHoursInput({
  value,
  id,
  onChange,
  disabled,
  required,
  className,
}: {
  value: number;
  id?: string;
  onChange: (val: number) => void;
  disabled?: boolean;
  required?: boolean;
  className?: string;
}) {
  type Digits = [number, number, number, number];

  const valueToDigits = (v: number): Digits => {
    const h = Math.min(
      6000,
      Math.max(0, Math.round((Number.isFinite(v) ? v : 0) * 100)),
    );
    return [
      Math.floor(h / 1000),
      Math.floor(h / 100) % 10,
      Math.floor(h / 10) % 10,
      h % 10,
    ];
  };
  const digitsToH = (d: Digits) => d[0] * 1000 + d[1] * 100 + d[2] * 10 + d[3];

  const [digits, setDigits] = React.useState<Digits>(() =>
    valueToDigits(value),
  );
  // cursor = which position will be filled next (0-3); 4 = "full / not editing"
  const [cursor, setCursor] = React.useState(4);
  const lastExternal = React.useRef(value);

  // Sync when parent resets value externally (e.g. form reset)
  React.useEffect(() => {
    if (lastExternal.current !== value) {
      lastExternal.current = value;
      setDigits(valueToDigits(value));
      setCursor(4);
    }
  }, [value]);

  const commit = (d: Digits, newCursor: number) => {
    const h = digitsToH(d);
    setDigits(d);
    setCursor(newCursor);
    lastExternal.current = h / 100;
    onChange(h / 100);
  };

  const handleFocus = () => {
    // Reset cursor to start so user overwrites from position 0
    setCursor(0);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;

    if (/^[0-9]$/.test(e.key)) {
      e.preventDefault();
      if (cursor >= 4) return; // already full — Tab out & back to re-enter
      const digit = parseInt(e.key, 10);
      const d = [...digits] as Digits;

      if (cursor === 0 && digit === 6) {
        // Special case: first digit is 6 → auto-fill rest with 0 = exactly 60.00
        commit([6, 0, 0, 0], 4);
        return;
      }

      d[cursor] = digit;
      const h = digitsToH(d);
      if (h > 6000) return; // would exceed 60.00 — reject
      commit(d, Math.min(4, cursor + 1));
    } else if (e.key === "Backspace" || e.key === "Delete") {
      e.preventDefault();
      // Special case: locked at 60.00 → one backspace wipes everything back to 00.00
      if (digitsToH(digits) === 6000) {
        commit([0, 0, 0, 0], 0);
        return;
      }
      if (cursor === 0) return;
      const newCursor = cursor - 1;
      const d = [...digits] as Digits;
      d[newCursor] = 0;
      commit(d, newCursor);
    }
    // Tab / Shift+Tab / arrows bubble naturally
  };

  const h = digitsToH(digits);
  const display = `${digits[0]}${digits[1]}.${digits[2]}${digits[3]}`;
  const isMax = h >= 6000; // exactly 60.00 → red border
  const isWarning = h >= 5500 && h < 6000; // approaching limit → amber

  return (
    <div className={cn("relative [--field-end:48px]", className)} style={isMax
      ? { "--field-border": "var(--danger)", "--field-surface": "var(--danger-light)", "--field-text": "var(--danger)" } as React.CSSProperties
      : isWarning
        ? { "--field-border": "var(--accent-500)", "--field-surface": "var(--warning-light)", "--field-text": "var(--accent-600)" } as React.CSSProperties
        : undefined}>
      {/* Hidden number for native required validation */}
      {required && (
        <input
          type="number"
          aria-hidden="true"
          tabIndex={-1}
          className="sr-only"
          value={h === 0 ? "" : h}
          required
          onChange={() => {}}
        />
      )}
      <Input
        id={id}
        type="text"
        inputMode="numeric"
        readOnly
        value={display}
        disabled={disabled}
        aria-label="Total weekly hours (XX.XX)"
        onFocus={handleFocus}
        onKeyDown={handleKeyDown}
        onChange={() => {}}
        className={cn(
          "h-10 w-full rounded-lg border border-line bg-white px-3 pr-12 text-sm text-ink",
          "outline-none transition-all duration-150 tabular-nums cursor-text select-none",
          "focus:border-brand focus:ring-[3px] focus:ring-brand/10",
          "disabled:cursor-not-allowed disabled:bg-gray-50 disabled:text-gray-400",
          isMax &&
            "border-red-400 bg-red-50 text-red-700 focus:border-red-500 focus:ring-red-500/15",
          isWarning &&
            "border-amber-400 bg-amber-50 text-amber-800 focus:border-amber-500 focus:ring-amber-500/15",
        )}
      />
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute bottom-0 right-3 top-[7px] flex items-center text-xs font-medium",
          isMax
            ? "text-red-400"
            : isWarning
              ? "text-amber-500"
              : "text-gray-400",
        )}
      >
        hrs
      </span>
    </div>
  );
}

/* --- Native Time Picker for iOS / iPadOS --- */
function AppleNativeTimePicker({
  value,
  id,
  onChange,
  disabled,
  required,
  className,
  quickTimes,
}: {
  value: string;
  id?: string;
  onChange: (val: string) => void;
  disabled?: boolean;
  required?: boolean;
  className?: string;
  quickTimes?: string[];
}) {
  return (
    <div className="space-y-1.5">
      <Input
        id={id}
        type="time"
        step="60"
        required={required}
        disabled={disabled}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={cn("tabular-nums", className)}
      />
      {quickTimes && quickTimes.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          {quickTimes.map((time) => (
            <button
              key={time}
              type="button"
              disabled={disabled}
              onClick={() => onChange(time)}
              className={cn(
                "rounded-md border px-2.5 py-0.5 tabular-nums text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                value === time
                  ? "border-brand bg-brand text-white font-semibold shadow-2xs"
                  : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900",
              )}
            >
              {time}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* --- Desktop 24-Hour Time Wheel Picker --- */
function DesktopTimeWheelPicker({
  value,
  id,
  onChange,
  disabled,
  required,
  className,
  quickTimes,
}: {
  value: string;
  id?: string;
  onChange: (val: string) => void;
  disabled?: boolean;
  required?: boolean;
  className?: string;
  quickTimes?: string[];
}) {
  const [open, setOpen] = React.useState(false);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const hoursRef = React.useRef<HTMLDivElement>(null);
  const minutesRef = React.useRef<HTMLDivElement>(null);

  // Parse current HH and mm
  const [hhStr, mmStr] = (value || "17:20").split(":");
  const currentHour = parseInt(hhStr || "17", 10);
  const currentMinute = parseInt(mmStr || "20", 10);

  // Close on outside click
  React.useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }
    if (open) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open]);

  // Scroll active hour & minute into exact center when popover opens
  const ITEM_HEIGHT = 36;
  React.useEffect(() => {
    if (open) {
      const timer = setTimeout(() => {
        if (hoursRef.current) {
          hoursRef.current.scrollTop = currentHour * ITEM_HEIGHT;
        }
        if (minutesRef.current) {
          minutesRef.current.scrollTop = currentMinute * ITEM_HEIGHT;
        }
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [open, currentHour, currentMinute]);

  const selectHour = (h: number) => {
    const formatted = `${String(h).padStart(2, "0")}:${String(currentMinute).padStart(2, "0")}`;
    onChange(formatted);
  };

  const selectMinute = (m: number) => {
    const formatted = `${String(currentHour).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
    onChange(formatted);
  };

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let raw = e.target.value.replace(/[^0-9:]/g, "");
    if (raw.length === 4 && !raw.includes(":")) {
      raw = `${raw.slice(0, 2)}:${raw.slice(2)}`;
    }
    onChange(raw);
  };

  const handleBlur = () => {
    if (!value) return;
    const parts = value.split(":");
    if (parts.length === 2) {
      let h = parseInt(parts[0], 10);
      let m = parseInt(parts[1], 10);
      if (isNaN(h)) h = 0;
      if (isNaN(m)) m = 0;
      h = Math.min(23, Math.max(0, h));
      m = Math.min(59, Math.max(0, m));
      const formatted = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
      onChange(formatted);
    }
  };

  const currentHourRef = React.useRef(currentHour);
  const currentMinuteRef = React.useRef(currentMinute);
  currentHourRef.current = currentHour;
  currentMinuteRef.current = currentMinute;

  const selectHourRef = React.useRef(selectHour);
  const selectMinuteRef = React.useRef(selectMinute);
  selectHourRef.current = selectHour;
  selectMinuteRef.current = selectMinute;

  // Non-passive wheel event listeners with speed limiter / accumulator
  React.useEffect(() => {
    if (!open) return;

    let hourAccumulator = 0;
    let minuteAccumulator = 0;
    const THRESHOLD = 35;

    const onHourWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      hourAccumulator += e.deltaY;
      if (Math.abs(hourAccumulator) >= THRESHOLD) {
        const step = hourAccumulator > 0 ? 1 : -1;
        hourAccumulator = 0;
        const next = Math.min(23, Math.max(0, currentHourRef.current + step));
        if (next !== currentHourRef.current) {
          selectHourRef.current(next);
          if (hoursRef.current) {
            hoursRef.current.scrollTop = next * ITEM_HEIGHT;
          }
        }
      }
    };

    const onMinuteWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      minuteAccumulator += e.deltaY;
      if (Math.abs(minuteAccumulator) >= THRESHOLD) {
        const step = minuteAccumulator > 0 ? 1 : -1;
        minuteAccumulator = 0;
        const next = Math.min(59, Math.max(0, currentMinuteRef.current + step));
        if (next !== currentMinuteRef.current) {
          selectMinuteRef.current(next);
          if (minutesRef.current) {
            minutesRef.current.scrollTop = next * ITEM_HEIGHT;
          }
        }
      }
    };

    const hEl = hoursRef.current;
    const mEl = minutesRef.current;
    if (hEl) hEl.addEventListener("wheel", onHourWheel, { passive: false });
    if (mEl) mEl.addEventListener("wheel", onMinuteWheel, { passive: false });

    return () => {
      if (hEl) hEl.removeEventListener("wheel", onHourWheel);
      if (mEl) mEl.removeEventListener("wheel", onMinuteWheel);
    };
  }, [open]);

  const hoursList = Array.from({ length: 24 }, (_, i) => i);
  const minutesList = Array.from({ length: 60 }, (_, i) => i);

  return (
    <div className="relative space-y-1.5" ref={containerRef}>
      <div className="relative flex items-center [--field-end:42px]">
        <Input
          id={id}
          type="text"
          inputMode="numeric"
          placeholder="17:20"
          maxLength={5}
          required={required}
          disabled={disabled}
          value={value}
          onChange={handleTextChange}
          onBlur={handleBlur}
          onClick={() => setOpen(true)}
          className={cn(
            "font-mono text-sm tracking-wider pr-10 cursor-pointer",
            className,
          )}
        />
        <button
          type="button"
          disabled={disabled}
          onClick={() => setOpen((prev) => !prev)}
          className="absolute bottom-2.5 right-2 flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors"
          title="Select time (24-hour)"
        >
          <Clock size={15} />
        </button>
      </div>

      {/* Quick preset buttons below input */}
      {quickTimes && quickTimes.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          {quickTimes.map((time) => (
            <button
              key={time}
              type="button"
              disabled={disabled}
              onClick={() => {
                onChange(time);
                setOpen(false);
              }}
              className={cn(
                "rounded-md border px-2.5 py-0.5 font-mono text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                value === time
                  ? "border-brand bg-brand text-white font-semibold shadow-2xs"
                  : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900",
              )}
            >
              {time}
            </button>
          ))}
        </div>
      )}

      {/* Compact & Minimal 24-Hr Floating Time Wheel Picker */}
      {open && (
        <div className="absolute left-0 top-full z-50 mt-1 w-44 rounded-xl border border-slate-200 bg-white p-2 shadow-lg transition-all animate-in fade-in zoom-in-95">
          {/* Dual Wheel Drum Container */}
          <div className="relative flex h-[135px] items-center justify-center overflow-hidden rounded-lg bg-slate-50 border border-slate-100 select-none touch-pan-y">
            {/* Center Selection Highlight Bar */}
            <div className="pointer-events-none absolute inset-x-1 top-1/2 h-9 -translate-y-1/2 rounded-md bg-white border border-slate-200/80 shadow-2xs" />

            {/* Hours Wheel */}
            <div
              ref={hoursRef}
              onScroll={(e) => {
                const target = e.currentTarget;
                const idx = Math.round(target.scrollTop / ITEM_HEIGHT);
                if (idx >= 0 && idx < 24 && idx !== currentHour) {
                  selectHour(idx);
                }
              }}
              className="h-[135px] w-1/2 overflow-x-hidden overflow-y-auto snap-y snap-mandatory text-center scrollbar-none overscroll-contain touch-pan-y"
              style={{ scrollbarWidth: "none", touchAction: "pan-y" }}
            >
              <div className="h-[49.5px] w-full shrink-0" />
              {hoursList.map((h) => {
                const isSelected = h === currentHour;
                return (
                  <div
                    key={h}
                    onClick={() => {
                      selectHour(h);
                      if (hoursRef.current)
                        hoursRef.current.scrollTop = h * ITEM_HEIGHT;
                    }}
                    className={cn(
                      "flex h-9 w-full overflow-hidden snap-center items-center justify-center font-mono text-sm cursor-pointer transition-all duration-100 select-none touch-pan-y",
                      isSelected
                        ? "font-bold text-slate-900 scale-110"
                        : "font-normal text-slate-400 hover:text-slate-600",
                    )}
                  >
                    {String(h).padStart(2, "0")}
                  </div>
                );
              })}
              <div className="h-[49.5px] w-full shrink-0" />
            </div>

            {/* Separator Colon */}
            <div className="flex h-9 shrink-0 items-center justify-center font-mono text-sm font-bold text-slate-900 select-none z-10 px-0.5">
              :
            </div>

            {/* Minutes Wheel */}
            <div
              ref={minutesRef}
              onScroll={(e) => {
                const target = e.currentTarget;
                const idx = Math.round(target.scrollTop / ITEM_HEIGHT);
                if (idx >= 0 && idx < 60 && idx !== currentMinute) {
                  selectMinute(idx);
                }
              }}
              className="h-[135px] w-1/2 overflow-x-hidden overflow-y-auto snap-y snap-mandatory text-center scrollbar-none overscroll-contain touch-pan-y"
              style={{ scrollbarWidth: "none", touchAction: "pan-y" }}
            >
              <div className="h-[49.5px] w-full shrink-0" />
              {minutesList.map((m) => {
                const isSelected = m === currentMinute;
                return (
                  <div
                    key={m}
                    onClick={() => {
                      selectMinute(m);
                      if (minutesRef.current)
                        minutesRef.current.scrollTop = m * ITEM_HEIGHT;
                    }}
                    className={cn(
                      "flex h-9 w-full overflow-hidden snap-center items-center justify-center font-mono text-sm cursor-pointer transition-all duration-100 select-none touch-pan-y",
                      isSelected
                        ? "font-bold text-slate-900 scale-110"
                        : "font-normal text-slate-400 hover:text-slate-600",
                    )}
                  >
                    {String(m).padStart(2, "0")}
                  </div>
                );
              })}
              <div className="h-[49.5px] w-full shrink-0" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* --- Public TimeMaskInput Component --- */
export function TimeMaskInput(props: {
  value: string;
  id?: string;
  onChange: (val: string) => void;
  disabled?: boolean;
  required?: boolean;
  className?: string;
  quickTimes?: string[];
}) {
  const [useNativeApplePicker, setUseNativeApplePicker] = React.useState(false);

  React.useEffect(() => {
    const userAgent = navigator.userAgent;
    const isIPhoneOrIPad =
      /iPad|iPhone|iPod/.test(userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    setUseNativeApplePicker(isIPhoneOrIPad);
  }, []);

  if (useNativeApplePicker) {
    return <AppleNativeTimePicker {...props} />;
  }

  return <DesktopTimeWheelPicker {...props} />;
}

/* ─── Skeleton Components ─── */
export function Skeleton({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("animate-pulse rounded-md bg-slate-200/80", className)}
      {...props}
    />
  );
}

export function TableSkeleton({
  rows = 5,
  columns = 6,
  className,
}: {
  rows?: number;
  columns?: number;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "overflow-hidden rounded-lg border border-slate-200 bg-white shadow-card",
        className,
      )}
    >
      <div className="flex gap-4 border-b border-slate-200 bg-slate-50/80 px-4 py-3">
        {Array.from({ length: columns }).map((_, i) => (
          <Skeleton key={i} className="h-4 flex-1" />
        ))}
      </div>
      <div className="divide-y divide-slate-100">
        {Array.from({ length: rows }).map((_, r) => (
          <div key={r} className="flex items-center gap-4 px-4 py-3.5">
            {Array.from({ length: columns }).map((_, c) => (
              <Skeleton
                key={c}
                className={cn(
                  "h-4 flex-1",
                  c === 0 && "w-20 flex-initial",
                  c === columns - 1 && "w-16 flex-initial",
                )}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function CardSkeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "space-y-3 rounded-lg border border-slate-200 bg-white p-5 shadow-card",
        className,
      )}
    >
      <Skeleton className="h-4 w-1/3" />
      <Skeleton className="h-8 w-1/2" />
      <Skeleton className="h-3 w-2/3" />
    </div>
  );
}
