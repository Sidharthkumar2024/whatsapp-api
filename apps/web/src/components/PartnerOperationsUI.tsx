"use client";

import { X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";

export const partnerOpsButton = "nx-workspace-button min-h-11 gap-2 px-3";
export const partnerOpsPrimary = `${partnerOpsButton} nx-workspace-button-primary`;
export const partnerOpsField = "nx-workspace-field min-h-11 w-full";

const numberFormat = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dateFormat = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" });
const tones = {
  neutral: "bg-[var(--nx-surface-raised)] text-[var(--nx-muted)]",
  good: "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  warning: "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200",
  bad: "bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-200",
} as const;

export function partnerOpsMoney(minor: number | null, currency: string | null) {
  if (minor == null) return "Quote on request";
  if (!currency) return minor === 0 ? "—" : numberFormat.format(minor / 100);
  try {
    return new Intl.NumberFormat("en-IN", { style: "currency", currency: currency.toUpperCase(), minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(minor / 100);
  } catch {
    return `${numberFormat.format(minor / 100)} ${currency}`;
  }
}

export function partnerOpsDate(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : dateFormat.format(date);
}

export function partnerOpsLabel(value: string) {
  const text = value.toLowerCase().replaceAll("_", " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function PartnerOpsHeader({ title, description, children }: { title: string; description: string; children?: ReactNode }) {
  return (
    <header className="mb-7 flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--nx-text)] sm:text-3xl">{title}</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--nx-muted)]">{description}</p>
      </div>
      {children}
    </header>
  );
}

export function PartnerOpsBadge({ children, tone = "neutral" }: { children: ReactNode; tone?: keyof typeof tones }) {
  return <span className={`inline-flex shrink-0 items-center rounded-full border border-[var(--nx-border)] px-2.5 py-1 text-xs font-semibold ${tones[tone]}`}>{children}</span>;
}

export function PartnerOpsFacts({ items }: { items: readonly (readonly [ReactNode, ReactNode])[] }) {
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(6rem,1fr))]">
      {items.map(([label, value], index) => (
        <div key={typeof label === "string" ? label : index} className="min-w-0 rounded-xl bg-[var(--nx-surface-raised)] p-3">
          <dt className="text-xs text-[var(--nx-muted)]">{label}</dt>
          <dd className="mt-1 break-words text-sm font-semibold tabular-nums text-[var(--nx-text)]">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function PartnerOpsEmpty({ children }: { children: ReactNode }) {
  return <p role="status" className="nx-surface px-5 py-8 text-center text-sm text-[var(--nx-muted)]">{children}</p>;
}

export function PartnerOpsFeedback({ error, message }: { error?: string | null; message?: string | null }) {
  return (
    <>
      {error && <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">{error}</p>}
      {message && <p role="status" className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">{message}</p>}
    </>
  );
}

export function PartnerOpsField({ label, children }: { label: string; children: ReactNode }) {
  return <label className="grid min-w-0 gap-1.5 text-sm font-medium text-[var(--nx-text)]">{label}{children}</label>;
}

export function PartnerOpsDialog({ title, details, error, busy, onClose, children }: {
  title: string; details: string; error?: string | null; busy: boolean; onClose: () => void; children: ReactNode;
}) {
  const titleId = useId();
  const detailsId = useId();
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialog.current;
    const opener = document.activeElement;
    element?.showModal();
    return () => {
      element?.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  return (
    <dialog ref={dialog} aria-labelledby={titleId} aria-describedby={detailsId} onCancel={(event) => {
      event.preventDefault();
      if (!busy) onClose();
    }} className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[min(34rem,calc(100%-2rem))] overflow-auto rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 text-[var(--nx-text)] shadow-2xl backdrop:bg-black/55 sm:p-6">
      <header className="mb-5 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={titleId} className="break-words text-xl font-semibold">{title}</h2>
          <p id={detailsId} className="mt-1 break-words text-sm leading-6 text-[var(--nx-muted)]">{details}</p>
        </div>
        <button type="button" aria-label="Close dialog" onClick={onClose} disabled={busy} className={partnerOpsButton}>
          <X size={17} aria-hidden="true" />
        </button>
      </header>
      <PartnerOpsFeedback error={error} />
      {children}
    </dialog>
  );
}
