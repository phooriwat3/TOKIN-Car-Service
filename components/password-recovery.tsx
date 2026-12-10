"use client";

import { useState } from "react";
import Link from "next/link";
import { BrandLogo } from "@/components/brand";
import { Button, Field, Input } from "@/components/ui";
import { createClient } from "@/lib/supabase/client";

function RecoveryShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="grid min-h-screen place-items-center bg-canvas p-4 sm:p-6">
      {children}
    </main>
  );
}

export function PasswordRecovery() {
  return (
    <RecoveryShell>
      <section className="w-full max-w-md rounded-lg border border-line bg-white p-5 sm:p-7">
        <BrandLogo />
        <h1 className="mt-8 text-2xl font-bold text-ink">Recover your administrator account</h1>
        <p className="mt-4 text-sm leading-6 text-slate-600">
          Contact your TOKIN system administrator in Microsoft Teams to recover access.
          Use the company Teams account associated with your administrator sign-in.
        </p>
        <Link href="/admin/login" className="mt-6 block text-center text-sm font-semibold text-brand hover:text-brand-dark">
          Return to sign in
        </Link>
      </section>
    </RecoveryShell>
  );
}

export function PasswordUpdate() {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    if (password.length < 12) {
      setError("Use at least 12 characters.");
      return;
    }
    if (password !== confirmation) {
      setError("Passwords do not match.");
      return;
    }
    setSubmitting(true);
    try {
      const supabase = createClient();
      if (!supabase) throw new Error("Recovery service is not configured.");
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;
      setComplete(true);
    } catch {
      setError("The recovery session has expired. Contact your TOKIN system administrator in Microsoft Teams.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <RecoveryShell>
      <section className="w-full max-w-md rounded-lg border border-line bg-white p-5 sm:p-7">
        <BrandLogo />
        <h1 className="mt-8 text-2xl font-bold text-ink">Choose a new password</h1>
        {complete ? (
          <div className="mt-6">
            <p className="rounded-lg border border-green-200 bg-green-50 p-4 text-sm text-green-900">Your password has been updated.</p>
            <Link href="/admin/login" className="mt-5 inline-flex h-11 w-full items-center justify-center rounded-md bg-brand px-5 text-sm font-semibold text-white">Continue to sign in</Link>
          </div>
        ) : (
          <form className="mt-6 space-y-5" onSubmit={submit}>
            <Field label="New password"><Input type="password" autoComplete="new-password" required minLength={12} value={password} onChange={(event) => setPassword(event.target.value)} /></Field>
            <Field label="Confirm new password"><Input type="password" autoComplete="new-password" required minLength={12} value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /></Field>
            {error && <div role="alert" className="rounded-lg border border-danger/20 bg-danger-light p-3 text-sm text-danger">{error}</div>}
            <Button size="lg" className="w-full" disabled={submitting}>{submitting ? "Updating..." : "Update password"}</Button>
          </form>
        )}
      </section>
    </RecoveryShell>
  );
}
