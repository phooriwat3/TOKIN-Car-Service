"use client";

import Link from "next/link";
import { MessageSquare, PhoneCall } from "lucide-react";
import { cn } from "@/lib/utils";

const BRAND_LOGO_SRC = "/tokin-blue.png";

export function BrandLogo({
  className,
  compact = false,
  collapsed = false,
}: {
  className?: string;
  compact?: boolean;
  collapsed?: boolean;
}) {
  const size = collapsed
    ? "h-8 w-[52px]"
    : compact
      ? "h-8 w-[104px] sm:h-9 sm:w-28"
      : "h-11 w-28 sm:h-12 sm:w-32";

  return (
    <span className={cn("inline-flex shrink-0 items-center", size, className)}>
      <img
        src={BRAND_LOGO_SRC}
        alt="YAGEO Tokin"
        className={cn("h-full w-full select-none object-contain", !collapsed && "object-left")}
      />
    </span>
  );
}

export function PublicHeader({
  context,
  action,
  employeeWorkspace = false,
  currentPath,
}: {
  context: string;
  action?: React.ReactNode;
  employeeWorkspace?: boolean;
  currentPath?: string;
}) {
  return (
    <header className="border-b border-slate-200 bg-white px-4 sm:px-6">
      <div className={cn("mx-auto flex h-14 min-w-0 items-center justify-between gap-3", employeeWorkspace ? "max-w-[1152px] md:h-16" : "max-w-[1080px]")}>
        <Link
          href="/request"
          className="flex min-w-0 items-center gap-3 sm:gap-4 transition-opacity hover:opacity-90"
          aria-label="TOKIN Transport home"
        >
          <BrandLogo compact />
          <span className="hidden h-7 w-px bg-slate-200 sm:block" />
          <span className="min-w-0">
            <span className="block truncate text-sm font-bold leading-tight text-slate-900">
              TOKIN Transport
            </span>
            <span className="mt-0.5 hidden truncate text-xs text-slate-600 sm:block">
              {context}
            </span>
          </span>
        </Link>
        <div className="flex shrink-0 items-center justify-end gap-3 sm:gap-5">
          {employeeWorkspace && (
            <nav aria-label="Employee navigation" className="hidden items-center gap-5 md:flex">
              <Link href="/request" aria-current={currentPath === "/request" ? "page" : undefined} className="inline-flex min-h-11 items-center text-sm font-semibold text-ink hover:text-brand aria-[current=page]:text-brand">Services</Link>
              <Link href="/request/track" aria-current={currentPath === "/request/track" ? "page" : undefined} className="inline-flex min-h-11 items-center text-sm font-semibold text-ink hover:text-brand aria-[current=page]:text-brand">Track a trip</Link>
            </nav>
          )}
          {action}
        </div>
      </div>
    </header>
  );
}

export function PublicFooter({ employeeWorkspace = false }: { employeeWorkspace?: boolean } = {}) {
  return (
    <footer className="mt-auto border-t border-slate-200/80 bg-white px-4 py-6 sm:px-6">
      <div className={cn("mx-auto flex flex-col items-start justify-between gap-3 text-left lg:flex-row lg:items-center", employeeWorkspace ? "max-w-[1152px]" : "max-w-[1080px]")}>
        <div>
          <p className="text-xs font-semibold text-slate-700">
            © 2026 TOKIN Electronics (Thailand) Co., Ltd.
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Employee transport and fleet management
          </p>
        </div>
        <nav
          aria-label="Footer navigation"
          className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-medium text-slate-600 [&>span]:hidden"
        >
          <Link href="/request/track" className="transition hover:text-brand">
            Track Request
          </Link>
          <span className="h-3 w-px bg-slate-200" />
          <Link href="/request/help" className="transition hover:text-brand">
            User Guide & Help
          </Link>
          <span className="h-3 w-px bg-slate-200" />
          <a
            href="https://teams.microsoft.com/l/chat/0/0?users=Treebuppha.Saraphan@yageo.com"
            target="_blank"
            rel="noopener noreferrer"
            title="Chat with GA on Microsoft Teams"
            className="inline-flex items-center gap-1 transition hover:text-brand"
          >
            <MessageSquare size={13} aria-hidden="true" />
            GA Teams
          </a>
          <span className="h-3 w-px bg-slate-200" />
          <a
            href="tel:2513"
            title="Call GA extension 2513"
            className="inline-flex items-center gap-1 transition hover:text-brand"
          >
            <PhoneCall size={13} aria-hidden="true" />
            Call GA 2513
          </a>
          <span className="h-3 w-px bg-slate-200" />
          <Link href="/admin/login" className="transition hover:text-brand">
            Admin Portal
          </Link>
        </nav>
      </div>
    </footer>
  );
}
