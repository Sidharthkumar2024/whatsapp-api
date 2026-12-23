// Number cards for console screens: a label, a big value, a short note and an
// optional mini chart (bars or a trend line) drawn from real data only.

import type { LucideIcon } from "lucide-react";

export interface KpiCardProps {
  label: string;
  value: string;
  note?: string;
  Icon?: LucideIcon;
  /** Small chart: values only, drawn to scale. Omit when there is no data. */
  series?: readonly number[];
  chart?: "bars" | "line";
  /** Highlight the last bar or point in green. */
  accentLast?: boolean;
}

function MiniBars({ series, accentLast }: { series: readonly number[]; accentLast?: boolean }) {
  const max = Math.max(...series, 0);
  return (
    <svg aria-hidden="true" viewBox={`0 0 ${series.length * 6} 24`} preserveAspectRatio="none" className="h-6 w-20 min-w-0">
      {series.map((v, i) => {
        const h = max > 0 ? Math.max(2, (v / max) * 24) : 2;
        const last = accentLast && i === series.length - 1;
        return <rect key={i} x={i * 6} y={24 - h} width={4} height={h} rx={1} fill={last ? "var(--nx-console-accent, #16a34a)" : "currentColor"} opacity={last ? 1 : 0.28} />;
      })}
    </svg>
  );
}

function MiniLine({ series }: { series: readonly number[] }) {
  const max = Math.max(...series, 0);
  const min = Math.min(...series, 0);
  const span = max - min || 1;
  const step = series.length > 1 ? 80 / (series.length - 1) : 0;
  const points = series.map((v, i) => `${(i * step).toFixed(1)},${(22 - ((v - min) / span) * 20).toFixed(1)}`).join(" ");
  return (
    <svg aria-hidden="true" viewBox="0 0 80 24" preserveAspectRatio="none" className="h-6 w-20 min-w-0">
      <polyline points={points} fill="none" stroke="var(--nx-console-accent, #16a34a)" strokeWidth={1.6} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

export function KpiCard({ label, value, note, Icon, series, chart = "bars", accentLast = false }: KpiCardProps) {
  const hasChart = !!series && series.length > 1 && series.some((v) => v !== 0);
  return (
    <div className="min-w-0 rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--nx-subtle)]">{label}</p>
        {Icon && <Icon aria-hidden="true" className="h-4 w-4 text-[var(--nx-console-accent,#16a34a)]" />}
      </div>
      <div className="mt-2 flex items-end justify-between gap-2">
        <p className="shrink-0 text-2xl font-extrabold tracking-tight text-[var(--nx-text)] tabular-nums">{value}</p>
        {hasChart && (
          <span className="flex min-w-0 text-[var(--nx-text)]">
            {chart === "line" ? <MiniLine series={series!} /> : <MiniBars series={series!} accentLast={accentLast} />}
          </span>
        )}
      </div>
      {note && <p className="mt-1 text-xs text-[var(--nx-muted)]">{note}</p>}
    </div>
  );
}

/** A responsive row of number cards. */
export function KpiRow({ items, label }: { items: readonly KpiCardProps[]; label: string }) {
  return (
    <section aria-label={label} className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
      {items.map((item) => <KpiCard key={item.label} {...item} />)}
    </section>
  );
}
