import type { AuthTokens } from "@nexaflow/shared";
import type { PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/browser";
import { api, captureBrowserSession, assertBrowserSessionCurrent, type BrowserSessionSnapshot } from "./api";

const BASE = "/api/v1/auth/passkeys";
const publicRequest = { auth: false } as const;

export interface PasskeyRecord {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
}
interface PasskeyManagement {
  keys: PasskeyRecord[];
  canManage: boolean;
  limit: number;
}
export interface PasskeyFactor {
  pendingToken: string;
  method: "TOTP" | "EMAIL";
  verifier: string;
  session: BrowserSessionSnapshot;
}
type SignInResult = { tokens: AuthTokens } | Omit<PasskeyFactor, "verifier" | "session">;
interface CurrentProof { password: string; code?: string }

export function supportsPasskeys() {
  return typeof window !== "undefined" && window.isSecureContext && typeof window.PublicKeyCredential === "function";
}

export async function passkeysAvailable(purpose: "login" | "management") {
  if (!window.isSecureContext || (purpose === "login" && !supportsPasskeys())) return false;
  const info = await api.get<{ enabled: boolean; loginOrigin?: string; managementOrigin?: string }>(
    `${BASE}/availability`, publicRequest,
  );
  return info.enabled && window.location.origin === (purpose === "login" ? info.loginOrigin : info.managementOrigin);
}

const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))
  .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export async function beginPasskeySignIn(): Promise<{ tokens: AuthTokens; session: BrowserSessionSnapshot } | PasskeyFactor> {
  const session = captureBrowserSession();
  const browser = import("@simplewebauthn/browser");
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const browserChallenge = base64url(new Uint8Array(digest));
  assertBrowserSessionCurrent(session);
  const { ceremonyId, options } = await api.post<{ ceremonyId: string; options: PublicKeyCredentialRequestOptionsJSON }>(
    `${BASE}/login/options`, { browserChallenge }, publicRequest,
  );
  assertBrowserSessionCurrent(session);
  const credential = await (await browser).startAuthentication({ optionsJSON: options });
  assertBrowserSessionCurrent(session);
  const result = await api.post<SignInResult>(`${BASE}/login/verify`, { ceremonyId, verifier, credential }, publicRequest);
  assertBrowserSessionCurrent(session);
  return "tokens" in result ? { ...result, session } : { ...result, verifier, session };
}

export async function verifyPasskeyFactor({ pendingToken, verifier, session }: PasskeyFactor, code: string) {
  assertBrowserSessionCurrent(session);
  const { tokens } = await api.post<{ tokens: AuthTokens }>(`${BASE}/login/2fa`, { pendingToken, verifier, code }, publicRequest);
  assertBrowserSessionCurrent(session);
  return tokens;
}

export function resendPasskeyFactor({ pendingToken, verifier, session }: PasskeyFactor) {
  assertBrowserSessionCurrent(session);
  return api.post(`${BASE}/login/2fa-resend`, { pendingToken, verifier }, publicRequest);
}

export const loadPasskeys = () => api.post<PasskeyManagement>(`${BASE}/manage`, {});

export async function addPasskey(name: string, currentProof: CurrentProof) {
  const session = captureBrowserSession();
  const browser = import("@simplewebauthn/browser");
  const { ceremonyId, options } = await api.post<{ ceremonyId: string; options: PublicKeyCredentialCreationOptionsJSON }>(
    `${BASE}/register/options`, { name, ...currentProof },
  );
  assertBrowserSessionCurrent(session);
  const credential = await (await browser).startRegistration({ optionsJSON: options });
  assertBrowserSessionCurrent(session);
  return api.post<PasskeyRecord>(`${BASE}/register/verify`, { ceremonyId, credential });
}

export const revokePasskey = (id: string, currentProof: CurrentProof) =>
  api.post(`${BASE}/revoke`, { id, ...currentProof });

export const renamePasskey = (id: string, name: string) => api.patch(`${BASE}/${encodeURIComponent(id)}`, { name });

export function passkeyError(error: unknown, fallback: string) {
  if (error instanceof Error && (
    error.name === "NotAllowedError" || error.name === "AbortError" || error.name === "WebAuthnError"
  )) return "The passkey request was cancelled or unavailable. Please try again.";
  return error instanceof Error ? error.message : fallback;
}
