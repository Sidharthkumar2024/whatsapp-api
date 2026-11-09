import { api, fetchMeFull, saveSignInTokens, tokenStore } from "./api";
import type { BillingIntent } from "./billingIntent";
import { PRODUCT_NAME } from "./brand";
import type { AuthTokens } from "@nexaflow/shared";
import { signInDestination } from "../hooks/useAuth";

const FLOW_KEY = "nx_google_login_flow";
const TWO_FACTOR_KEY = "nx_google_login_2fa";

interface BrowserFlow {
  verifier: string;
  mode: "login" | "link";
  billingIntent: BillingIntent;
  inboxRequested?: boolean;
}

export interface GoogleTwoFactor {
  pendingToken: string;
  method: "EMAIL" | "TOTP";
}

export async function getGoogleLoginAvailability(mode: BrowserFlow["mode"] = "login"): Promise<string | null> {
  const { enabled, startUrl, webOrigin, linkOrigin } = await api.get<{
    enabled: boolean;
    startUrl: string;
    webOrigin: string;
    linkOrigin?: string;
  }>("/api/v1/auth/google/enabled", { auth: false, cache: "no-store" });
  return enabled && (mode === "link" ? linkOrigin ?? webOrigin : webOrigin) === window.location.origin ? startUrl : null;
}

function base64Url(bytes: Uint8Array) {
  return window.btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function beginGoogleBrowserFlow(
  mode: BrowserFlow["mode"],
  billingIntent: BillingIntent = { billing: false, plan: null },
  inboxRequested = false,
): Promise<string> {
  if (!window.crypto.subtle) throw new Error("Google sign-in requires HTTPS or localhost.");
  const verifier = base64Url(window.crypto.getRandomValues(new Uint8Array(32)));
  const digest = await window.crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const challenge = base64Url(new Uint8Array(digest));
  window.sessionStorage.setItem(FLOW_KEY, JSON.stringify({ verifier, mode, billingIntent, inboxRequested }));
  return challenge;
}

export function consumeGoogleBrowserFlow(mode: BrowserFlow["mode"]): BrowserFlow | null {
  const raw = window.sessionStorage.getItem(FLOW_KEY);
  if (!raw) return null;
  const flow = JSON.parse(raw) as BrowserFlow;
  if (flow.mode !== mode) return null;
  window.sessionStorage.removeItem(FLOW_KEY);
  return flow;
}

export async function beginGoogleLink(password: string): Promise<void> {
  const challenge = await beginGoogleBrowserFlow("link");
  const { ticket, startUrl } = await api.post<{ ticket: string; startUrl: string }>(
    "/api/v1/auth/google/link", { password, challenge },
  );
  const form = document.createElement("form");
  form.method = "POST";
  form.action = startUrl;
  const input = document.createElement("input");
  input.type = "hidden";
  input.name = "ticket";
  input.value = ticket;
  form.append(input);
  document.body.append(form);
  form.submit();
}

export function saveGoogleTwoFactor(challenge: GoogleTwoFactor, billingIntent: BillingIntent, inboxRequested?: boolean) {
  window.sessionStorage.setItem(TWO_FACTOR_KEY, JSON.stringify({ ...challenge, billingIntent, inboxRequested }));
}

export function readGoogleTwoFactor(): (GoogleTwoFactor & { billingIntent: BillingIntent; inboxRequested?: boolean }) | null {
  const raw = window.sessionStorage.getItem(TWO_FACTOR_KEY);
  return raw ? JSON.parse(raw) : null;
}

export function clearGoogleTwoFactor() {
  window.sessionStorage.removeItem(TWO_FACTOR_KEY);
}

export async function completeGoogleSession(
  tokens: AuthTokens,
  billingIntent: BillingIntent,
  inboxRequested?: boolean,
): Promise<string> {
  await saveSignInTokens(tokens);
  const me = await fetchMeFull();
  if (!me) {
    tokenStore.clear();
    throw new Error(`Your ${PRODUCT_NAME} session could not be loaded.`);
  }
  return signInDestination(me.user, billingIntent, inboxRequested);
}
