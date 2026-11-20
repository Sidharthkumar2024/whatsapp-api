import { platformOriginsFor, type AuthTokens } from "@nexaflow/shared";
import { API_BASE, api, fetchMeFull, saveSignInTokens, tokenStore, captureBrowserSession, assertBrowserSessionCurrent, type BrowserSessionSnapshot } from "./api";
import type { BillingIntent } from "./billingIntent";
import { PRODUCT_NAME } from "./brand";
import { signInDestination } from "../hooks/useAuth";

const FLOW_KEY = "nx_google_login_flow";
const TWO_FACTOR_KEY = "nx_google_login_2fa";
const SIGNUP_INTENT_KEY = "nx_google_signup_intent";

interface BrowserFlow {
  verifier: string;
  mode: "login" | "link" | "signup";
  billingIntent: BillingIntent;
  inboxRequested?: boolean;
}

export interface GoogleTwoFactor {
  pendingToken: string;
  method: "EMAIL" | "TOTP";
}

interface GoogleAvailability {
  enabled: boolean;
  startUrl: string;
  webOrigin: string;
  linkOrigin?: string;
  signupEnabled?: boolean;
  signupOrigin?: string;
}

function readGoogleAvailability() {
  return api.get<GoogleAvailability>("/api/v1/auth/google/enabled", { auth: false, cache: "no-store" });
}

export async function getGoogleLoginAvailability(mode: "login" | "link" = "login"): Promise<string | null> {
  const { enabled, startUrl, webOrigin, linkOrigin } = await readGoogleAvailability();
  return enabled && (mode === "link" ? linkOrigin ?? webOrigin : webOrigin) === window.location.origin ? startUrl : null;
}

export async function getGoogleSignupAvailability(page: "signup" | "login") {
  const { signupEnabled, signupOrigin, webOrigin, startUrl } = await readGoogleAvailability();
  const currentOrigin = window.location.origin;
  if (!signupEnabled || currentOrigin !== (page === "signup" ? signupOrigin : webOrigin)) return null;
  const platform = platformOriginsFor(currentOrigin);
  if (webOrigin !== (platform?.login ?? currentOrigin) || signupOrigin !== (platform?.signup ?? currentOrigin)) return null;

  const start = new URL(startUrl);
  if (start.origin !== (platform?.api ?? new URL(API_BASE).origin) || start.username || start.password ||
      start.search || start.hash || start.pathname !== "/api/v1/auth/google") return null;
  return { startUrl, webOrigin };
}

export function googleSignupBillingIntent(intent: BillingIntent): BillingIntent {
  const plan = intent.billing ? intent.plan?.trim() : null;
  return { billing: intent.billing, plan: plan && plan.length <= 80 ? plan : null };
}

export function saveGoogleSignupIntent(intent: BillingIntent) {
  try {
    window.sessionStorage.setItem(SIGNUP_INTENT_KEY, JSON.stringify({ intent, expiresAt: Date.now() + 10 * 60_000 }));
  } catch {
    // Storage restrictions should not prevent opening Google.
  }
}

export function consumeGoogleSignupIntent(): BillingIntent | null {
  try {
    const raw = window.sessionStorage.getItem(SIGNUP_INTENT_KEY);
    window.sessionStorage.removeItem(SIGNUP_INTENT_KEY);
    if (!raw) return null;
    const { intent, expiresAt } = JSON.parse(raw) as { intent: BillingIntent; expiresAt: number };
    return expiresAt > Date.now() ? googleSignupBillingIntent(intent) : null;
  } catch {
    return null;
  }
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
  const session = captureBrowserSession();
  const challenge = await beginGoogleBrowserFlow("link");
  assertBrowserSessionCurrent(session);
  const { ticket, startUrl } = await api.post<{ ticket: string; startUrl: string }>(
    "/api/v1/auth/google/link", { password, challenge },
  );
  assertBrowserSessionCurrent(session);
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

type StoredGoogleTwoFactor = GoogleTwoFactor & {
  billingIntent: BillingIntent; inboxRequested?: boolean; sessionStamp: string;
};

// Persist only a digest of the originating context, never another copy of its
// access/refresh credentials. Identified sessions may rotate their tokens.
async function googleSessionStamp(session: BrowserSessionSnapshot): Promise<string> {
  const value = session.identity === null ? [null, session.access, session.refresh] : [session.identity];
  const digest = await window.crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function saveGoogleTwoFactor(
  challenge: GoogleTwoFactor, billingIntent: BillingIntent, inboxRequested?: boolean,
  session = captureBrowserSession(),
) {
  assertBrowserSessionCurrent(session);
  const sessionStamp = await googleSessionStamp(session);
  assertBrowserSessionCurrent(session);
  window.sessionStorage.setItem(TWO_FACTOR_KEY, JSON.stringify({ ...challenge, billingIntent, inboxRequested, sessionStamp }));
}

export function readGoogleTwoFactor(): StoredGoogleTwoFactor | null {
  try {
    const raw = window.sessionStorage.getItem(TWO_FACTOR_KEY);
    const challenge = raw ? JSON.parse(raw) as StoredGoogleTwoFactor : null;
    return challenge && typeof challenge.sessionStamp === "string" ? challenge : null;
  } catch { return null; }
}

export async function assertGoogleTwoFactorSession(challenge: StoredGoogleTwoFactor, session: BrowserSessionSnapshot) {
  assertBrowserSessionCurrent(session);
  const stamp = await googleSessionStamp(session);
  assertBrowserSessionCurrent(session);
  if (stamp !== challenge.sessionStamp) throw new Error("Your sign-in session changed. Please sign in again.");
}

export function clearGoogleTwoFactor(pendingToken?: string) {
  if (pendingToken && readGoogleTwoFactor()?.pendingToken !== pendingToken) return;
  window.sessionStorage.removeItem(TWO_FACTOR_KEY);
}

export async function completeGoogleSession(
  tokens: AuthTokens,
  billingIntent: BillingIntent,
  inboxRequested?: boolean,
  session = captureBrowserSession(),
): Promise<string> {
  await saveSignInTokens(tokens, session);
  const me = await fetchMeFull();
  assertBrowserSessionCurrent(session);
  if (!me) {
    tokenStore.clear();
    throw new Error(`Your ${PRODUCT_NAME} session could not be loaded.`);
  }
  return signInDestination(me.user, billingIntent, inboxRequested);
}
