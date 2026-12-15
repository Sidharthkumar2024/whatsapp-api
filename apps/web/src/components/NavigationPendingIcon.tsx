"use client";

import { useLinkStatus } from "next/link";
import { type LucideIcon } from "lucide-react";
import { PageLoadingIndicator } from "./PageLoadingIndicator";

/** Stays the same size while a client-side Link waits for its next route. */
export function NavigationPendingIcon({ icon: Icon, className }: { icon: LucideIcon; className?: string }) {
  const { pending } = useLinkStatus();
  return (
    <span className={`inline-flex shrink-0 ${className ?? ""}`}>
      {pending
        ? <PageLoadingIndicator className="h-full w-full" />
        : <Icon aria-hidden="true" className="h-full w-full" />}
    </span>
  );
}
