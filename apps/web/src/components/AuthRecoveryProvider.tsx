"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { Fragment, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AUTH_TOKEN_CHANGED_EVENT, browserSessionIsCurrent, captureBrowserSession, type BrowserSessionSnapshot } from "../lib/api";
import { SessionIdleBoundary } from "./SessionIdleBoundary";
import { usePortalAppearance } from "./PortalAppearance";
import "../styles/console.css";

interface Recovery {
  session: BrowserSessionSnapshot;
  message: string;
  retryAt: number;
  retry: () => void;
}
interface RecoveryActions { show: (key: symbol, value: Recovery) => void; clear: (key: symbol) => void }
const AuthRecoveryContext = createContext<RecoveryActions>({ show: () => undefined, clear: () => undefined });
export const useAuthRecovery = () => useContext(AuthRecoveryContext);

/** A locked auth gate needs recovery before any portal shell can be rendered. */
export function AuthRecoveryProvider({ children }: { children: ReactNode }) {
  const [entries, setEntries] = useState<Map<symbol, Recovery>>(() => new Map());
  const [principalGeneration, setPrincipalGeneration] = useState(0);
  const lastPrincipal = useRef<string | null>(null);
  const show = useCallback((key: symbol, value: Recovery) => setEntries(previous => new Map(previous).set(key, value)), []);
  const clear = useCallback((key: symbol) => setEntries(previous => {
    if (!previous.has(key)) return previous;
    const next = new Map(previous); next.delete(key); return next;
  }), []);
  const actions = useMemo(() => ({ show, clear }), [show, clear]);
  useEffect(() => {
    lastPrincipal.current = captureBrowserSession().identity;
    const prune = () => {
      const identity = captureBrowserSession().identity;
      // Page-owned lists, dialogs and drafts must not survive a verified-account
      // replacement. Token rotation and anonymous cookie bootstrap keep state;
      // a confirmed clear must not remount and restart cookie authentication.
      if (identity !== null) {
        if (lastPrincipal.current !== null && lastPrincipal.current !== identity) setPrincipalGeneration(value => value + 1);
        lastPrincipal.current = identity;
      }
      setEntries(previous => {
        const next = new Map([...previous].filter(([, entry]) => browserSessionIsCurrent(entry.session)));
        return next.size === previous.size ? previous : next;
      });
    };
    window.addEventListener(AUTH_TOKEN_CHANGED_EVENT, prune);
    window.addEventListener("storage", prune);
    return () => { window.removeEventListener(AUTH_TOKEN_CHANGED_EVENT, prune); window.removeEventListener("storage", prune); };
  }, []);
  const entry = entries.values().next().value as Recovery | undefined;
  return <AuthRecoveryContext.Provider value={actions}><Fragment key={principalGeneration}><SessionIdleBoundary>{children}</SessionIdleBoundary></Fragment>{entry && <RecoveryDialog recovery={entry} />}</AuthRecoveryContext.Provider>;
}

function RecoveryDialog({ recovery }: { recovery: Recovery }) {
  const { dark } = usePortalAppearance();
  const [now, setNow] = useState(Date.now);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    let timer: number | undefined;
    const tick = () => {
      setNow(Date.now());
      if (Date.now() >= recovery.retryAt && timer !== undefined) window.clearInterval(timer);
    };
    tick();
    if (Date.now() < recovery.retryAt) timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [recovery]);
  const remaining = Math.max(0, Math.ceil((recovery.retryAt - now) / 1000));
  return <Dialog.Root open>
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-[1000] bg-black/50" />
      <Dialog.Content role="alertdialog" data-testid="auth-recovery" data-portal-appearance={dark ? "dark" : "light"}
        onEscapeKeyDown={event => event.preventDefault()} onInteractOutside={event => event.preventDefault()}
        onOpenAutoFocus={event => { event.preventDefault(); heading.current?.focus(); }}
        className="nx-console fixed left-1/2 top-1/2 z-[1001] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-[var(--nx-border)] p-6 text-[var(--nx-text)] shadow-xl">
        <Dialog.Title asChild><h2 ref={heading} tabIndex={-1} className="text-lg font-semibold outline-none">Session check unavailable</h2></Dialog.Title>
        <Dialog.Description className="mt-2 text-sm text-[var(--nx-muted)]">Your sign-in and saved drafts are unchanged. Workspace access stays locked until the session is verified.</Dialog.Description>
        <p role="status" className={`mt-4 text-sm ${dark ? "text-red-300" : "text-red-700"}`}>{recovery.message}</p>
        {remaining > 0 && <p className="mt-2 text-sm text-[var(--nx-muted)]">Retry in {remaining} {remaining === 1 ? "second" : "seconds"}.</p>}
        <button type="button" disabled={remaining > 0} className="nx-workspace-button-primary mt-5 min-h-10 rounded-xl border px-4 py-2 text-sm font-semibold disabled:opacity-60"
          onClick={() => { if (Date.now() >= recovery.retryAt && browserSessionIsCurrent(recovery.session)) recovery.retry(); }}>Retry session check</button>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
