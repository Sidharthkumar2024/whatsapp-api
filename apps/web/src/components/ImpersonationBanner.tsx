"use client";

// Persistent banner shown across every page when the active token has
// an `actorUserId` claim. The banner is the UI signal that the
// operator is operating *as* another user — and the only way out is
// the "Return to admin" button (or token expiry, which falls back to
// the parked admin refresh token).

import { useEffect, useState } from "react";
import { Clock3, ShieldCheck } from "lucide-react";
import {
  AUTH_TOKEN_CHANGED_EVENT,
  exitImpersonation,
  tokenStore,
} from "../lib/api";
import { decodeJwtPayload } from "../lib/jwtDecode";

interface BannerInfo {
  actorRole?: string;
  supportAccessGrantId?: string;
  expiresAt?: number;
}

function readBannerInfo(): BannerInfo | null {
  const token = tokenStore.getAccess();
  const payload = decodeJwtPayload(token);
  if (!payload?.actorUserId) return null;
  return {
    actorRole:
      typeof payload.actorRole === "string" ? payload.actorRole : undefined,
    supportAccessGrantId:
      typeof payload.supportAccessGrantId === "string"
        ? payload.supportAccessGrantId
        : undefined,
    expiresAt: typeof payload.exp === "number" ? payload.exp * 1000 : undefined,
  };
}

export function ImpersonationBanner() {
  const [info, setInfo] = useState<BannerInfo | null>(null);
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    // Read on mount; localStorage doesn't fire events for our own
    // writes, so we also poll on a long interval as a safety net.
    setInfo(readBannerInfo());
    const onStorage = () => setInfo(readBannerInfo());
    window.addEventListener("storage", onStorage);
    window.addEventListener(AUTH_TOKEN_CHANGED_EVENT, onStorage);
    const interval = window.setInterval(
      () => setInfo(readBannerInfo()),
      30_000,
    );
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(AUTH_TOKEN_CHANGED_EVENT, onStorage);
      window.clearInterval(interval);
    };
  }, []);

  if (!info) return null;

  const handleExit = async () => {
    setExiting(true);
    try {
      await exitImpersonation();
    } finally {
      // Hard reload so every component re-reads the now-restored
      // admin token from localStorage. Simpler + safer than threading
      // state changes through useAuth + every fetched view.
      window.location.href =
        info.actorRole === "WHITE_LABEL_ADMIN"
          ? "/partner/customers"
          : "/tenants";
    }
  };

  return (
    <div
      role="alert"
      aria-live="polite"
      className="sticky top-0 z-[70] flex items-center justify-between gap-3 border-b border-amber-300 bg-amber-50 px-3 py-2 text-amber-950 shadow-[0_8px_24px_rgba(146,95,15,.08)] sm:px-5"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-white px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.18em]">
          <ShieldCheck className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">
            {info.supportAccessGrantId
              ? "Customer-approved support"
              : "Admin support session"}
          </span>
          <span className="sm:hidden">Support mode</span>
        </span>
        <span className="hidden text-xs text-amber-800 lg:inline">
          Customer workspace is open. Every action is audited and high-risk
          changes are blocked.
        </span>
        {info.expiresAt ? (
          <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-amber-800">
            <Clock3 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Expires</span>{" "}
            {new Date(info.expiresAt).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </span>
        ) : null}
      </div>
      <button
        type="button"
        onClick={() => void handleExit()}
        disabled={exiting}
        className="nx-button min-h-9 flex-shrink-0 border-amber-900 bg-amber-900 px-3 py-1.5 text-xs text-amber-50 hover:bg-amber-800"
      >
        {exiting ? (
          "Exiting…"
        ) : (
          <>
            <span className="sm:hidden">Exit</span>
            <span className="hidden sm:inline">Exit support session</span>
          </>
        )}
      </button>
    </div>
  );
}
