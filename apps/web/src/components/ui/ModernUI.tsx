"use client";

import type { ReactNode } from "react";
import { AlertTriangle, ArrowUpRight, CheckCircle2, Info, X, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";

// Modern Stat Card with gradient backgrounds
export function ModernStatCard({
  title,
  value,
  subtitle,
  icon,
  trend,
  trendValue,
  gradient = "from-blue-500 to-purple-600",
  className,
}: {
  title: string;
  value: string | number;
  subtitle?: string;
  icon: ReactNode;
  trend?: "up" | "down" | "neutral";
  trendValue?: string;
  gradient?: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 shadow-[0_1px_2px_rgba(18,18,26,.03)] transition-shadow hover:shadow-md motion-reduce:transition-none",
        className
      )}
    >
      {/* Gradient background accent */}
      <div
        className={cn(
          "absolute -right-6 -top-6 h-24 w-24 rounded-full opacity-10 blur-2xl",
          gradient.replace("from-", "bg-").split(" ")[0]
        )}
      />

      <div className="relative">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs font-medium text-[var(--nx-muted)]">{title}</p>
            <p className="mt-2 text-3xl font-semibold tabular-nums tracking-tight text-[var(--nx-text)]">{value}</p>
            {subtitle && (
              <p className="mt-1 text-xs text-[var(--nx-muted)]">{subtitle}</p>
            )}
          </div>
          <div
            className={cn(
              "inline-flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-lg",
              gradient
            )}
          >
            {icon}
          </div>
        </div>

        {trend && trendValue && (
          <div className="mt-4 flex items-center gap-2">
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold",
                trend === "up"
                  ? "bg-emerald-50 text-emerald-700"
                  : trend === "down"
                  ? "bg-rose-50 text-rose-700"
                  : "bg-slate-100 text-slate-600"
              )}
            >
              {trend === "up" ? "↑" : trend === "down" ? "↓" : "→"} {trendValue}
            </span>
            <span className="text-xs text-[var(--nx-muted)]">vs last period</span>
          </div>
        )}
      </div>
    </div>
  );
}

// Modern Action Card
export function ModernActionCard({
  title,
  description,
  icon,
  href,
  badge,
  onClick,
  className,
}: {
  title: string;
  description: string;
  icon: ReactNode;
  href?: string;
  badge?: string;
  onClick?: () => void;
  className?: string;
}) {
  const Component = href ? "a" : "button";

  return (
    <Component
      href={href}
      onClick={onClick}
      className={cn(
        "group relative block overflow-hidden rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 text-left shadow-[0_1px_2px_rgba(18,18,26,.03)] transition-colors hover:border-[var(--nx-control-selected-border)] hover:bg-[var(--nx-surface-raised)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--ag-green-strong)] motion-reduce:transition-none",
        onClick && "cursor-pointer",
        className
      )}
    >
      <div className="flex items-start gap-4">
        <div className="inline-flex h-11 w-11 flex-none items-center justify-center rounded-xl bg-[var(--nx-live-soft)] text-[var(--ag-green-strong)]">
          {icon}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="text-base font-semibold text-[var(--nx-text)]">{title}</h3>
            {badge && (
              <span className="rounded-full bg-primary-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-primary-700">
                {badge}
              </span>
            )}
          </div>
          <p className="mt-1 text-sm leading-6 text-[var(--nx-muted)]">{description}</p>
        </div>
        {(href || onClick) && <ArrowUpRight aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--nx-muted)] transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 motion-reduce:transform-none" />}
      </div>

    </Component>
  );
}

// Modern Badge Component
export function ModernBadge({
  children,
  variant = "default",
  size = "md",
  className,
}: {
  children: ReactNode;
  variant?: "default" | "success" | "warning" | "error" | "info" | "purple";
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const variants = {
    default: "nx-status-neutral",
    success: "nx-status-success",
    warning: "nx-status-warning",
    error: "nx-status-danger",
    info: "nx-status-info",
    purple: "bg-purple-50 text-purple-700 border-purple-200",
  };

  const sizes = {
    sm: "px-2 py-0.5 text-[10px]",
    md: "px-2.5 py-1 text-xs",
    lg: "px-3 py-1.5 text-sm",
  };

  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full font-semibold border",
        variants[variant],
        sizes[size],
        className
      )}
    >
      {children}
    </span>
  );
}

// Modern Button Component
export function ModernButton({
  children,
  variant = "primary",
  size = "md",
  icon,
  loading = false,
  disabled = false,
  onClick,
  className,
}: {
  children: ReactNode;
  variant?: "primary" | "secondary" | "outline" | "ghost" | "gradient" | "danger" | "destructive";
  size?: "sm" | "md" | "lg";
  icon?: ReactNode;
  loading?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  className?: string;
}) {
  const variants = {
    primary:
      "bg-[#17171f] text-white hover:bg-[#292934] shadow-soft hover:shadow-medium",
    secondary:
      "bg-[var(--nx-surface)] text-[var(--nx-text)] border border-[var(--nx-border-strong)] hover:bg-[var(--nx-surface-raised)] shadow-soft",
    outline:
      "bg-transparent text-[var(--nx-text)] border-2 border-[var(--nx-border-strong)] hover:bg-[var(--nx-surface-raised)]",
    ghost: "bg-transparent text-[var(--nx-text)] hover:bg-[var(--nx-surface-raised)]",
    gradient:
      "bg-[#5c52d6] text-white hover:bg-[#4b41be] shadow-lg hover:shadow-glow-primary",
    danger: "nx-button-danger border",
    destructive: "nx-button-danger border",
  };

  const sizes = {
    sm: "px-3 py-1.5 text-xs",
    md: "px-4 py-2 text-sm",
    lg: "px-6 py-3 text-base",
  };

  return (
    <button
      onClick={onClick}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        "nx-semantic-focus inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-50 active:scale-[.98]",
        variants[variant],
        sizes[size],
        className
      )}
    >
      {loading ? (
        <svg
          className="h-4 w-4 animate-spin"
          xmlns="http://www.w3.org/2000/svg"
          fill="none"
          viewBox="0 0 24 24"
        >
          <circle
            className="opacity-25"
            cx="12"
            cy="12"
            r="10"
            stroke="currentColor"
            strokeWidth="4"
          />
          <path
            className="opacity-75"
            fill="currentColor"
            d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
          />
        </svg>
      ) : (
        icon
      )}
      {children}
    </button>
  );
}

// Modern Progress Bar
export function ModernProgressBar({
  value,
  max = 100,
  label,
  color = "primary",
  showPercentage = true,
  className,
}: {
  value: number;
  max?: number;
  label?: string;
  color?: "primary" | "success" | "warning" | "error";
  showPercentage?: boolean;
  className?: string;
}) {
  const percentage = Math.min((value / max) * 100, 100);

  const colors = {
    primary: "from-primary-500 to-primary-600",
    success: "from-emerald-500 to-emerald-600",
    warning: "from-amber-500 to-amber-600",
    error: "from-rose-500 to-rose-600",
  };

  return (
    <div className={cn("space-y-2", className)}>
      {(label || showPercentage) && (
        <div className="flex items-center justify-between">
          {label && <span className="text-sm font-medium text-slate-700">{label}</span>}
          {showPercentage && (
            <span className="text-sm font-semibold text-slate-900">
              {percentage.toFixed(0)}%
            </span>
          )}
        </div>
      )}
      <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
        <div
          className={cn(
            "h-full rounded-full bg-gradient-to-r transition-all duration-500 ease-out",
            colors[color]
          )}
          style={{ width: `${percentage}%` }}
        />
      </div>
    </div>
  );
}

// Modern Alert/Notification Card
export function ModernAlert({
  title,
  message,
  type = "info",
  icon,
  action,
  onDismiss,
  dismissLabel = "Dismiss notification",
  className,
}: {
  title: string;
  message?: string;
  type?: "info" | "success" | "warning" | "error";
  icon?: ReactNode;
  action?: ReactNode;
  onDismiss?: () => void;
  dismissLabel?: string;
  className?: string;
}) {
  const types = {
    info: "nx-status-info",
    success: "nx-status-success",
    warning: "nx-status-warning",
    error: "nx-status-danger",
  };

  const icons = {
    info: <Info aria-hidden="true" className="size-5" />,
    success: <CheckCircle2 aria-hidden="true" className="size-5" />,
    warning: <AlertTriangle aria-hidden="true" className="size-5" />,
    error: <XCircle aria-hidden="true" className="size-5" />,
  };

  return (
    <div
      role={type === "error" ? "alert" : "status"}
      aria-atomic="true"
      className={cn(
        "rounded-2xl border p-4 animate-slide-down",
        types[type],
        className
      )}
    >
      <div className="flex items-start gap-3">
        <div aria-hidden="true" className="mt-0.5 flex-shrink-0 text-xl">{icon || icons[type]}</div>
        <div className="flex-1 min-w-0">
          <h4 className="text-sm font-semibold"><span className="sr-only">{type}: </span>{title}</h4>
          {message && <p className="mt-1 text-sm opacity-90">{message}</p>}
        </div>
        {action && <div className="flex-shrink-0">{action}</div>}
        {onDismiss && <button type="button" onClick={onDismiss} aria-label={dismissLabel} className="nx-icon-button nx-action-neutral nx-semantic-close -me-1 -mt-1 size-8"><X aria-hidden="true" className="size-4" /></button>}
      </div>
    </div>
  );
}
