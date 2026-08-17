"use client";

// ============================================================================
// Nexa UI kit — the page-level building blocks of the design system
// (NexaFlow editorial panel style). Complements ModernUI.tsx (stat/action cards,
// badges, buttons, alerts, progress) with layout, forms and data display.
//
// Rules of the system:
//   - surfaces are white, rounded-2xl, shadow-soft, border-slate-100
//   - the accent color is the CSS-variable-driven `primary` scale
//   - section labels are 10–11px uppercase tracking-wide slate-400
// ============================================================================

import type {
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from "react";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// NxCard — the standard surface.
// ---------------------------------------------------------------------------
export function NxCard({
  children,
  className,
  padded = true,
}: {
  children: ReactNode;
  className?: string;
  /** false for cards that host a full-bleed table. */
  padded?: boolean;
}) {
  return (
    <div
      className={cn(
        "rounded-2xl border border-slate-100 bg-white shadow-soft",
        padded && "p-5",
        className,
      )}
    >
      {children}
    </div>
  );
}

// ---------------------------------------------------------------------------
// NxPageHeader — breadcrumb kicker + big title + actions slot.
// ---------------------------------------------------------------------------
export function NxPageHeader({
  kicker,
  title,
  subtitle,
  actions,
  className,
}: {
  /** Small breadcrumb-style label above the title (e.g. "Inbox · Contacts"). */
  kicker?: string;
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header
      className={cn(
        "mb-6 flex flex-wrap items-end justify-between gap-4",
        className,
      )}
    >
      <div>
        {kicker && (
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
            {kicker}
          </p>
        )}
        <h1 className="mt-0.5 text-3xl font-bold tracking-tight text-slate-950">
          {title}
        </h1>
        {subtitle && (
          <p className="mt-1 max-w-2xl text-sm text-slate-500">{subtitle}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

// ---------------------------------------------------------------------------
// NxTable — styled table with empty state.
// ---------------------------------------------------------------------------
export function NxTable({
  headers,
  children,
  empty,
  isEmpty,
  className,
}: {
  headers: Array<string | { label: string; align?: "left" | "right" | "center" }>;
  children: ReactNode;
  /** Message shown when isEmpty. */
  empty?: string;
  isEmpty?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-soft",
        className,
      )}
    >
      <table className="w-full text-sm">
        <thead className="bg-slate-50/70 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-400">
          <tr>
            {headers.map((h, i) => {
              const cfg = typeof h === "string" ? { label: h, align: "left" as const } : h;
              return (
                <th
                  key={i}
                  className={cn(
                    "px-4 py-3",
                    cfg.align === "right" && "text-right",
                    cfg.align === "center" && "text-center",
                  )}
                >
                  {cfg.label}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {isEmpty ? (
            <tr>
              <td
                colSpan={headers.length}
                className="px-4 py-12 text-center text-sm text-slate-400"
              >
                {empty ?? "Nothing here yet."}
              </td>
            </tr>
          ) : (
            children
          )}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Form controls — consistent focus ring on the primary scale.
// ---------------------------------------------------------------------------
const fieldBase =
  "w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-primary-400 focus:outline-none focus:ring-2 focus:ring-primary-100 disabled:bg-slate-50 disabled:text-slate-400";

export function NxField({
  label,
  hint,
  children,
  className,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={cn("block", className)}>
      <span className="mb-1 block text-xs font-medium text-slate-600">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-slate-400">{hint}</span>}
    </label>
  );
}

export function NxInput({
  className,
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cn(fieldBase, className)} />;
}

export function NxSelect({
  className,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...props} className={cn(fieldBase, className)}>
      {children}
    </select>
  );
}

export function NxTextarea({
  className,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cn(fieldBase, className)} />;
}

// ---------------------------------------------------------------------------
// NxTabs — pill tab bar (design's Overview / Trends / Report / Alerts).
// ---------------------------------------------------------------------------
export function NxTabs<T extends string>({
  tabs,
  value,
  onChange,
  className,
}: {
  tabs: Array<{ value: T; label: string; badge?: string | number }>;
  value: T;
  onChange: (next: T) => void;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white p-1 shadow-soft",
        className,
      )}
    >
      {tabs.map((tab) => (
        <button
          key={tab.value}
          type="button"
          onClick={() => onChange(tab.value)}
          className={cn(
            "rounded-full px-4 py-1.5 text-sm font-medium transition-colors",
            value === tab.value
              ? "bg-slate-950 text-white"
              : "text-slate-500 hover:text-slate-900",
          )}
        >
          {tab.label}
          {tab.badge != null && (
            <span
              className={cn(
                "ml-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-semibold",
                value === tab.value
                  ? "bg-white/20 text-white"
                  : "bg-slate-100 text-slate-500",
              )}
            >
              {tab.badge}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// NxEmptyState — friendly empty panel with optional action.
// ---------------------------------------------------------------------------
export function NxEmptyState({
  icon,
  title,
  message,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  message?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-2xl border border-dashed border-slate-200 bg-white px-6 py-14 text-center",
        className,
      )}
    >
      {icon && (
        <div className="mx-auto mb-3 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-50 text-primary-600">
          {icon}
        </div>
      )}
      <p className="text-sm font-semibold text-slate-900">{title}</p>
      {message && <p className="mx-auto mt-1 max-w-sm text-sm text-slate-500">{message}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
