"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { WabaNumbersPanel } from "../../src/components/WabaNumbersPanel";
import { api, ApiClientError } from "../../src/lib/api";
import {
  type EmbeddedSignupConfig,
  launchMetaEmbeddedSignup,
  loadMetaSignupSdk,
} from "../../src/lib/metaEmbeddedSignup";

interface WhatsAppConfig {
  wabaId: string | null;
  phoneNumberId: string | null;
  displayPhoneNumber: string | null;
  hasAccessToken: boolean;
  metaBillingDirect: boolean;
  metaBusinessId: string | null;
  accessTokenPreview: string | null;
  qualityRating: string | null;
  messagingLimitTier: string | null;
  accountStatus: string | null;
  lastSyncedAt: string | null;
  lastSyncError: string | null;
  tokenExpiresAt: string | null;
  tokenExpiryWarning: "ok" | "warn" | "critical" | "expired" | null;
  businessName: string | null;
  businessVertical: string | null;
  businessAbout: string | null;
  businessProfileSyncedAt: string | null;
}

interface BusinessProfileResult {
  name: string | null;
  vertical: string | null;
  about: string | null;
  syncedAt: string;
}

interface MetaBillingResult {
  status: "action_required" | "available" | "unknown";
  errorCode?: string;
}

const actionButton = "rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50";

function whatsAppManagerUrl(businessId: string | null): string {
  const url = new URL("https://business.facebook.com/wa/manage/");
  if (businessId) url.searchParams.set("business_id", businessId);
  return url.toString();
}

function formatExpiry(iso: string | null): string {
  if (!iso) return "never";
  const d = new Date(iso);
  const days = Math.round((d.getTime() - Date.now()) / (24 * 60 * 60 * 1000));
  const abs = d.toLocaleString();
  if (days < 0) return `expired ${Math.abs(days)} day(s) ago (${abs})`;
  if (days === 0) return `expires today (${abs})`;
  return `${days} day(s) — ${abs}`;
}

function expiryClass(warning: WhatsAppConfig["tokenExpiryWarning"]): string {
  switch (warning) {
    case "expired":
      return "bg-red-100 text-red-800 border-red-200";
    case "critical":
      return "bg-red-50 text-red-700 border-red-200";
    case "warn":
      return "bg-amber-50 text-amber-700 border-amber-200";
    case "ok":
      return "bg-emerald-50 text-emerald-700 border-emerald-200";
    default:
      return "bg-slate-50 text-slate-600 border-slate-200";
  }
}

function qualityClass(value: string | null) {
  const normalized = value?.toLowerCase() ?? "";
  if (normalized.includes("green") || normalized.includes("high")) {
    return "bg-emerald-50 text-emerald-700";
  }
  if (normalized.includes("yellow") || normalized.includes("medium")) {
    return "bg-amber-50 text-amber-700";
  }
  if (normalized.includes("red") || normalized.includes("low")) {
    return "bg-red-50 text-red-700";
  }
  return "bg-slate-100 text-slate-600";
}

export default function WhatsAppSettingsPage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN"],
  });
  const [config, setConfig] = useState<WhatsAppConfig | null>(null);
  const [wabaId, setWabaId] = useState("");
  const [phoneNumberId, setPhoneNumberId] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [clearToken, setClearToken] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncingProfile, setSyncingProfile] = useState(false);
  const [signupAction, setSignupAction] = useState<"connect" | "reconnect" | null>(null);
  const [signupSetup, setSignupSetup] = useState<{
    configId: string;
    sdk: Awaited<ReturnType<typeof loadMetaSignupSdk>>;
  } | null | undefined>();
  const [signupError, setSignupError] = useState<string | null>(null);
  const signupAttempt = useRef<AbortController | null>(null);
  const [signupPhone, setSignupPhone] = useState<string | null>(null);
  const [registrationPin, setRegistrationPin] = useState("");
  const [registering, setRegistering] = useState(false);
  const [registeredPhone, setRegisteredPhone] = useState<string | null>(null);
  const [billingCheck, setBillingCheck] = useState<(MetaBillingResult & { connection: string }) | null>(null);
  const [checkingBilling, setCheckingBilling] = useState(false);
  const [resubscribing, setResubscribing] = useState(false);
  const [profileAbout, setProfileAbout] = useState("");
  const [profileVertical, setProfileVertical] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const savedPrimary = config?.wabaId && config.phoneNumberId
    ? { wabaId: config.wabaId, phoneNumberId: config.phoneNumberId }
    : null;
  const connected = Boolean(savedPrimary && config?.hasAccessToken);
  const signupReady = Boolean(signupSetup && config && !signupAction && !busy);

  async function resubscribeWebhook() {
    setResubscribing(true);
    setErr(null);
    setNotice(null);
    try {
      const result = await api.post<{ subscribed: boolean }>(
        "/api/v1/whatsapp/config/resubscribe",
      );
      setNotice(
        result.subscribed
          ? "Meta confirmed the webhook subscription."
          : "Re-subscribe failed — check that the access token is still valid.",
      );
      await loadConfig();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Re-subscribe failed.");
    } finally {
      setResubscribing(false);
    }
  }

  async function prepareEmbeddedSignup(signal?: AbortSignal) {
    setSignupError(null);
    setSignupSetup(undefined);
    try {
      const setup = await api.get<EmbeddedSignupConfig | null>(
        "/api/v1/whatsapp/embedded-signup/config",
        { signal },
      );
      if (signal?.aborted) return;
      if (!setup?.appId || !setup.configId) return setSignupSetup(null);
      const sdk = await loadMetaSignupSdk(setup.appId);
      if (!signal?.aborted) setSignupSetup({ configId: setup.configId, sdk });
    } catch (error) {
      if (signal?.aborted) return;
      setSignupSetup(null);
      setSignupError(error instanceof Error ? error.message : "Meta sign-in could not load.");
    }
  }

  async function startEmbeddedSignup(action: "connect" | "reconnect") {
    if (!signupSetup || !signupReady || signupAttempt.current) return;
    const reconnectPrimary = action === "reconnect" ? savedPrimary : null;
    if (action === "reconnect" && !reconnectPrimary) return;
    const attempt = new AbortController();
    signupAttempt.current = attempt;
    setErr(null);
    setNotice(null);
    setSignupAction(action);

    try {
      const authorization = await launchMetaEmbeddedSignup(
        signupSetup.sdk,
        signupSetup.configId,
        attempt.signal,
      );
      if (attempt.signal.aborted) return;
      if (reconnectPrimary && (
        authorization.wabaId !== reconnectPrimary.wabaId ||
        authorization.phoneNumberId !== reconnectPrimary.phoneNumberId
      )) {
        setErr("Choose the saved primary WhatsApp account and phone number in Meta to reconnect.");
        return;
      }
      const saved = await api.post<{ webhookSubscribed: boolean }>(
        action === "reconnect" ? "/api/v1/whatsapp/embedded-signup/reconnect" : "/api/v1/whatsapp/embedded-signup",
        authorization,
        { signal: attempt.signal },
      );
      if (attempt.signal.aborted) return;
      if (action === "reconnect") {
        setNotice(saved.webhookSubscribed
          ? "Primary WhatsApp number reconnected. Meta confirmed the webhook subscription."
          : "Primary WhatsApp credentials refreshed. Use Re-subscribe webhook to retry incoming message setup.");
      } else {
        setSignupPhone(authorization.phoneNumberId);
        setRegisteredPhone(null);
        setRegistrationPin("");
        setBillingCheck(null);
        setNotice(saved.webhookSubscribed
          ? "WhatsApp account connected. Finish phone registration and Meta payment setup below."
          : "WhatsApp account connected. Webhook subscription needs a retry. Use Re-subscribe webhook below.");
      }
      await loadConfig();
    } catch (error) {
      if (!attempt.signal.aborted) {
        const fallback = action === "reconnect" ? "Primary WhatsApp reconnect failed." : "Meta connection failed.";
        setErr(error instanceof Error ? error.message : fallback);
      }
    } finally {
      signupAttempt.current = null;
      if (!attempt.signal.aborted) setSignupAction(null);
    }
  }

  async function registerPhone(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!config?.phoneNumberId || !/^\d{6}$/.test(registrationPin)) return;
    const phoneNumberId = config.phoneNumberId;
    setRegistering(true);
    setErr(null);
    setNotice(null);
    try {
      await api.post<{ registered: true }>("/api/v1/whatsapp/config/register", {
        phoneNumberId,
        pin: registrationPin,
      });
      setRegisteredPhone(phoneNumberId);
      await loadConfig();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Phone registration failed.");
    } finally {
      setRegistering(false);
      setRegistrationPin("");
    }
  }

  const recheckMetaBilling = useCallback(async (connection: string, signal?: AbortSignal) => {
    setCheckingBilling(true);
    setBillingCheck(null);
    try {
      const result = await api.post<MetaBillingResult>("/api/v1/whatsapp/config/meta-billing/recheck", undefined, { signal });
      if (!signal?.aborted) setBillingCheck({ ...result, connection });
    } catch {
      if (!signal?.aborted) setBillingCheck({ status: "unknown", connection });
    } finally {
      if (!signal?.aborted) setCheckingBilling(false);
    }
  }, []);

  const directConnection = config?.metaBillingDirect && config.hasAccessToken && config.wabaId && config.phoneNumberId
    ? `${config.wabaId}:${config.phoneNumberId}`
    : null;
  useEffect(() => {
    if (!directConnection) return;
    const controller = new AbortController();
    void recheckMetaBilling(directConnection, controller.signal);
    return () => controller.abort();
  }, [directConnection, recheckMetaBilling]);

  async function loadConfig() {
    setErr(null);
    try {
      const data = await api.get<WhatsAppConfig>("/api/v1/whatsapp/config");
      setConfig(data);
      setWabaId(data.wabaId ?? "");
      setPhoneNumberId(data.phoneNumberId ?? "");
      setProfileAbout(data.businessAbout ?? "");
      setProfileVertical(data.businessVertical ?? "");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Failed to load WhatsApp settings");
    }
  }

  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    void loadConfig();
    void prepareEmbeddedSignup(controller.signal);
    return () => {
      controller.abort();
      signupAttempt.current?.abort();
    };
  }, [user]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (signupAttempt.current) return;
    setBusy(true);
    setErr(null);
    setNotice(null);
    try {
      const saved = await api.patch<WhatsAppConfig>("/api/v1/whatsapp/config", {
        wabaId: wabaId.trim() || null,
        phoneNumberId: phoneNumberId.trim() || null,
        ...(accessToken.trim() ? { accessToken: accessToken.trim() } : {}),
        clearAccessToken: clearToken,
      });
      setConfig(saved);
      setAccessToken("");
      setClearToken(false);
      setNotice("WhatsApp configuration saved.");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }

  async function syncStatus() {
    setSyncing(true);
    setErr(null);
    setNotice(null);
    try {
      const synced = await api.post<WhatsAppConfig>("/api/v1/whatsapp/config/sync");
      setConfig(synced);
      setNotice(
        synced.lastSyncError
          ? "Sync attempted, but Meta returned an error. Check the status panel."
          : "WhatsApp quality status synced.",
      );
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Sync failed");
    } finally {
      setSyncing(false);
    }
  }

  async function saveBusinessProfile(event: FormEvent) {
    event.preventDefault();
    setSavingProfile(true);
    setErr(null);
    setNotice(null);
    try {
      await api.patch<BusinessProfileResult>("/api/v1/whatsapp/config/profile", {
        about: profileAbout.trim(),
        vertical: profileVertical.trim(),
      });
      await loadConfig();
      setNotice("Business profile updated on Meta.");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Profile update failed");
    } finally {
      setSavingProfile(false);
    }
  }

  async function syncBusinessProfile() {
    setSyncingProfile(true);
    setErr(null);
    setNotice(null);
    try {
      const profile = await api.post<BusinessProfileResult>(
        "/api/v1/whatsapp/config/sync-profile",
      );
      // Reload full config so the panel reflects every field after the sync.
      await loadConfig();
      setNotice(
        profile.name
          ? `Business profile synced — ${profile.name}.`
          : "Business profile synced (Meta returned no display name yet).",
      );
    } catch (e) {
      setErr(
        e instanceof ApiClientError ? e.message : "Business profile sync failed",
      );
    } finally {
      setSyncingProfile(false);
    }
  }

  if (loading || !user) {
    return <div className="p-10 text-sm text-slate-500">Loading...</div>;
  }

  const billingStatus = billingCheck?.connection === directConnection ? billingCheck : null;
  const primaryActionLabel = savedPrimary
    ? signupAction === "reconnect" ? "Reconnecting…" : "Reconnect primary number"
    : signupAction === "connect" ? "Connecting…" : "Connect with Meta";

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">WhatsApp Settings</h1>
        <p className="mt-1 text-sm text-slate-500">
          Connect Meta WhatsApp Business API and monitor phone-number quality health.
        </p>
      </header>

      {err && (
        <div role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {err}
        </div>
      )}
      {notice && (
        <div role="status" className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">
          {notice}
        </div>
      )}

      {config?.tokenExpiryWarning &&
        config.tokenExpiryWarning !== "ok" && (
          <div
            className={`mb-4 flex flex-wrap items-center justify-between gap-3 rounded-md border p-3 text-sm ${expiryClass(config.tokenExpiryWarning)}`}
          >
            <div>
              <div className="font-medium">
                {config.tokenExpiryWarning === "expired"
                  ? "Access token has expired."
                  : config.tokenExpiryWarning === "critical"
                  ? "Access token expires soon."
                  : "Access token expires within 14 days."}
              </div>
              <div className="mt-0.5 text-xs opacity-80">
                {formatExpiry(config.tokenExpiresAt)}. Reconnect the primary number to refresh its Meta access.
              </div>
            </div>
          </div>
        )}

      <section className="mb-4 rounded-lg border border-blue-200 bg-blue-50 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-2xl">
            <h2 className="text-sm font-semibold text-blue-950">{savedPrimary ? "Primary WhatsApp number" : "Connect your primary number"}</h2>
            <p className="mt-1 text-xs leading-relaxed text-blue-900">
              {savedPrimary
                ? "Reconnect to refresh access for the saved WhatsApp Business Account and phone number with the current billing setup."
                : "Sign in with Meta to choose your business portfolio and WhatsApp Business Account, then verify a phone number."}
            </p>
            {savedPrimary && (
              <p className="mt-2 text-xs font-semibold text-emerald-800">
                {connected ? "Account connected" : "Primary number saved"} · {config?.displayPhoneNumber || savedPrimary.phoneNumberId}
              </p>
            )}
            {signupAction === "reconnect" && <p role="status" className="mt-2 text-xs text-blue-900">Reconnecting the saved primary number with Meta…</p>}
            {signupSetup === undefined && <p className="mt-2 text-xs text-blue-900">Loading Meta sign-in…</p>}
            {signupError && (
              <p className="mt-2 text-xs text-amber-800">
                {signupError}{" "}
                <button type="button" className="font-semibold underline" onClick={() => void prepareEmbeddedSignup()}>
                  Retry loading Meta sign-in
                </button>
              </p>
            )}
            {signupSetup === null && !signupError && (
              <p className="mt-2 text-xs text-amber-800">
                Meta sign-in is unavailable. Ask your platform administrator to finish setup.
              </p>
            )}
          </div>
          <button
            type="button"
            disabled={!signupReady}
            onClick={() => void startEmbeddedSignup(savedPrimary ? "reconnect" : "connect")}
            className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
          >
            {primaryActionLabel}
          </button>
        </div>
        {connected && (
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className={actionButton} disabled={syncing} onClick={() => void syncStatus()}>
              {syncing ? "Syncing…" : "Sync Meta status"}
            </button>
            <button type="button" className={actionButton} disabled={resubscribing} onClick={() => void resubscribeWebhook()}>
              {resubscribing ? "Re-subscribing…" : "Re-subscribe webhook"}
            </button>
          </div>
        )}
        {savedPrimary && (
          <details className="mt-4 border-t border-blue-200 pt-3">
            <summary className="cursor-pointer text-xs font-semibold text-blue-950">Full Meta setup and primary replacement</summary>
            <p className="mt-2 text-xs leading-relaxed text-blue-900">
              Choosing a different number in the full setup replaces the saved primary number. Review registration and direct Meta billing after setup.
            </p>
            <button type="button" className={`${actionButton} mt-2`} disabled={!signupReady} onClick={() => void startEmbeddedSignup("connect")}>
              {signupAction === "connect" ? "Connecting…" : "Open full Meta setup"}
            </button>
          </details>
        )}
      </section>

      {directConnection && config && (
        <div className="mb-6 grid gap-4 md:grid-cols-2">
          <section className="rounded-lg border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-semibold text-slate-950">Register your number</h2>
            {registeredPhone === config.phoneNumberId ? (
              <p role="status" className="mt-2 text-xs font-semibold text-emerald-800">Meta confirmed phone registration.</p>
            ) : (
              <details className="mt-2" open={signupPhone === config.phoneNumberId}>
                <summary className="cursor-pointer text-xs font-medium text-slate-700">Set up or retry registration</summary>
                <form className="mt-2 space-y-3" onSubmit={registerPhone}>
                  <p className="text-xs leading-relaxed text-slate-600">
                    Register the verified number for Cloud API. Enter a six-digit two-step verification PIN.
                    If this number already has a PIN, use the existing one.
                  </p>
                  <div className="flex flex-wrap items-end gap-2">
                    <label className="block text-xs font-medium text-slate-700">
                      Six-digit PIN
                      <input
                        type="password"
                        inputMode="numeric"
                        autoComplete="off"
                        maxLength={6}
                        pattern="[0-9]{6}"
                        required
                        value={registrationPin}
                        onChange={(event) => setRegistrationPin(event.target.value.replace(/\D/g, ""))}
                        className="mt-1 block w-32 rounded-md border border-slate-300 px-3 py-2 text-sm"
                      />
                    </label>
                    <button className={actionButton} disabled={registering || registrationPin.length !== 6}>
                      {registering ? "Registering…" : "Register number"}
                    </button>
                  </div>
                </form>
              </details>
            )}
          </section>

          <section className="rounded-lg border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-semibold text-slate-950">Meta payment setup</h2>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              Meta bills your business directly for WhatsApp messaging. In WhatsApp Manager,
              select this WhatsApp Business Account, open <strong>Payment settings</strong>,
              then choose <strong>Add payment method</strong>.
            </p>
            <div aria-live="polite" className="mt-2 text-xs">
              {billingStatus?.status === "action_required" ? (
                <p className="font-semibold text-amber-800">
                  Meta reports a billing issue{billingStatus.errorCode ? ` (${billingStatus.errorCode})` : ""}. Meta may block business-initiated messages until you fix the payment method.
                </p>
              ) : billingStatus?.status === "available" ? (
                <p className="font-semibold text-emerald-800">Meta reports messaging is available for this account.</p>
              ) : (
                <p className="text-slate-600">Payment status {checkingBilling ? "is being checked…" : "has not been confirmed by Meta."}</p>
              )}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <a href={whatsAppManagerUrl(config.metaBusinessId)} target="_blank" rel="noopener noreferrer" className={actionButton}>
                Add payment method in WhatsApp Manager
              </a>
              <button type="button" className={actionButton} disabled={checkingBilling} onClick={() => void recheckMetaBilling(directConnection)}>
                {checkingBilling ? "Checking…" : "Recheck now"}
              </button>
            </div>
          </section>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <details className="h-fit rounded-lg border border-slate-200 bg-white p-5">
          <summary className="cursor-pointer text-sm font-semibold">Advanced manual connection</summary>
          <form onSubmit={save} className="mt-3">
            <p className="mt-1 text-xs text-slate-500">
              Enter the credentials for a WhatsApp Business Account you already manage. Use the phone number ID from Meta.
            </p>

            <label className="mt-5 block text-sm">
              <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-slate-500">
                WABA ID
              </span>
              <input
                value={wabaId}
                onChange={(event) => setWabaId(event.target.value)}
                placeholder="123456789012345"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
              />
            </label>

            <label className="mt-4 block text-sm">
              <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-slate-500">
                Phone Number ID
              </span>
              <input
                value={phoneNumberId}
                onChange={(event) => setPhoneNumberId(event.target.value)}
                placeholder="123456789012345"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
              />
            </label>

            <label className="mt-4 block text-sm">
              <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-slate-500">
                Access Token
              </span>
              <input
                value={accessToken}
                onChange={(event) => setAccessToken(event.target.value)}
                placeholder={
                  config?.hasAccessToken
                    ? `Stored: ${config.accessTokenPreview}`
                    : "Paste a permanent Meta system-user token"
                }
                type="password"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
              />
            </label>

            <label className="mt-4 flex items-start gap-2 rounded-md border border-slate-200 bg-slate-50 p-3 text-sm">
              <input
                type="checkbox"
                checked={clearToken}
                onChange={(event) => setClearToken(event.target.checked)}
                className="mt-0.5"
              />
              <span>
                <span className="block font-medium text-slate-700">Clear stored token</span>
                <span className="text-xs text-slate-500">
                  This disables outbound sends, templates, appointments, campaigns, and flow message nodes.
                </span>
              </span>
            </label>

            <div className="mt-5 flex flex-wrap gap-2">
              <button
                disabled={busy || signupAction !== null}
                className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {busy ? "Saving..." : "Save settings"}
              </button>
              <button
                type="button"
                onClick={() => void syncStatus()}
                disabled={syncing || !config?.hasAccessToken || !phoneNumberId.trim()}
                className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {syncing ? "Syncing..." : "Sync Meta status"}
              </button>
            </div>
          </form>
        </details>

        <aside className="space-y-4">
          {/* Business profile card. Visible once WhatsApp is connected;
              fields are pulled from Meta via /config/sync-profile. */}
          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-sm font-semibold">Business profile</h2>
              <button
                type="button"
                onClick={() => void syncBusinessProfile()}
                disabled={syncingProfile || !config?.hasAccessToken}
                className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {syncingProfile ? "Syncing..." : "Sync from Meta"}
              </button>
            </div>
            <p className="mt-2 text-xs text-slate-500">
              Display name: <b>{config?.businessName ?? "—"}</b> (synced from Meta)
            </p>
            <form onSubmit={saveBusinessProfile} className="mt-4 space-y-3">
              <label className="block text-sm">
                <span className="text-slate-600">Vertical</span>
                <input
                  className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 text-sm"
                  value={profileVertical}
                  onChange={(e) => setProfileVertical(e.target.value)}
                  disabled={!config?.hasAccessToken}
                />
              </label>
              <label className="block text-sm">
                <span className="text-slate-600">About</span>
                <textarea
                  className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 text-sm"
                  rows={3}
                  value={profileAbout}
                  onChange={(e) => setProfileAbout(e.target.value)}
                  disabled={!config?.hasAccessToken}
                />
              </label>
              <button
                type="submit"
                disabled={savingProfile || !config?.hasAccessToken}
                className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
              >
                {savingProfile ? "Saving…" : "Save to Meta"}
              </button>
            </form>
            <p className="mt-3 text-xs text-slate-500">
              Last synced:{" "}
              {config?.businessProfileSyncedAt
                ? new Date(config.businessProfileSyncedAt).toLocaleString()
                : "never"}
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-semibold">Quality Health</h2>
            <dl className="mt-4 space-y-3 text-sm">
              <div className="flex items-center justify-between gap-4">
                <dt className="text-slate-500">Quality rating</dt>
                <dd>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${qualityClass(config?.qualityRating ?? null)}`}>
                    {config?.qualityRating ?? "Unknown"}
                  </span>
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4">
                <dt className="text-slate-500">Messaging tier</dt>
                <dd className="text-right font-medium text-slate-700">
                  {config?.messagingLimitTier ?? "Unknown"}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4">
                <dt className="text-slate-500">Account status</dt>
                <dd className="text-right font-medium text-slate-700">
                  {config?.accountStatus ?? "Unknown"}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4">
                <dt className="text-slate-500">Display phone</dt>
                <dd className="text-right font-medium text-slate-700">
                  {config?.displayPhoneNumber ?? "Not synced"}
                </dd>
              </div>
            </dl>
            <div className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-500">
              {config?.lastSyncedAt
                ? `Last synced ${new Date(config.lastSyncedAt).toLocaleString()}`
                : "Not synced yet."}
            </div>
            {config?.lastSyncError && (
              <div className="mt-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                {config.lastSyncError}
              </div>
            )}
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-semibold">Operational Guardrails</h2>
            <ul className="mt-3 space-y-2 text-xs text-slate-600">
              <li>Outbound messages follow compliance checks and sending limits.</li>
              <li>Opted-out contacts are blocked before any send leaves NexaFlow.</li>
              <li>STOP, UNSUBSCRIBE, CANCEL, and STOP ALL close the conversation automatically.</li>
              <li>Access tokens are write-only in the app UI.</li>
            </ul>
          </div>
        </aside>
      </div>

      <div className="mt-6">
        <WabaNumbersPanel />
      </div>
    </DashboardShell>
  );
}
