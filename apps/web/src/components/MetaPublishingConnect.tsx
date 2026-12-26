"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { BrandIcon } from "./marketing/v3/brandIcons";
import { useScopedUiSession } from "../hooks/useScopedUiSession";
import { api, ApiClientError } from "../lib/api";
import { metaAuthorizationUrl, metaConnectApi, metaPlatformLabel, validMetaAttemptId, type MetaConnectAttempt, type MetaPublishPlatform } from "../lib/metaConnect";

import { isMetaPublicConnectPaused, META_APPROVAL_PENDING_MESSAGE } from "../lib/metaPublicAvailability";
import { reportConnected } from "../lib/saveSignal";

const button = "nx-workspace-button min-h-10 px-3";
type Readiness = "loading" | "ready" | "missing" | "unavailable" | "approval_pending";

/** One Meta sign-in for posts ("publish") and for customer messages ("inbox"). */
export function MetaPublishingConnect({ platforms, returnTo, purpose = "publish", compact = false, onConnected, beforeStart, disabled = false, preview = false }: {
  platforms: readonly MetaPublishPlatform[];
  returnTo: "social" | "channels" | "instagram";
  purpose?: "publish" | "inbox";
  /** Inside a card that already introduces the channel. */
  compact?: boolean;
  onConnected: () => Promise<void>;
  beforeStart?: () => boolean;
  disabled?: boolean;
  /** Super Admin opened this account before Meta's public approval. */
  preview?: boolean;
}) {
  const headingId = useId();
  const inbox = purpose === "inbox";
  const nameOf = (platform: MetaPublishPlatform) => !inbox ? metaPlatformLabel(platform) : platform === "FACEBOOK" ? "Messenger" : "Instagram inbox";
  const savedNotice = (platform: MetaPublishPlatform) => inbox
    ? `${platform === "FACEBOOK" ? "Messenger" : "Instagram"} is connected. New messages will arrive in your inbox. Send yourself one to check.`
    : `${metaPlatformLabel(platform)} publishing connection saved. Connect messages separately in Connected channels.`;
  const approvalPending = !preview && isMetaPublicConnectPaused("social");
  const { isCurrent, invalidated } = useScopedUiSession();
  const [readiness, setReadiness] = useState<Readiness>("loading");
  const [readinessRetry, setReadinessRetry] = useState(0);
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [attempt, setAttempt] = useState<MetaConnectAttempt | null>(null);
  const [assetId, setAssetId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const confirmConnected = (platform: MetaPublishPlatform) => {
    setNotice(savedNotice(platform));
    reportConnected(inbox ? nameOf(platform) : `${metaPlatformLabel(platform)} publishing`, inbox ? "New messages will arrive in your inbox." : "You can now publish and schedule posts.");
  };
  const confirmConnectedRef = useRef(confirmConnected);
  useEffect(() => { confirmConnectedRef.current = confirmConnected; });
  const activeRequest = useRef(false);
  const callbackHandled = useRef(false);
  const connectedCallback = useRef(onConnected);
  useEffect(() => { connectedCallback.current = onConnected; }, [onConnected]);
  const platformKey = platforms.join(",");

  useEffect(() => {
    if (callbackHandled.current || !isCurrent()) return;
    callbackHandled.current = true;
    const url = new URL(window.location.href);
    const returnedAttempt = url.searchParams.get("metaConnect");
    const rejectedCallback = url.searchParams.has("metaConnectError");
    if (returnedAttempt === null && !rejectedCallback) return;
    // Several connect buttons can share a page: only the one that started this sign-in continues it.
    const startedInbox = url.searchParams.get("metaInbox");
    if (inbox ? !startedInbox || !platformKey.split(",").includes(startedInbox) : startedInbox !== null) return;
    url.searchParams.delete("metaInbox");
    url.searchParams.delete("metaConnect");
    url.searchParams.delete("metaConnectError");
    window.history.replaceState(window.history.state, "", url);
    if (returnedAttempt && !rejectedCallback && validMetaAttemptId(returnedAttempt)) setAttemptId(returnedAttempt);
    else setError("This Meta sign-in link is invalid. Start a new connection below.");
  }, [isCurrent, inbox, platformKey]);

  useEffect(() => {
    const controller = new AbortController();
    if (approvalPending) { setReadiness("approval_pending"); return () => controller.abort(); }
    setReadiness("loading");
    void api.get<{ configured: boolean }>(`${metaConnectApi}/readiness`, { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted && isCurrent()) setReadiness(result?.configured === true ? "ready" : "missing");
    }).catch(() => {
      if (!controller.signal.aborted && isCurrent()) setReadiness("unavailable");
    });
    return () => controller.abort();
  }, [isCurrent, readinessRetry, approvalPending]);

  useEffect(() => {
    if (!attemptId || !isCurrent()) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = Date.now() + 600_000;
    const current = () => !controller.signal.aborted && isCurrent();
    async function loadAttempt() {
      try {
        const result = await api.get<MetaConnectAttempt>(`${metaConnectApi}/attempts/${encodeURIComponent(attemptId!)}`, { signal: controller.signal });
        if (!current()) return;
        if (!result || !platformKey.split(",").includes(result.platform)) throw new Error("Unavailable platform");
        if (result.status === "PENDING") {
          if (Date.now() >= deadline) throw new Error("Expired connection");
          setAttempt(result);
          timer = setTimeout(() => void loadAttempt(), 2000);
        } else if (result.status === "SELECT_ASSET" && Array.isArray(result.assets)) {
          setAttempt(result);
          setAssetId("");
        } else if (result.status === "CONNECTED") {
          setAttemptId(null);
          setAttempt(null);
          confirmConnectedRef.current(result.platform);
          await connectedCallback.current();
        } else if (result.status === "ERROR") {
          setAttemptId(null);
          setAttempt(null);
          setError(result.error || "Meta sign-in was cancelled or expired. Start a new connection.");
        } else throw new Error("Invalid response");
      } catch {
        if (current()) {
          setAttemptId(null);
          setAttempt(null);
          setError("Could not load this Meta connection. It may have expired or belong to a different session. Start again.");
        }
      }
    }
    void loadAttempt();
    return () => { controller.abort(); if (timer) clearTimeout(timer); };
  }, [attemptId, isCurrent, platformKey]);

  async function start(platform: MetaPublishPlatform) {
    if (approvalPending || activeRequest.current || disabled || readiness !== "ready" || !platforms.includes(platform) || !isCurrent() || (beforeStart && !beforeStart())) return;
    activeRequest.current = true;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await api.post<{ authorizationUrl: string; attemptId: string }>(`${metaConnectApi}/start`, { platform, returnTo, ...(inbox && { purpose }) }, { credentials: "include" });
      if (!isCurrent()) return;
      if (!validMetaAttemptId(result.attemptId)) throw new Error("Invalid attempt");
      window.location.assign(metaAuthorizationUrl(result.authorizationUrl));
    } catch {
      if (isCurrent()) setError("Could not open a verified Meta sign-in page. Retry or contact your platform administrator.");
    } finally {
      activeRequest.current = false;
      if (isCurrent()) setBusy(false);
    }
  }

  async function selectAsset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (activeRequest.current || disabled || !attemptId || !attempt || attempt.status !== "SELECT_ASSET" || !attempt.assets.some(asset => asset.id === assetId) || !isCurrent()) return;
    activeRequest.current = true;
    setBusy(true); setError(""); setNotice("");
    try {
      await api.post(`${metaConnectApi}/attempts/${encodeURIComponent(attemptId)}/select`, { assetId });
      if (!isCurrent()) return;
      setAttemptId(null); setAttempt(null); setAssetId("");
      confirmConnected(attempt.platform);
      try { await connectedCallback.current(); }
      catch { if (isCurrent()) setError("Connection saved, but the account list could not refresh. Reload this page to check it."); }
    } catch (cause) {
      // A conflict carries our own explanation, such as an account used by another workspace.
      if (isCurrent() && cause instanceof ApiClientError && cause.status === 409) { setAttemptId(null); setAttempt(null); setAssetId(""); setError(cause.message); }
      else if (isCurrent()) setError("Could not save this connection. Check its status or start again if the sign-in has expired.");
    } finally {
      activeRequest.current = false;
      if (isCurrent()) setBusy(false);
    }
  }

  if (invalidated) return <p role="status" className="text-sm text-[var(--nx-muted)]">Your account changed. Reload before connecting Meta.</p>;
  if (!platforms.length) return null;
  const pending = Boolean(attemptId && (!attempt || attempt.status === "PENDING"));
  return <section aria-labelledby={headingId} className={compact ? "min-w-0 space-y-3" : "nx-surface min-w-0 space-y-4 p-4 sm:p-5"}>
    {inbox ? <div><h3 id={headingId} className={compact ? "sr-only" : "font-semibold text-[var(--nx-text)]"}>{platforms.map(nameOf).join(" and ")} connection</h3>
      <p className={`${compact ? "text-xs leading-5" : "mt-2 max-w-3xl text-sm leading-6"} text-[var(--nx-muted)]`}>{platforms.includes("INSTAGRAM") ? "Sign in to Meta and choose your professional Instagram account. It must be linked to a Facebook Page you manage." : "Sign in to Meta and choose the Facebook Page your customers message."} There is nothing to copy or paste.</p></div>
    : <div><h3 id={headingId} className="font-semibold text-[var(--nx-text)]">Connect Meta for publishing</h3>
      <p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--nx-muted)]">Sign in to Meta, approve access and choose your Facebook Page or professional Instagram account. Instagram must be linked to a Facebook Page. Your account is saved only after you confirm the selection.</p>
      <p className="mt-2 text-xs leading-5 text-[var(--nx-muted)]">This connects publishing. Messages have their own Connect now button in Connected channels. Account eligibility, Meta permissions and App Review still apply.</p></div>}
    {readiness !== "ready" && <div role="status" className="text-sm text-[var(--nx-muted)]">{readiness === "approval_pending" ? META_APPROVAL_PENDING_MESSAGE : readiness === "loading" ? "Checking Meta sign-in availability…" : readiness === "missing" ? "Meta sign-in needs platform setup. Ask your administrator to finish the Meta app configuration." : "Meta sign-in availability could not be checked. Try again."}
      {(readiness === "missing" || readiness === "unavailable") && <button type="button" className={`${button} mt-2 flex`} onClick={() => setReadinessRetry(value => value + 1)}>Recheck Meta setup</button>}</div>}
    {!attemptId && <div className="flex flex-wrap gap-2">{platforms.map(platform => <button key={platform} type="button" className={`${button} nx-workspace-button-primary`} disabled={approvalPending || disabled || busy || readiness !== "ready"} onClick={() => void start(platform)}><BrandIcon name={platform === "INSTAGRAM" ? "instagram" : inbox ? "messenger" : "facebook"} className="size-4" />{approvalPending ? `${nameOf(platform)} · Coming soon` : busy ? "Opening Meta sign-in…" : `Connect ${nameOf(platform)} now`}</button>)}</div>}
    {pending && <p role="status" className="text-sm text-[var(--nx-muted)]">Checking your Meta sign-in… No account has been saved yet.</p>}
    {attempt?.status === "SELECT_ASSET" && <form onSubmit={selectAsset} aria-label={inbox ? "Choose account for messages" : "Choose Meta publishing account"} className="grid max-w-xl gap-3 rounded-xl border border-[var(--nx-border)] p-4">
      <label className="grid gap-2 text-sm font-medium text-[var(--nx-text)]">{attempt.platform === "FACEBOOK" ? "Facebook Page" : "Professional Instagram account"}
        <select className="nx-workspace-input nx-workspace-select min-w-0" required disabled={busy || disabled} value={assetId} onChange={event => setAssetId(event.target.value)}>
          <option value="">Choose an account…</option>
          {attempt.assets.map(asset => <option key={asset.id} value={asset.id}>{asset.name}{attempt.platform === "INSTAGRAM" ? ` · Page: ${asset.pageName}` : ""}</option>)}
        </select>
      </label>
      {attempt.assets.length === 0 && <p role="status" className="text-sm text-[var(--nx-muted)]">No eligible accounts were returned. Check your Page access, Instagram account type and Meta permissions, then start again.</p>}
      <p className="text-xs leading-5 text-[var(--nx-muted)]">Only the selected account will be connected to this workspace.</p>
      <button type="submit" className={`${button} nx-workspace-button-primary justify-self-start`} disabled={busy || disabled || !assetId}>{busy ? "Saving connection…" : "Save selected account"}</button>
    </form>}
    {attemptId && <button type="button" className={button} disabled={busy} onClick={() => { setAttemptId(null); setAttempt(null); setAssetId(""); setError(""); setNotice("Connection cancelled. No account was saved by this selection."); }}>Cancel connection</button>}
    {error && <p role="alert" className="nx-action-danger break-words text-sm">{error}</p>}
    {notice && <p role="status" className="break-words text-sm text-[var(--nx-text)]">{notice}</p>}
  </section>;
}
