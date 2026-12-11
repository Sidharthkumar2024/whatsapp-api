"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { AuthUserPublic, UserRole } from "@nexaflow/shared";
import { ApiClientError, AUTH_TOKEN_CHANGED_EVENT, fetchMeFull, getBrowserAccessToken, logout, tokenStore, captureBrowserSession, browserSessionIsCurrent } from "../lib/api";
import { useAuthRecovery } from "../components/AuthRecoveryProvider";
import { billingDestinationForRole, type BillingIntent } from "../lib/billingIntent";
import { inboxDestination, isPlatformSessionOrigin, loginHref, navigatePlatform, platformAppHref, platformPathHost } from "../lib/platformOrigins";

type RoleName =
  | "SUPER_ADMIN"
  | "WHITE_LABEL_ADMIN"
  | "BUSINESS_ADMIN"
  | "TEAM_LEAD"
  | "AGENT";

export function useAuth(opts: { required?: boolean; roles?: RoleName[] } = {}) {
  const router = useRouter();
  const required = opts.required;
  const roles = opts.roles;
  const rolesKey = roles?.join(",");
  const [user, setUser] = useState<AuthUserPublic | null>(null);
  const [access, setAccess] = useState<{ permissions: string[] } | null>(null);
  const [features, setFeatures] = useState<Record<string, boolean> | null>(
    null,
  );
  const [products, setProducts] = useState<Record<string, boolean> | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const recovery = useAuthRecovery();

  useEffect(() => {
    let cancelled = false;
    let settled = false;
    let terminal = false;
    const session = captureBrowserSession();
    const recoveryKey = Symbol("auth recovery");
    const reset = () => { setUser(null); setAccess(null); setFeatures(null); setProducts(null); setLoading(true); };
    const reload = () => { if (!cancelled) { recovery.clear(recoveryKey); reset(); setAttempt(value => value + 1); } };
    const accountChanged = () => {
      // A successful anonymous cookie bootstrap updates its own origin snapshot
      // after the access promise resolves; do not cancel that legitimate handoff.
      if (terminal || browserSessionIsCurrent(session)) return;
      const replacement = captureBrowserSession();
      if (!replacement.access && !replacement.refresh) {
        reset(); recovery.clear(recoveryKey);
        // A renewal's own confirmed clear receipt is adopted after its promise
        // resolves. Do not start another cookie bootstrap during that handoff.
        if (settled) { terminal = true; setLoading(false); if (required) navigatePlatform(loginTarget(), router.replace); }
      } else if (settled || session.identity !== null) reload();
    };
    window.addEventListener(AUTH_TOKEN_CHANGED_EVENT, accountChanged);
    window.addEventListener("storage", accountChanged);
    const loginTarget = () => {
      const { pathname, search } = window.location;
      if (pathname.startsWith("/partner/")) {
        const portal = new URLSearchParams(search).get("portal") === "reseller" ? "reseller" : "partner";
        return loginHref(`/login?portal=${portal}`);
      }
      return loginHref(isPlatformSessionOrigin() && platformPathHost(pathname) === "inbox" ? "/login?continue=inbox" : "/login");
    };
    reset();
    void (async () => {
      try {
        const platform = isPlatformSessionOrigin();
        const authGate = { acceptSessionClear: true, reportTemporaryFailures: true, acceptSamePrincipalReattachment: true };
        const access = await getBrowserAccessToken(false, session, authGate);
        if (cancelled || !browserSessionIsCurrent(session)) return;
        let me = access ? await fetchMeFull(platform ? { token: access, session } : undefined) : null;
        if (!me && access && platform && !cancelled && browserSessionIsCurrent(session)) {
          const renewed = await getBrowserAccessToken(true, session, authGate);
          if (renewed && !cancelled) me = await fetchMeFull({ token: renewed, session });
        }
        if (cancelled || !browserSessionIsCurrent(session)) return;
        if (!me) {
          terminal = true;
          if (tokenStore.getAccess() !== null || tokenStore.getRefresh() !== null) tokenStore.clear();
          setLoading(false);
          if (required) navigatePlatform(loginTarget(), router.replace);
          return;
        }
        if (rolesKey !== undefined && !rolesKey.split(",").includes(me.user.role)) {
          terminal = true;
          setLoading(false);
          navigatePlatform(platformAppHref(roleHome(me.user.role, me.user.partnerRole)), router.replace);
          return;
        }
        setUser(me.user);
        setAccess(me.access ?? null);
        setFeatures(me.features ?? null);
        setProducts(me.products ?? null);
        setLoading(false);
      } catch (error) {
        if (cancelled || !browserSessionIsCurrent(session)) return;
        reset();
        if (required) {
          const wait = error instanceof ApiClientError ? error.retryAfterSeconds : undefined;
          recovery.show(recoveryKey, { session, retryAt: Date.now() + Math.max(0, wait ?? 0) * 1000,
            message: error instanceof ApiClientError && error.code === "AUTH_UNAVAILABLE" ? error.message : "Session verification is temporarily unavailable. Please retry.", retry: reload });
        } else setLoading(false);
      } finally {
        settled = true;
        if (!cancelled && !terminal && !browserSessionIsCurrent(session)) {
          const replacement = captureBrowserSession();
          if (!replacement.access && !replacement.refresh) {
            terminal = true; setLoading(false); if (required) navigatePlatform(loginTarget(), router.replace);
          } else reload();
        }
      }
    })();
    return () => {
      cancelled = true;
      recovery.clear(recoveryKey);
      window.removeEventListener(AUTH_TOKEN_CHANGED_EVENT, accountChanged);
      window.removeEventListener("storage", accountChanged);
    };
  }, [required, rolesKey, router, attempt, recovery]);

  return {
    user,
    access,
    features,
    products,
    loading,
    signOut: () => logout()
      .then(() => { if (!tokenStore.getAccess()) navigatePlatform(loginHref(), router.push); })
      .catch(() => window.alert("Unable to sign out of your browser session. Please try again.")),
  };
}

export function signInDestination(user: AuthUserPublic, billingIntent: BillingIntent, inboxRequested = false): string {
  const fallback = inboxDestination(user.role, inboxRequested) ?? roleHome(user.role, user.partnerRole);
  const destination = platformAppHref(billingDestinationForRole(user.role, billingIntent, fallback));
  if (destination.startsWith("https://")) {
    const url = new URL(destination);
    url.searchParams.set("welcome", "1");
    return url.href;
  }
  try { window.sessionStorage.setItem("nx_login_welcome", "1"); } catch { /* Welcome is optional. */ }
  return destination;
}

export function roleHome(
  role: UserRole,
  partnerRole?: "OWNER" | "ADMIN" | "STAFF" | null,
): string {
  switch (role) {
    case "SUPER_ADMIN":
      return "/dashboard";
    case "WHITE_LABEL_ADMIN":
      return partnerRole === "STAFF"
        ? "/partner/tickets"
        : "/partner/dashboard";
    case "BUSINESS_ADMIN":
    case "TEAM_LEAD":
      return "/dashboard";
    case "AGENT":
      return "/agent/home";
    default:
      return "/";
  }
}
