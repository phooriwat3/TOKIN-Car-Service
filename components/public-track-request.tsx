"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, HelpCircle, Link2 } from "lucide-react";
import { PublicFrame } from "@/components/public-request-form";
import { Button, Field, Input } from "@/components/ui";
import { resolveRequestTrackingLink } from "@/lib/request-tracking";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";

export default function PublicTrackRequest() {
  const router = useRouter();
  const [secureLink, setSecureLink] = useState("");
  const [error, setError] = useState("");
  const [booking, setBooking] = useState("");
  const [recoveryError, setRecoveryError] = useState("");
  const [signInNeeded, setSignInNeeded] = useState(false);
  const [recovering, setRecovering] = useState(false);

  const recover = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (recovering) return;
    const form = new FormData(event.currentTarget);
    setRecovering(true);
    setRecoveryError("");
    try {
      if (!isSupabaseConfigured) {
        setRecoveryError("Recovery is available with a verified employee account.");
        return;
      }
      if (signInNeeded) {
        const client = createClient();
        const { error: signInError } = await client!.auth.signInWithPassword({
          email: String(form.get("email") ?? "").trim(), password: String(form.get("password") ?? ""),
        });
        if (signInError) {
          setRecoveryError("The employee account could not be verified. Check your sign-in details.");
          return;
        }
        setSignInNeeded(false);
      }
      const response = await fetch("/api/transport/requests/tracking-recovery", {
        method: "POST", headers: { "Content-Type": "text/plain" }, body: booking,
      });
      const result = await response.json();
      if (response.status === 401) setSignInNeeded(true);
      if (!response.ok) { setRecoveryError(result.error); return; }
      if (typeof result.href === "string" && result.href.startsWith("/request/track?recovered=")) router.replace(result.href);
    } catch {
      setRecoveryError("Tracking recovery is unavailable. Try again or contact GA.");
    } finally {
      setRecovering(false);
    }
  };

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
                Recover a 15-minute tracking link with your request number and verified employee account.
              </p>
              <Link href="/request/help?from=%2Frequest%2Ftrack" className="mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-brand-700 hover:underline">
                Get booking help
              </Link>
            </div>
          </aside>
        </div>
        <section id="recover" aria-labelledby="recovery-title" className="mt-5 scroll-mt-20 border border-line p-4 sm:p-5">
          <h2 id="recovery-title" className="text-lg font-bold text-ink">Recover tracking link</h2>
          <form onSubmit={recover} className="mt-3 max-w-xl space-y-3">
            <Field label="Request number">
              <Input value={booking} onChange={event => setBooking(event.target.value)}
                required minLength={3} maxLength={64} autoComplete="off" />
            </Field>
            {signInNeeded && <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Employee account email"><Input autoComplete="username" type="email" name="email" required /></Field>
              <Field label="Password"><Input autoComplete="current-password" type="password" name="password" required /></Field>
            </div>}
            {recoveryError && <p role="alert" className="text-sm text-danger">{recoveryError}</p>}
            <Button type="submit" disabled={recovering}>{recovering ? "Checking…" : signInNeeded ? "Sign in and recover" : "Recover link"}</Button>
          </form>
        </section>
      </div>
    </PublicFrame>
  );
}
