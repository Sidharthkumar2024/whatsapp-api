// Health pill for a webhook endpoint (from GET /api/v1/webhooks): whether
// the latest delivery attempt worked, plus the last 24 hours in the tooltip.

import { formatRelativeTime } from "../lib/utils";

export interface WebhookHealth {
  status: "HEALTHY" | "DEGRADED" | "FAILING" | "NO_DELIVERIES";
  lastAttemptAt: string | null;
  lastStatusCode: number | null;
  delivered24h: number;
  failed24h: number;
}

const LOOK: Record<WebhookHealth["status"], { label: string; dot: string; pill: string }> = {
  HEALTHY: { label: "Healthy", dot: "bg-emerald-500", pill: "bg-emerald-500/10 text-emerald-800 dark:text-emerald-200" },
  DEGRADED: { label: "Some failures", dot: "bg-amber-500", pill: "bg-amber-500/10 text-amber-800 dark:text-amber-200" },
  FAILING: { label: "Failing", dot: "bg-red-500", pill: "bg-red-500/10 text-red-800 dark:text-red-200" },
  NO_DELIVERIES: { label: "No deliveries yet", dot: "bg-[var(--nx-subtle)]", pill: "bg-[var(--nx-surface-raised)] text-[var(--nx-muted)]" },
};

export function WebhookHealthBadge({ health }: { health?: WebhookHealth }) {
  if (!health) return <span className="text-xs text-[var(--nx-subtle)]">—</span>;
  const look = LOOK[health.status];
  const last = health.lastAttemptAt
    ? `Last attempt ${formatRelativeTime(health.lastAttemptAt)}${health.lastStatusCode ? ` (HTTP ${health.lastStatusCode})` : " (no answer)"}`
    : "Nothing sent yet";
  const day = `${health.delivered24h} delivered, ${health.failed24h} failed in 24 h`;
  return (
    <span className="inline-flex flex-col gap-0.5">
      <span title={`${last}. ${day}.`} className={`inline-flex w-fit items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ${look.pill}`}>
        <span aria-hidden="true" className={`size-1.5 rounded-full ${look.dot}`} />
        {look.label}
      </span>
      {health.lastAttemptAt && <span className="text-[11px] text-[var(--nx-muted)]">{last}</span>}
    </span>
  );
}
