"use client";

// Which partner (if any) owns the custom domain this page is served on.
// One lookup per page load, shared by every caller.

import { useEffect, useState } from "react";
import { API_BASE } from "../lib/api";

export interface PartnerPortalBrand {
  name: string; logoUrl: string | null; logoDarkUrl: string | null; faviconUrl: string | null; primaryColor: string | null;
  loginTitle: string | null; loginSubtitle: string | null;
  supportEmail: string | null; supportPhone: string | null; supportWhatsapp: string | null;
  termsUrl: string | null; privacyUrl: string | null;
}
export type PartnerPortalStatus =
  | { found: false }
  | { found: true; asleep: boolean; signupsOpen: boolean; brand: PartnerPortalBrand };

let pending: Promise<PartnerPortalStatus> | null = null;

function lookup(): Promise<PartnerPortalStatus> {
  pending ??= fetch(`${API_BASE}/api/v1/public/portal-status?host=${encodeURIComponent(window.location.hostname)}`)
    .then((r) => (r.ok ? r.json() : null))
    .then((body) => (body?.data as PartnerPortalStatus | undefined) ?? { found: false as const })
    .catch(() => ({ found: false as const }));
  return pending;
}

/** null while loading. */
export function usePartnerPortal(): PartnerPortalStatus | null {
  const [status, setStatus] = useState<PartnerPortalStatus | null>(null);
  useEffect(() => {
    let active = true;
    void lookup().then((s) => { if (active) setStatus(s); });
    return () => { active = false; };
  }, []);
  return status;
}

export const safeHttpUrl = (u: string | null | undefined) => (u && /^https?:\/\//i.test(u) ? u : null);
