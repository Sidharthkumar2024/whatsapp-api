"use client";

import { Activity, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api, ApiClientError } from "../lib/api";
import { fetchNumberHealth, HealthResult, type HealthCheck } from "./WabaNumbersPanel";
import { limitLabel, QUALITY } from "./numbers/labels";

type HomeNumber = {
  id: string;
  label: string | null;
  displayPhoneNumber: string | null;
  status: string;
  isPrimary?: boolean;
  hasOwnToken?: boolean;
  qualityRating?: string | null;
  messagingLimitTier?: string | null;
};

export function HomeNumberHealth({ numberId, number }: { numberId: string; number?: HomeNumber }) {
  const [check, setCheck] = useState<HealthCheck | null>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function recheck() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setCheck({ state: "checking" });
    try {
      const data = await fetchNumberHealth(numberId, controller.signal);
      if (!controller.signal.aborted) setCheck({ state: "result", data });
    } catch (error) {
      if (!controller.signal.aborted) {
        setCheck({ state: "error", message: error instanceof ApiClientError ? error.message : "Unable to check Meta health." });
      }
    } finally {
      request.current = null;
    }
  }

  const checking = check?.state === "checking";
  const live = check?.state === "result" && check.data.status === "available" ? check.data : null;
  const rating = live?.qualityRating ?? number?.qualityRating;
  const quality = rating ? QUALITY[rating] : undefined;
  const messagingRestricted = live?.messagingStatus === "LIMITED" || live?.messagingStatus === "BLOCKED";
  const needsAttention = number?.status !== "DISABLED" && (rating === "YELLOW" || rating === "RED" || messagingRestricted);
  return (
    <section aria-labelledby="home-number-health" className="nx-card mb-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-800">
            <Activity size={17} aria-hidden="true" />
          </span>
          <div>
            <h2 id="home-number-health" className="font-semibold text-[var(--nx-text)]">Selected number health</h2>
            <p className="mt-1 text-sm text-[var(--nx-muted)]">{[number?.label, number?.displayPhoneNumber].filter(Boolean).join(" · ") || "Messaging status and quality from Meta"}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/whatsapp-numbers/${encodeURIComponent(numberId)}`} className="nx-workspace-button min-h-9">Number details</Link>
          <button type="button" disabled={checking} onClick={() => void recheck()} className="nx-workspace-button min-h-9">
            <RefreshCw aria-hidden="true" size={15} />
            {checking ? "Checking…" : check ? "Recheck now" : "Check Meta health"}
          </button>
        </div>
      </div>
      {needsAttention && (
        <div className="mt-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-warning-soft)] p-3 text-sm text-[var(--nx-text)]">
          <p className="font-semibold">Needs attention</p>
          <p className="mt-1">{messagingRestricted ? "Meta reports a messaging restriction" : quality?.label}. Review number health before your next campaign.</p>
        </div>
      )}
      <p className="mt-3 text-sm text-[var(--nx-muted)]">{quality && !needsAttention ? `${quality.label} · ` : ""}{limitLabel(live?.messagingLimit ?? number?.messagingLimitTier ?? null)}</p>
      {check && <div className="mt-4 border-t border-[var(--nx-border)] pt-4"><HealthResult check={check} /></div>}
    </section>
  );
}

export function useHomeNumbers(tenantId: string | null, enabled: boolean, includeCapacity = true) {
  const [numberResult, setNumberResult] = useState<{ tenantId: string; numbers: HomeNumber[] } | null>(null);
  const [capacityResult, setCapacityResult] = useState<{ tenantId: string; limit: number | null; used: number } | null>(null);
  useEffect(() => {
    if (!tenantId || !enabled) return;
    const controller = new AbortController();
    void api.get<HomeNumber[]>("/api/v1/whatsapp/numbers", { signal: controller.signal })
      .then((numbers) => {
        if (!controller.signal.aborted) setNumberResult({ tenantId, numbers });
      })
      .catch(() => undefined);
    if (includeCapacity) void api.get<{ limit: number | null; used: number }>("/api/v1/whatsapp/numbers/capacity", { signal: controller.signal })
      .then((capacity) => {
        if (!controller.signal.aborted) setCapacityResult({ tenantId, ...capacity });
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [tenantId, enabled, includeCapacity]);
  return {
    numbers: enabled && numberResult?.tenantId === tenantId ? numberResult.numbers : null,
    capacity: enabled && capacityResult?.tenantId === tenantId ? capacityResult : null,
  };
}
