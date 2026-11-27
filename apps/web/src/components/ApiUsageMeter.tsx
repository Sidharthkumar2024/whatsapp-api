"use client";

// Developer page: this month's public API calls (UTC month), errors and the
// share of each key. There is no monthly allowance on plans, so this shows
// use, not a limit; per-minute limits stay on each key.

import { useEffect, useState } from "react";
import { api } from "../lib/api";

interface ApiMonthUsage {
  since: string;
  total: number;
  errors: number;
  byKey: Array<{ apiKeyId: string; name: string; count: number }>;
}

export function ApiUsageMeter() {
  const [usage, setUsage] = useState<ApiMonthUsage | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    api.get<ApiMonthUsage>("/api/v1/api-keys/usage-month", { signal: controller.signal })
      .then(setUsage)
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, []);

  if (failed) return null;
  const month = usage ? new Date(usage.since).toLocaleDateString(undefined, { timeZone: "UTC", month: "long", year: "numeric" }) : "";
  const errorRate = usage && usage.total ? Math.round((usage.errors / usage.total) * 100) : 0;

  return (
    <section aria-label="API calls this month" className="mb-5 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 text-sm">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--nx-subtle)]">API calls · {month || "this month"}</p>
          <p className="mt-1 text-2xl font-extrabold tabular-nums tracking-tight text-[var(--nx-text)]">{usage ? usage.total.toLocaleString() : "—"}</p>
        </div>
        {usage && (
          <p className={`text-xs font-medium ${usage.errors ? "text-red-700 dark:text-red-300" : "text-[var(--nx-muted)]"}`}>
            {usage.errors.toLocaleString()} errors{usage.total ? ` (${errorRate}%)` : ""}
          </p>
        )}
      </div>
      {usage && usage.byKey.length > 0 && (
        <ul className="mt-3 space-y-2">
          {usage.byKey.map((key) => {
            const share = usage.total ? (key.count / usage.total) * 100 : 0;
            return (
              <li key={key.apiKeyId}>
                <div className="flex justify-between gap-2 text-xs">
                  <span className="truncate font-semibold text-[var(--nx-text)]">{key.name}</span>
                  <span className="tabular-nums text-[var(--nx-muted)]">{key.count.toLocaleString()}</span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[var(--nx-surface-raised)]" aria-hidden="true">
                  <div className="h-full rounded-full bg-[var(--nx-console-accent,#16a34a)]" style={{ width: `${Math.max(2, share)}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {usage && usage.total === 0 && <p className="mt-2 text-xs text-[var(--nx-muted)]">No API calls yet this month.</p>}
      <p className="mt-3 text-[11px] text-[var(--nx-subtle)]">Counted from the 1st of the month (UTC). Each key also has its own per-minute limit.</p>
    </section>
  );
}
