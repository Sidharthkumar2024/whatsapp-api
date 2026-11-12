"use client";

import { Activity, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ApiClientError } from "../lib/api";
import { fetchNumberHealth, HealthResult, type HealthCheck } from "./WabaNumbersPanel";

export function HomeNumberHealth({ numberId }: { numberId: string }) {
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
  return (
    <section aria-labelledby="home-number-health" className="nx-surface mt-5 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-800">
            <Activity size={17} aria-hidden="true" />
          </span>
          <div>
            <h2 id="home-number-health" className="font-semibold text-[var(--nx-text)]">Selected number health</h2>
            <p className="mt-1 text-sm text-[var(--nx-muted)]">Check the messaging status and quality reported by Meta.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/whatsapp-settings#whatsapp-numbers" className="nx-workspace-button min-h-9">Manage numbers</Link>
          <button type="button" disabled={checking} onClick={() => void recheck()} className="nx-workspace-button min-h-9">
            <RefreshCw aria-hidden="true" size={15} />
            {checking ? "Checking…" : check ? "Recheck now" : "Check Meta health"}
          </button>
        </div>
      </div>
      {check && <div className="mt-4 border-t border-[var(--nx-border)] pt-4"><HealthResult check={check} /></div>}
    </section>
  );
}
