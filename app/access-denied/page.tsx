import Link from "next/link";
import { ShieldX } from "lucide-react";
import { BrandLogo } from "@/components/brand";

export default function AccessDeniedPage() {
  return (
    <main className="grid min-h-screen place-items-center bg-canvas p-4 sm:p-6">
      <section className="w-full max-w-md rounded-lg border border-line bg-white p-5 sm:p-7">
        <BrandLogo compact />
        <div className="mt-5 grid size-10 place-items-center rounded-md bg-danger-light text-danger">
          <ShieldX size={22} aria-hidden="true" />
        </div>
        <h1 className="mt-5 text-2xl font-bold text-ink">Access denied</h1>
        <p className="mt-3 text-sm leading-6 text-slate-600">
          This account is not authorized for the requested privileged area.
        </p>
        <div className="mt-7 flex flex-col gap-3">
          <Link href="/admin/login" className="inline-flex h-11 items-center justify-center rounded-lg bg-brand px-5 text-sm font-semibold text-white hover:bg-brand-dark">Return to staff sign in</Link>
          <Link href="/request" className="inline-flex min-h-11 items-center justify-center rounded-lg border border-line text-sm font-semibold text-brand-800 hover:bg-brand-50">Employee request form</Link>
        </div>
      </section>
    </main>
  );
}
