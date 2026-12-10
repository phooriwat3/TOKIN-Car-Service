"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button } from "./ui";
import { cn } from "@/lib/utils";

export function FormFeedback({ error, children }: { error?: boolean; children?: ReactNode }) {
  if (!children) return null;
  return <div role={error ? "alert" : "status"} className={cn(
    "border px-3 py-2 text-sm leading-5",
    error ? "border-red-200 bg-red-50 text-red-800" : "border-emerald-200 bg-emerald-50 text-emerald-800",
  )}>{children}</div>;
}

type Confirmation = {
  title: string; message: string; confirmLabel: string; action: () => void; destructive?: boolean;
};

function ConfirmationDialog({ title, message, confirmLabel, action, destructive, onClose }: Confirmation & { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    cancel.current?.focus();
    return () => element?.close();
  }, []);

  return createPortal(<dialog ref={dialog} aria-label={title}
    className="fixed inset-0 m-auto w-[min(27rem,calc(100%-2rem))] border border-line bg-white p-5 text-ink backdrop:bg-black/35"
    onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <h2 className="font-semibold">{title}</h2>
    <p className="mt-2 text-sm text-slate-700">{message}</p>
    <div className="mt-5 flex flex-wrap justify-end gap-2">
      <Button ref={cancel} variant="secondary" onClick={onClose}>Keep working</Button>
      <Button variant={destructive ? "danger" : "primary"} onClick={() => { onClose(); action(); }}>{confirmLabel}</Button>
    </div>
  </dialog>, document.body);
}

export function useGaConfirmation() {
  const [request, setRequest] = useState<Confirmation | null>(null);
  return { confirm: setRequest, dialog: request && <ConfirmationDialog {...request} onClose={() => setRequest(null)} /> };
}
