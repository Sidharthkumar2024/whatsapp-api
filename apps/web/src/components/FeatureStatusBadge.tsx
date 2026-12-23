import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { featureStatusLabel, type FeatureDiscoveryStatus } from "../lib/featureDiscovery";

const cn = (...values: ClassValue[]) => twMerge(clsx(values));

export function FeatureStatusBadge({ status, compact = false }: { status: FeatureDiscoveryStatus; compact?: boolean }) {
  return <span className={cn(
    "inline-flex shrink-0 items-center rounded-full border px-2 py-1 text-xs font-medium leading-none",
    status === "beta" ? "border-amber-200 bg-amber-50 text-amber-800" : "border-slate-200 bg-slate-100 text-slate-700",
    compact && "px-1.5 py-0.5 text-[10px]",
  )}>{featureStatusLabel(status)}</span>;
}
