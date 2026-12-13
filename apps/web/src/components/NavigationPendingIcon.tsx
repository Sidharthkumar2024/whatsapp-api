"use client";

import { useLinkStatus } from "next/link";
import { Loader2, type LucideIcon } from "lucide-react";

/** Stays the same size while a client-side Link waits for its next route. */
export function NavigationPendingIcon({ icon: Icon, className }: { icon: LucideIcon; className?: string }) {
  const { pending } = useLinkStatus();
  return (
    <span className={`inline-flex shrink-0 ${className ?? ""}`}>
      {pending
        ? <Loader2 aria-hidden="true" className="h-full w-full motion-safe:animate-spin" />
        : <Icon aria-hidden="true" className="h-full w-full" />}
      {pending && <span role="status" className="sr-only">Opening page…</span>}
    </span>
  );
}
