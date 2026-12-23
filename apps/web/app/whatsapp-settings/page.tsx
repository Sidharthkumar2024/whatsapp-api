"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Activity, AlertTriangle, ArrowDown, ArrowRightLeft, CheckCircle2, ChevronDown, CreditCard, ExternalLink, Info, MessageCircle, Settings2, ShieldCheck, Smartphone, X } from "lucide-react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { WabaNumbersPanel, type HealthCheck } from "../../src/components/WabaNumbersPanel";
import { ActionRequiredNotice } from "../../src/components/ActionRequiredNotice";
import { api, ApiClientError, assertBrowserSessionCurrent, captureBrowserSession } from "../../src/lib/api";
import { launchMetaEmbeddedSignup } from "../../src/lib/metaEmbeddedSignup";
import { useMetaSignupSetup } from "../../src/hooks/useMetaSignupSetup";
import styles from "../../src/components/numbers/whatsappSetup.module.css";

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

const actionButton = "nx-workspace-button min-h-10 px-3";
const primaryButton = "nx-workspace-button nx-workspace-button-primary min-h-10 px-4";
const setupJumpLink = "nx-workspace-button min-h-10 justify-start px-3";
const panelClass = styles.panel;
const disclosureClass = styles.panel;

function whatsAppManagerUrl(businessId: string | null): string {
  const url = new URL("https://business.facebook.com/wa/manage/");
  if (businessId) url.searchParams.set("business_id", businessId);
  return url.toString();
}

function formatExpiry(iso: string): string {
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
  const { setup: signupSetup, error: signupError, retry: prepareEmbeddedSignup } = useMetaSignupSetup(!!user, `${user?.tenantId}:${user?.id}`);
  const [signupWaiting, setSignupWaiting] = useState(false);
  const [signupAuthorizing, setSignupAuthorizing] = useState(false);
  const signupAttempt = useRef<AbortController | null>(null);
  const [signupPhone, setSignupPhone] = useState<string | null>(null);
  const [connectionRevision, setConnectionRevision] = useState(0);
  const [registrationPin, setRegistrationPin] = useState("");
  const [registering, setRegistering] = useState(false);
  const [registeredConnection, setRegisteredConnection] = useState<string | null>(null);
  const [primaryHealth, setPrimaryHealth] = useState<{ connection: string; check: HealthCheck | undefined } | null>(null);
  const [billingCheck, setBillingCheck] = useState<(MetaBillingResult & { connection: string }) | null>(null);
  const [checkingBilling, setCheckingBilling] = useState(false);
  const billingRequest = useRef<AbortController | null>(null);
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

  async function startEmbeddedSignup(action: "connect" | "reconnect") {
    if (!signupSetup || !signupReady || signupAttempt.current) return;
    const reconnectPrimary = action === "reconnect" ? savedPrimary : null;
    if (action === "reconnect" && !reconnectPrimary) return;
    const attempt = new AbortController();
    const session = captureBrowserSession();
    signupAttempt.current = attempt;
    setErr(null);
    setNotice(null);
    setSignupAction(action);
    setSignupWaiting(false);
    setSignupAuthorizing(true);

    try {
      const authorization = await launchMetaEmbeddedSignup(
        signupSetup.sdk,
        signupSetup.configId,
        attempt.signal,
        window,
        () => setSignupWaiting(true),
      );
      if (attempt.signal.aborted) return;
      assertBrowserSessionCurrent(session);
      setSignupAuthorizing(false);
      setSignupWaiting(false);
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
        setRegisteredConnection(null);
        setRegistrationPin("");
        setBillingCheck(null);
        setNotice(saved.webhookSubscribed
          ? "WhatsApp account connected. Last step: register the number with a PIN below. It stays pending at Meta until then."
          : "WhatsApp account connected. Webhook subscription needs a retry. Use Re-subscribe webhook below.");
      }
      await loadConfig(attempt.signal);
      if (!attempt.signal.aborted) setConnectionRevision((revision) => revision + 1);
    } catch (error) {
      if (!attempt.signal.aborted) {
        const fallback = action === "reconnect" ? "Primary WhatsApp reconnect failed." : "Meta connection failed.";
        setErr(error instanceof Error ? error.message : fallback);
      }
    } finally {
      if (signupAttempt.current === attempt) {
        signupAttempt.current = null;
        setSignupAction(null);
        setSignupWaiting(false);
        setSignupAuthorizing(false);
      }
    }
  }

  async function registerPhone(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!config?.phoneNumberId || !registrationConnection || registering || !/^\d{6}$/.test(registrationPin)) return;
    const phoneNumberId = config.phoneNumberId;
    setRegistering(true);
    setErr(null);
    setNotice(null);
    try {
      await api.post<{ registered: true }>("/api/v1/whatsapp/config/register", {
        phoneNumberId,
        pin: registrationPin,
      });
      // A new revision re-reads Meta status, so the number card stops showing Pending.
      setRegisteredConnection(`${config.wabaId}:${phoneNumberId}:${connectionRevision + 1}`);
      setConnectionRevision((revision) => revision + 1);
      await loadConfig();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Phone registration failed.");
    } finally {
      setRegistering(false);
      setRegistrationPin("");
    }
  }

  const recheckMetaBilling = useCallback(async (connection: string) => {
    billingRequest.current?.abort();
    const request = new AbortController();
    billingRequest.current = request;
    const { signal } = request;
    setCheckingBilling(true);
    setBillingCheck(null);
    try {
      const result = await api.post<MetaBillingResult>("/api/v1/whatsapp/config/meta-billing/recheck", undefined, { signal });
      if (!signal.aborted) setBillingCheck({ ...result, connection });
    } catch {
      if (!signal.aborted) setBillingCheck({ status: "unknown", connection });
    } finally {
      if (billingRequest.current === request) {
        billingRequest.current = null;
        if (!signal.aborted) setCheckingBilling(false);
      }
    }
  }, []);

  const directConnection = config?.metaBillingDirect && config.hasAccessToken && config.wabaId && config.phoneNumberId
    ? `${config.wabaId}:${config.phoneNumberId}:${connectionRevision}`
    : null;
  const registrationConnection = config?.tokenExpiryWarning === "expired" ? null : directConnection;
  const onPrimaryHealthChange = useCallback((connection: string, check: HealthCheck | undefined) => {
    setPrimaryHealth({ connection, check });
  }, []);
  useEffect(() => {
    if (!directConnection) return;
    void recheckMetaBilling(directConnection);
    return () => billingRequest.current?.abort();
  }, [directConnection, recheckMetaBilling]);

  const loadConfig = useCallback(async (signal?: AbortSignal) => {
    setErr(null);
    try {
      const data = await api.get<WhatsAppConfig>("/api/v1/whatsapp/config", { signal });
      if (signal?.aborted) return;
      setConfig(data);
      setWabaId(data.wabaId ?? "");
      setPhoneNumberId(data.phoneNumberId ?? "");
      setProfileAbout(data.businessAbout ?? "");
      setProfileVertical(data.businessVertical ?? "");
    } catch (e) {
      if (!signal?.aborted) setErr(e instanceof ApiClientError ? e.message : "Failed to load WhatsApp settings");
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    void loadConfig(controller.signal);
    return () => {
      controller.abort();
      signupAttempt.current?.abort();
    };
  }, [user, loadConfig]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (signupAttempt.current) return;
    if (clearToken && accessToken.trim()) {
      setErr("Choose either a new access token or Clear stored token before saving.");
      return;
    }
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
      setConnectionRevision((revision) => revision + 1);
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
          ? "Meta did not confirm the status. Open Meta connection diagnostics for details."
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

  // Bring the PIN step into view after connecting, or from a "Finish registration" link.
  useEffect(() => {
    if (!registrationConnection) return;
    if (signupPhone !== config?.phoneNumberId && window.location.hash !== "#number-registration") return;
    document.getElementById("number-registration")?.scrollIntoView({ block: "center" });
  }, [registrationConnection, signupPhone, config?.phoneNumberId]);

  if (loading || !user) {
    return <div className="p-10 text-sm text-slate-500">Loading...</div>;
  }

  const billingStatus = billingCheck?.connection === directConnection ? billingCheck : null;
  const primaryCheck = primaryHealth?.connection === registrationConnection ? primaryHealth.check : undefined;
  const metaPhoneStatus = primaryCheck?.state === "result" && primaryCheck.data.status === "available"
    ? primaryCheck.data.phoneStatus : null;
  const metaMessagingStatus = primaryCheck?.state === "result" && primaryCheck.data.status === "available"
    ? primaryCheck.data.messagingStatus : null;
  const metaPhoneConnected = metaPhoneStatus?.toUpperCase() === "CONNECTED";
  const metaPhoneDisconnected = metaPhoneStatus?.toUpperCase() === "DISCONNECTED";
  const metaStatusUnavailable = primaryCheck?.state === "error"
    || primaryCheck?.state === "result" && primaryCheck.data.status === "unavailable";
  const tokenWarning = config?.tokenExpiryWarning;
  const reconnectNeeded = Boolean(savedPrimary && (!connected || tokenWarning === "expired"));
  const webhookNeedsAttention = Boolean(config?.lastSyncError?.startsWith("Webhook subscription needs attention."));
  const connectionStatus = !config ? (err ? "Status unavailable" : "Loading status")
    : reconnectNeeded ? "Reconnect needed"
    : connected ? !primaryCheck ? "Meta status not checked"
      : primaryCheck.state === "checking" ? "Checking Meta status"
      : metaStatusUnavailable ? "Meta status unavailable"
      : !metaPhoneStatus ? "Meta phone status unknown"
      : metaPhoneDisconnected ? "Disconnected at Meta"
      : !metaPhoneConnected ? `Meta phone: ${metaPhoneStatus.replaceAll("_", " ").toLowerCase()}`
      : metaMessagingStatus === "BLOCKED" ? "Messaging blocked"
      : metaMessagingStatus === "LIMITED" ? "Messaging limited"
      : metaMessagingStatus !== "AVAILABLE" ? "Connected · messaging unverified"
      : config.metaBillingDirect ? "Connected" : "Credentials saved"
    : config.phoneNumberId ? "Setup incomplete" : "Not connected";
  const connectionHealthy = connected && !reconnectNeeded && metaPhoneConnected && metaMessagingStatus === "AVAILABLE";
  const connectionBlocked = reconnectNeeded || metaPhoneDisconnected || metaMessagingStatus === "BLOCKED";

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <div className={styles.page}>
      <header className={styles.pageHeader}>
        <div className={styles.headerTop}>
          <div className={styles.headingGroup}>
            <span className={styles.headingIcon}><Smartphone aria-hidden="true" size={20} /></span>
            <div>
              <h1 className={styles.pageTitle}>WhatsApp setup</h1>
              <p className={styles.description}>Connect numbers and check Meta status.</p>
            </div>
          </div>
          <span className={styles.productBadge}><ShieldCheck aria-hidden="true" size={14} /> Official WhatsApp Cloud API</span>
        </div>
        <nav aria-label="WhatsApp settings sections" className={`${styles.sectionNav} ${directConnection && config ? "" : styles.sectionNavCompact}`}>
          <a href="#primary-connection" className={setupJumpLink}><MessageCircle aria-hidden="true" size={16} /> Connection</a>
          {directConnection && config && (
            <>
              <a href="#number-registration" className={setupJumpLink}><ShieldCheck aria-hidden="true" size={16} /> Registration</a>
              <a href="#meta-payment" className={setupJumpLink}><CreditCard aria-hidden="true" size={16} /> Meta payment</a>
            </>
          )}
          <a href="#whatsapp-numbers" className={setupJumpLink}><Smartphone aria-hidden="true" size={16} /> Manage numbers</a>
          <a href="#advanced-whatsapp-heading" className={setupJumpLink}><Settings2 aria-hidden="true" size={16} /> Advanced settings</a>
        </nav>
      </header>

      {err && (
        <div role="alert" className={`nx-status-danger ${styles.feedback}`}>
          <AlertTriangle aria-hidden="true" size={18} />
          <p className={styles.feedbackText}>{err}</p>
          <button type="button" aria-label="Dismiss error" className={styles.dismissButton} onClick={() => setErr(null)}><X aria-hidden="true" size={16} /></button>
        </div>
      )}
      {signupAction && signupAuthorizing && <div role="status" className={`${styles.feedback} bg-[var(--nx-surface)]`}>
        <p>{signupWaiting ? "If Meta did not open, allow pop-ups for this site. Cancel this attempt, then try again." : "Continue in the Meta window to choose your WhatsApp account and number."}</p>
        <button type="button" className={`${actionButton} mt-2`} onClick={() => {
          signupAttempt.current?.abort(); signupAttempt.current = null;
          setSignupAction(null); setSignupWaiting(false); setSignupAuthorizing(false);
          setErr("WhatsApp setup was cancelled. You can start it again.");
        }}>Cancel Meta setup</button>
      </div>}
      {notice && (
        <div role="status" className={`nx-status-success ${styles.feedback}`}>
          <CheckCircle2 aria-hidden="true" size={18} /><p className={styles.feedbackText}>{notice}</p>
        </div>
      )}

      <section id="primary-connection" aria-labelledby="primary-connection-heading" className={styles.connectionPanel}>
        <div className={styles.connectionSummary}>
          <div className={styles.headingGroup}>
            <span className={styles.headingIcon}><MessageCircle aria-hidden="true" size={20} /></span>
            <div className="min-w-0">
              <div className={styles.titleLine}>
                <h2 id="primary-connection-heading" className="text-lg font-semibold text-[var(--nx-text)]">Primary WhatsApp number</h2>
                <span className={`${styles.status} ${connectionHealthy ? styles.statusReady : connectionBlocked ? styles.statusBlocked : ""}`}>{connectionStatus}</span>
              </div>
              {config?.displayPhoneNumber && <p className="mt-1 break-words text-base font-semibold text-[var(--nx-text)]">{config.displayPhoneNumber}</p>}
              {(!config || savedPrimary || connected) && <p className={styles.description}>
                {!config ? (err ? "Reload the connection before making changes." : "Loading your WhatsApp connection…")
                  : reconnectNeeded ? "Sign in to Meta again and select this same account and number."
                  : metaPhoneDisconnected ? "Your connection details are saved, but Meta reports this phone disconnected. Review phone registration below."
                  : connected && !metaPhoneConnected ? "Your connection details are saved. Check the current Meta phone status before sending messages."
                  : connected && metaMessagingStatus !== "AVAILABLE" ? "This is your primary number. Review the Meta messaging status and payment checks below before sending."
                  : connected ? "This number is the primary sender for your account."
                  : "Choose the option that matches how you use your WhatsApp number today."}
              </p>}
              {signupSetup === undefined && <p className="mt-2 text-xs text-[var(--nx-muted)]">Loading Meta sign-in…</p>}
              {signupError && (
                <p className="mt-2 text-xs text-amber-800">
                  {signupError}{" "}<button type="button" className="font-semibold underline" onClick={prepareEmbeddedSignup}>Retry loading Meta sign-in</button>
                </p>
              )}
              {signupSetup === null && !signupError && <p className="mt-2 text-xs text-amber-800">Meta sign-in is unavailable. Ask your platform administrator to finish setup.</p>}
            </div>
          </div>
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            {!config && err ? <button type="button" onClick={() => void loadConfig()} className={primaryButton}>Reload settings</button> : (
              <>
                {savedPrimary && <button type="button" disabled={!signupReady} onClick={() => void startEmbeddedSignup("reconnect")}
                  className={connected && !reconnectNeeded ? actionButton : primaryButton}>{signupAction === "reconnect" ? "Reconnecting…" : "Reconnect primary number"}</button>}
                {connected && !reconnectNeeded && <a href="#whatsapp-numbers" className={primaryButton}>View numbers <ArrowDown aria-hidden="true" className="h-4 w-4" /></a>}
              </>
            )}
          </div>
        </div>
        {config && !connected && (savedPrimary ? (
          <ActionRequiredNotice title="WhatsApp account is not connected" className="mt-4">
            <p>Reconnect your saved business account and primary number to restore Meta access before sending messages.</p>
          </ActionRequiredNotice>
        ) : (
          <div role="status" className={styles.setupHint}>
            <Info aria-hidden="true" size={16} />
            <p className={styles.feedbackText}><a href="#number-setup-options" aria-label="Choose how to connect">Choose how to connect and start messaging.</a></p>
          </div>
        ))}

        {connected && tokenWarning === "expired" && (
          <ActionRequiredNotice title="Meta access has expired" className="mt-4">
            <p>Reconnect the primary number to refresh Meta access before sending messages.</p>
          </ActionRequiredNotice>
        )}
        {tokenWarning && tokenWarning !== "ok" && tokenWarning !== "expired" && (
          <div className={`mt-4 rounded-lg border px-3 py-2 text-sm ${expiryClass(tokenWarning)}`}>
            <strong>{tokenWarning === "critical" ? "Access token expires soon." : "Access token expires within 14 days."}</strong>
            {" "}Reconnect the primary number to refresh Meta access.
          </div>
        )}
        {connected && webhookNeedsAttention && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5">
            <div className="text-sm text-amber-900"><strong>Incoming messages need attention.</strong> Retry the Meta webhook subscription.</div>
            <button type="button" className={actionButton} disabled={resubscribing} onClick={() => void resubscribeWebhook()}>
              {resubscribing ? "Re-subscribing…" : "Re-subscribe webhook"}
            </button>
          </div>
        )}
        {config && (
          <section aria-labelledby="number-setup-options" className={styles.optionsSection}>
            <h3 id="number-setup-options" className={styles.optionsHeading}>
              {savedPrimary ? "Other number setup options" : "Choose how to connect"}
            </h3>
            <div className={`${styles.optionGrid} ${savedPrimary ? styles.optionGridTwo : styles.optionGridThree}`}>
              {!savedPrimary && (
                <article className={`${styles.optionCard} ${styles.optionFeatured}`}>
                  <div className={styles.optionTop}>
                    <span className={styles.optionIcon}><Smartphone aria-hidden="true" size={20} /></span>
                    <span className={styles.optionBadge}>New connection</span>
                  </div>
                  <h4>Connect a new number</h4>
                  <p className={styles.optionDescription}>Use a number you control with no active WhatsApp connection. Meta will guide you through account selection and number verification.</p>
                  <div className={styles.optionFooter}>
                    <button type="button" disabled={!signupReady} onClick={() => void startEmbeddedSignup("connect")} className={primaryButton}>
                      {signupAction === "connect" ? "Connecting…" : "Connect with Meta"}
                    </button>
                  </div>
                </article>
              )}
              <article className={styles.optionCard}>
                <div className={styles.optionTop}>
                  <span className={styles.optionIcon}><MessageCircle aria-hidden="true" size={20} /></span>
                  <span className={styles.optionBadge}>Support assisted</span>
                </div>
                <h4>Keep using the WhatsApp Business app</h4>
                <p className={styles.optionDescription}>Keep your existing app number with Meta Coexistence. Self-serve setup is pending for this account.</p>
                <details className={styles.optionDetails}>
                  <summary>How this works <ChevronDown aria-hidden="true" size={14} /></summary>
                  <p>Eligible businesses confirm the connection from the WhatsApp Business app. Ask support to check eligibility and help you prepare.</p>
                </details>
                <div className={styles.optionFooter}><a href="/dashboard/support" className={actionButton}>Ask about Coexistence</a></div>
              </article>
              <article className={styles.optionCard}>
                <div className={styles.optionTop}>
                  <span className={styles.optionIcon}><ArrowRightLeft aria-hidden="true" size={20} /></span>
                  <span className={styles.optionBadge}>Support assisted</span>
                </div>
                <h4>Move a number from another provider</h4>
                <p className={styles.optionDescription}>Bring your existing WhatsApp number to Nexadly. Provider moves require coordination with support.</p>
                <details className={styles.optionDetails}>
                  <summary>Before you move <ChevronDown aria-hidden="true" size={14} /></summary>
                  <p>Keep your current connection active while you plan the move. Review your Meta business and WhatsApp account access, export records you need from your provider, and agree how to verify messaging and billing after the move.</p>
                </details>
                <div className={styles.optionFooter}><a href="/dashboard/support" className={actionButton}>Ask about a provider move</a></div>
              </article>
            </div>
          </section>
        )}
      </section>

      {directConnection && config && (
        <div className="grid items-stretch gap-4 lg:grid-cols-2">
          <section id="number-registration" className={`${disclosureClass} scroll-mt-20`}>
            <h2 className="flex items-center gap-2 font-semibold text-slate-950"><ShieldCheck aria-hidden="true" className="h-4 w-4 text-[#34571b]" /> Register your number</h2>
            {registrationConnection && registeredConnection === registrationConnection ? (
              <p role="status" className="mt-2 text-xs font-semibold text-emerald-800">Meta confirmed phone registration.</p>
            ) : metaPhoneStatus === "CONNECTED" ? (
              <p role="status" className="mt-2 text-xs font-semibold text-emerald-800">Meta reports this number is connected to Cloud API.</p>
            ) : !registrationConnection ? (
              <p className="mt-2 text-xs text-slate-700">Reconnect the primary number before checking registration.</p>
            ) : (
              <>
                {primaryCheck?.state === "checking" ? (
                  <p role="status" className="mt-2 text-xs text-slate-700">Checking Meta phone status…</p>
                ) : metaPhoneStatus === null && (
                  <p className="mt-2 text-xs text-slate-700">Meta has not confirmed the phone status. <a className="font-semibold underline underline-offset-2" href="#whatsapp-numbers">Check Meta health under WhatsApp numbers</a> or register below.</p>
                )}
                <details className="mt-2" open={signupPhone === config.phoneNumberId || metaPhoneStatus?.toUpperCase() === "PENDING"}>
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
              </>
            )}
          </section>

          <section id="meta-payment" className={`${panelClass} scroll-mt-20 border-slate-200 bg-white`}>
            <h2 className="font-semibold text-slate-950">Meta payment setup</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">Meta bills your business directly for WhatsApp messages. Add or update your payment method in <strong>Payment settings</strong> in WhatsApp Manager.</p>
            <div aria-live="polite" className="mt-2 text-xs">
              {billingStatus?.status === "action_required" ? (
                <ActionRequiredNotice title="Meta payment needs attention">
                  <p>Meta reports a billing issue{billingStatus.errorCode ? ` (${billingStatus.errorCode})` : ""}. Meta may block business-initiated messages until you fix the payment method.</p>
                </ActionRequiredNotice>
              ) : billingStatus?.status === "available" ? (
                <p className="font-semibold text-emerald-800">Meta reports messaging is available for this account.</p>
              ) : (
                <p className="text-slate-600">Payment status {checkingBilling ? "is being checked…" : "has not been confirmed by Meta."}</p>
              )}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <a href={whatsAppManagerUrl(config.metaBusinessId)} target="_blank" rel="noopener noreferrer" className={actionButton}>
                Add payment method in WhatsApp Manager <ExternalLink aria-hidden="true" className="h-4 w-4" />
              </a>
              <button type="button" className={actionButton} disabled={checkingBilling} onClick={() => void recheckMetaBilling(directConnection)}>
                {checkingBilling ? "Checking…" : "Recheck now"}
              </button>
            </div>
          </section>
        </div>
      )}

      <WabaNumbersPanel
        key={connectionRevision}
        primaryHealthTarget={registrationConnection && savedPrimary ? { ...savedPrimary, connection: registrationConnection } : null}
        onPrimaryHealthChange={onPrimaryHealthChange}
      />

      <section aria-labelledby="advanced-whatsapp-heading" className={styles.advanced}>
        <h2 id="advanced-whatsapp-heading" className="scroll-mt-20 text-lg font-semibold text-slate-950">Advanced settings</h2>
        <details className={disclosureClass}>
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
                onChange={(event) => {
                  setAccessToken(event.target.value);
                  if (event.target.value.trim()) setClearToken(false);
                }}
                placeholder={
                  config?.hasAccessToken
                    ? `Stored: ${config.accessTokenPreview}`
                    : "Paste a permanent Meta system-user token"
                }
                type="password"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
              />
            </label>

            {config?.hasAccessToken && <label className="mt-4 flex items-start gap-2 rounded-md border border-slate-200 bg-slate-50 p-3 text-sm">
              <input
                type="checkbox"
                checked={clearToken}
                onChange={(event) => {
                  setClearToken(event.target.checked);
                  if (event.target.checked) setAccessToken("");
                }}
                className="mt-0.5"
              />
              <span>
                <span className="block font-medium text-slate-700">Clear stored token</span>
                <span className="text-xs text-slate-500">
                  This disables outbound sends, templates, appointments, campaigns, and flow message nodes.
                </span>
              </span>
            </label>}

            <div className="mt-5 flex flex-wrap gap-2">
              <button
                disabled={busy || signupAction !== null}
                className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {busy ? "Saving..." : "Save settings"}
              </button>
            </div>
          </form>
        </details>

        {savedPrimary && (
          <details className={disclosureClass}>
            <summary className="cursor-pointer text-sm font-semibold">Full Meta setup and primary replacement</summary>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">Choosing a different number in Meta replaces the primary sender. Review registration and billing after setup.</p>
            <button type="button" className={`${actionButton} mt-3`} disabled={!signupReady} onClick={() => void startEmbeddedSignup("connect")}>
              {signupAction === "connect" ? "Connecting…" : "Open full Meta setup"}
            </button>
          </details>
        )}

        <details className={disclosureClass}>
          <summary className="cursor-pointer text-sm font-semibold">Business profile</summary>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-slate-600">Display name <b>{config?.businessName ?? "Not reported"}</b></p>
            <button
              type="button"
              onClick={() => void syncBusinessProfile()}
              disabled={syncingProfile || !config?.hasAccessToken}
              className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {syncingProfile ? "Syncing..." : "Sync from Meta"}
            </button>
          </div>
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
        </details>

        <details className={disclosureClass}>
          <summary className="cursor-pointer text-sm font-semibold">Meta connection diagnostics</summary>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button type="button" className={actionButton} disabled={syncing || !config?.hasAccessToken || !config.phoneNumberId} onClick={() => void syncStatus()}>
              <Activity aria-hidden="true" className="h-4 w-4" /> {syncing ? "Syncing…" : "Sync Meta status"}
            </button>
            {connected && !webhookNeedsAttention && <button type="button" className={actionButton} disabled={resubscribing} onClick={() => void resubscribeWebhook()}>
              {resubscribing ? "Re-subscribing…" : "Re-subscribe webhook"}
            </button>}
          </div>
          <dl className="mt-4 grid gap-x-5 gap-y-3 text-sm lg:grid-cols-2">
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
              <dt className="text-slate-500">Token expiry</dt>
              <dd className="text-right font-medium text-slate-700">
                {config?.tokenExpiresAt ? formatExpiry(config.tokenExpiresAt) : "Not reported"}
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
        </details>
      </section>
      </div>
    </DashboardShell>
  );
}
