"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { AuthUserPublic, UserRole } from "@nexaflow/shared";
import { fetchMeFull, getBrowserAccessToken, logout, tokenStore, captureBrowserSession, browserSessionIsCurrent } from "../lib/api";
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

  useEffect(() => {
    let cancelled = false;
    const loginTarget = () => {
      const { pathname, search } = window.location;
      if (pathname.startsWith("/partner/")) {
        const portal = new URLSearchParams(search).get("portal") === "reseller" ? "reseller" : "partner";
        return loginHref(`/login?portal=${portal}`);
      }
      return loginHref(isPlatformSessionOrigin() && platformPathHost(pathname) === "inbox" ? "/login?continue=inbox" : "/login");
    };
    (async () => {
      const session = captureBrowserSession();
      const platform = isPlatformSessionOrigin();
      const authGate = { acceptSessionClear: true };
      const access = await getBrowserAccessToken(false, session, authGate);
      if (cancelled || !browserSessionIsCurrent(session)) return;
      let me = access ? await fetchMeFull(platform ? { token: access, session } : undefined) : null;
      if (!me && access && platform && !cancelled && browserSessionIsCurrent(session)) {
        const renewed = await getBrowserAccessToken(true, session, authGate);
        if (renewed && !cancelled) me = await fetchMeFull({ token: renewed, session });
      }
      if (cancelled || !browserSessionIsCurrent(session)) return;
      if (!me) {
        if (tokenStore.getAccess() !== null || tokenStore.getRefresh() !== null) tokenStore.clear();
        setLoading(false);
        if (required) navigatePlatform(loginTarget(), router.replace);
        return;
      }
      if (roles && !roles.includes(me.user.role as RoleName)) {
        setLoading(false);
        navigatePlatform(platformAppHref(roleHome(me.user.role, me.user.partnerRole)), router.replace);
        return;
      }
      setUser(me.user);
      setAccess(me.access ?? null);
      setFeatures(me.features ?? null);
      setProducts(me.products ?? null);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [required, rolesKey, router]);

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
