"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, HelpCircle, Link2 } from "lucide-react";
import { PublicFrame } from "@/components/public-request-form";
import { Button, Field, Input } from "@/components/ui";
import { resolveRequestTrackingLink } from "@/lib/request-tracking";

export default function PublicTrackRequest() {
  const router = useRouter();
  const [secureLink, setSecureLink] = useState("");
  const [error, setError] = useState("");

  const openRequest = (event: React.FormEvent) => {
    event.preventDefault();
    const target = resolveRequestTrackingLink(secureLink);
    if (!target) {
      setError("Paste the complete request or assignment link from Microsoft Teams.");
      return;
    }
    setError("");
    router.push(target);
  };

  return (
    <PublicFrame employeeWorkspace>
      <div className="mx-auto max-w-5xl py-0 md:py-6">
        <Link href="/request" className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-brand-700 hover:underline">
          <ArrowLeft size={16} aria-hidden="true" /> All transport services
        </Link>
        <h1 className="mt-1 text-[30px] font-bold leading-tight tracking-tight text-ink md:text-[36px]">Track your booking</h1>
        <p className="mt-2 text-[15px] leading-relaxed text-gray-600">
          See your current status, next step, and any confirmed vehicle and driver details.
        </p>

        <div className="mt-5 grid items-start gap-5 md:mt-7 md:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] md:gap-8">
          <form onSubmit={openRequest} className="min-w-0 space-y-3 rounded-xl border border-line px-4 py-4 sm:p-5">
            <Field label="Secure management link" icon={<Link2 size={18} />}>
              <Input
                id="secure-request-link"
                value={secureLink}
                onChange={(event) => {
                  setSecureLink(event.target.value);
                  if (error) setError("");
                }}
                placeholder="Paste secure link here"
                inputMode="url"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                aria-describedby={error ? "secure-link-help secure-link-error" : "secure-link-help"}
                aria-invalid={Boolean(error)}
              />
            </Field>
            <p id="secure-link-help" className="text-sm leading-snug text-gray-600">Copy the full request or assignment link from Microsoft Teams.</p>
            {error && (
              <p id="secure-link-error" role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">
                {error}
              </p>
            )}
            <Button type="submit" size="lg" className="min-h-12">
              Open request <ArrowRight size={16} aria-hidden="true" />
            </Button>
          </form>

          <aside className="flex items-start gap-2.5 rounded-xl bg-canvas p-4 sm:p-5">
            <HelpCircle size={20} className="mt-0.5 shrink-0 text-brand-700" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-bold text-ink">Cannot find your link?</h2>
              <p className="mt-1 text-sm leading-5 text-gray-600">
                Search Teams for your request number. If the link has expired, share the request number with GA and keep the secure link private.
              </p>
              <Link href="/request/help?from=%2Frequest%2Ftrack" className="mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-brand-700 hover:underline">
                Get booking help
              </Link>
            </div>
          </aside>
        </div>
      </div>
    </PublicFrame>
  );
}
