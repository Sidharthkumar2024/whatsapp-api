"use client";

// One WhatsApp number: Overview (live health, history of quality and limit
// changes, last 30 days), Profile (what customers see in WhatsApp), Links &
// QR, and Settings (name, disconnect or reconnect).

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { PortalLoading } from "../../../src/components/PortalLoading";
import Link from "next/link";
import { ArrowUpRight, Copy, Globe2, Mail, Mic, MicOff, Pencil, Phone, PhoneOff, RefreshCw, ShieldCheck } from "lucide-react";
import { useParams } from "next/navigation";
import { Permissions } from "@nexaflow/shared";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError, API_BASE, tokenStore } from "../../../src/lib/api";
import { isImpersonating } from "../../../src/lib/jwtDecode";
import { QUALITY, limitLabel, numberConnectionStatus } from "../../../src/components/numbers/labels";
import { SecondaryNumberSignup } from "../../../src/components/numbers/SecondaryNumberSignup";
import { inboxDefaultNumberKey, readInboxDefaultNumber, saveInboxDefaultNumber } from "../../../src/lib/inboxDefaultNumber";

type Tab = "overview" | "profile" | "links" | "calling" | "connection" | "settings" | "move";
interface Overview {
  number: { id: string; label: string | null; displayPhoneNumber: string | null; phoneNumberId: string; wabaId: string | null; isPrimary: boolean; status: string; createdAt: string; onBusinessApp?: boolean; businessAppConnected?: boolean };
  health: { status: "available" | "unavailable"; checkedAt: string; qualityRating: string | null; messagingLimit: string | null; phoneStatus: string | null; nameStatus: string | null; verifiedName?: string; throughput?: string; businessPortfolioId?: string; verificationStatus: string | null; messagingStatus: string | null; reason: string | null; entities?: Array<{ type: "PHONE_NUMBER" | "WABA" | "BUSINESS" | "APP"; messagingStatus: string }> };
  businessVerification?: string | null;
  events: Array<{ id: string; kind: "quality" | "limit"; previous: string | null; current: string | null; createdAt: string }>;
  last30Days: { sent: number; failed: number; openChats: number };
  lastIncomingMessageAt?: string | null;
}
interface Profile { about: string; description: string; address: string; email: string; websites: string[]; vertical: string; profilePictureUrl?: string }

const DEMO_PROFILE: Profile = {
  about: "Appointments and customer support",
  description: "Welcome to the demo salon. Message us to book an appointment, ask about services, or check your booking.",
  address: "24 Market Road, New Delhi",
  email: "hello@example.com",
  websites: ["https://example.com"],
  vertical: "BEAUTY",
  profilePictureUrl: "/brand/nexadly-app-192.png",
};

const VERTICALS: Array<[string, string]> = [
  ["OTHER", "Other"], ["AUTO", "Automotive"], ["BEAUTY", "Beauty, spa and salon"], ["APPAREL", "Clothing"], ["EDU", "Education"],
  ["ENTERTAIN", "Entertainment"], ["EVENT_PLAN", "Event planning"], ["FINANCE", "Finance"], ["GROCERY", "Grocery"], ["GOVT", "Public service"],
  ["HOTEL", "Hotel"], ["HEALTH", "Health"], ["NONPROFIT", "Non-profit"], ["PROF_SERVICES", "Professional services"], ["RETAIL", "Shopping and retail"],
  ["TRAVEL", "Travel"], ["RESTAURANT", "Restaurant"],
];
const UNAVAILABLE: Record<string, string> = {
  missing_credentials: "This number isn't connected to WhatsApp yet, so its health can't be checked.",
  invalid_credentials: "Meta rejected this number's access token. It may have expired or been revoked. Update the connection credentials, then check again.",
  meta_unavailable: "WhatsApp didn't answer the health check. Try again in a moment.",
  disabled: "This number is disconnected.",
  status_refresh_required: "Meta confirmed deregistration. Check the current phone status before reconnecting.",
};
const input = "nx-workspace-field mt-2 min-h-11 w-full";
const profileInput = "nx-workspace-field mt-1.5 min-h-9 w-full";
const displayNameButton = "nx-workspace-button !min-h-8 !px-2.5 text-sm";
const phoneDigits = (value: string) => value.replace(/[+\s().-]/g, "");
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
const pretty = (v: string | null) => (v ? v.replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase()) : "—");
const eventValue = (kind: string, v: string | null) => (kind === "quality" ? (v ? QUALITY[v.toUpperCase()]?.label ?? pretty(v) : "not rated") : v ? limitLabel(v) : "unknown");
const healthEntityNames = { PHONE_NUMBER: "Phone number", WABA: "WhatsApp account", BUSINESS: "Business portfolio", APP: "Meta app" };
const READ_RECEIPT_OPTIONS = [
  { value: "arrival", label: "As soon as a message arrives", description: "Customers see blue ticks even if nobody has opened the chat yet." },
  { value: "open", label: "When someone opens the chat", description: "Customers see blue ticks when an agent reads the conversation." },
  { value: "never", label: "Never", description: "Customers do not receive automatic read receipts." },
] as const;
type ReadReceiptMode = (typeof READ_RECEIPT_OPTIONS)[number]["value"];
type ReadReceiptSettings = { readReceiptsOnOpen: boolean; readReceiptsOnArrival: boolean; typingIndicatorEnabled: boolean };

function receiptMode(settings: ReadReceiptSettings): ReadReceiptMode {
  if (settings.readReceiptsOnArrival) return "arrival";
  return settings.readReceiptsOnOpen ? "open" : "never";
}

/** "nexadly.com" is what people type; WhatsApp needs the full link. */
function withHttps(website: string) {
  const link = website.trim();
  return !link || /^https?:\/\//i.test(link) ? link : `https://${link}`;
}

function ProfilePreview({ profile, name }: { profile: Profile; name: string }) {
  const category = VERTICALS.find(([value]) => value === profile.vertical)?.[1];
  return (
    <aside className="self-start">
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--nx-muted)]">Preview</h3>
      <div className="nx-surface overflow-hidden">
        <div className="border-b border-[var(--nx-border)] p-5 text-center">
          {profile.profilePictureUrl && <img src={profile.profilePictureUrl} alt="" className="mx-auto mb-3 size-16 rounded-full object-cover" />}
          <p className="font-semibold">{name}</p>
          <p className="mt-1 text-xs text-[var(--nx-muted)]">Business account{category ? ` · ${category}` : ""}</p>
        </div>
        <div className="space-y-2 break-words p-4 text-sm text-[var(--nx-muted)]">
          {profile.about && <p>{profile.about}</p>}
          {profile.description && <p>{profile.description}</p>}
          {profile.address && <p>{profile.address}</p>}
          {profile.email && <p className="flex items-start gap-2"><Mail size={15} className="mt-0.5 shrink-0" aria-hidden="true" />{profile.email}</p>}
          {profile.websites.map((website, index) => /^https?:\/\//i.test(website) && (
            <a key={index} href={website} target="_blank" rel="noreferrer" className="flex items-start gap-2 text-blue-700 hover:underline dark:text-blue-300">
              <Globe2 size={15} className="mt-0.5 shrink-0" aria-hidden="true" /><span className="min-w-0 break-all">{website}</span>
            </a>
          ))}
        </div>
      </div>
    </aside>
  );
}

export default function WhatsAppNumberPage() {
  const id = useParams<{ id: string }>()?.id;
  return id ? <WhatsAppNumberDetail key={id} id={id} /> : null;
}

function WhatsAppNumberDetail({ id }: { id: string }) {
  const { user, access, features, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN"] });
  const [tab, setTab] = useState<Tab>("overview");
  const [demoCall, setDemoCall] = useState<"idle" | "incoming" | "active" | "ended">("idle");
  const [demoMuted, setDemoMuted] = useState(false);
  const [calling, setCalling] = useState<boolean | null>(null);
  const [browserCalling,setBrowserCalling] = useState<boolean|null>(null);
  const [browserCallingError, setBrowserCallingError] = useState(false);
  const [callingCheckedAt, setCallingCheckedAt] = useState<string | null>(null);
  const canConfigureCalling = user?.role === "BUSINESS_ADMIN" && (!access || [Permissions.WABA_CONFIGURE, Permissions.WHATSAPP_CALL_ANSWER, Permissions.CONVERSATION_READ, Permissions.CONVERSATION_REPLY].every(permission => access.permissions.includes(permission)));
  useEffect(()=>{if(!user||tab!=="calling")return;let cancelled=false;setBrowserCalling(null);setBrowserCallingError(false);void api.get<{enabled:boolean}>("/api/v1/whatsapp-calls/discovery").then(result=>{if(!cancelled)setBrowserCalling(result.enabled);}).catch(()=>{if(!cancelled)setBrowserCallingError(true);});return()=>{cancelled=true;};},[user,tab]);
  async function loadCalling(enabled?: boolean) {
    if (!canConfigureCalling) return;
    setBusy(true);
    setErr(null);
    setNotice(null);
    const path = `/api/v1/whatsapp/numbers/${encodeURIComponent(id)}/calling`;
    try {
      const result = enabled === undefined ? await api.get<{ enabled: boolean }>(path) : await api.put<{ enabled: boolean }>(path, { enabled });
      setCalling(result.enabled);
      setCallingCheckedAt(new Date().toISOString());
      if (enabled !== undefined) setNotice(result.enabled === enabled ? "Meta confirmed the calling settings." : "Meta returned a different calling status.");
    } catch (error) {
      setCalling(null);
      setErr(error instanceof ApiClientError ? error.message : "Could not load calling settings.");
    } finally { setBusy(false); }
  }
  const [publicKey, setPublicKey] = useState("");
  const [flowsKeyOpen, setFlowsKeyOpen] = useState(false);
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [pinOpen, setPinOpen] = useState(false);
  const pinDialog = useRef<HTMLDialogElement>(null);
  const [disconnectRequested, setDisconnectRequested] = useState(false);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const requested = params.get("tab");
    if (requested === "profile" || requested === "links" || requested === "calling" || requested === "settings" || requested === "connection" || requested === "move") setTab(requested);
    setPinOpen(params.get("section") === "pin");
    setFlowsKeyOpen(params.get("section") === "flows-key");
    setDisconnectRequested(requested === "move" && params.get("section") === "disconnect");
  }, []);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [demoSavedProfile, setDemoSavedProfile] = useState(DEMO_PROFILE);
  const displayDialog = useRef<HTMLDialogElement>(null);
  const [displayAction, setDisplayAction] = useState<"name" | "verify">("name");
  const [switchPin, setSwitchPin] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [displayError, setDisplayError] = useState("");
  const [demoDraft, setDemoDraft] = useState<Profile | null>(DEMO_PROFILE);
  const [profileErr, setProfileErr] = useState<string | null>(null);
  const [linkResult, setLinkResult] = useState<{ message: string; url: string; svg: string } | null>(null);
  const [message, setMessage] = useState("");
  const link = linkResult?.message === message ? linkResult : null;
  const [profileRetry, setProfileRetry] = useState(0);
  const [label, setLabel] = useState("");
  const [isInboxDefault, setIsInboxDefault] = useState(false);
  const preferenceKey = user?.tenantId ? inboxDefaultNumberKey(user.id, user.tenantId) : null;
  useEffect(() => {
    try { setIsInboxDefault(Boolean(preferenceKey && user?.tenantId && readInboxDefaultNumber(user.id, user.tenantId) === id)); }
    catch { setIsInboxDefault(false); }
  }, [id, preferenceKey, user?.id, user?.tenantId]);

  function makeInboxDefault() {
    if (!preferenceKey) return;
    setErr(null);
    try {
      if (!user?.tenantId) return;
      saveInboxDefaultNumber(user.id, user.tenantId, id);
      setIsInboxDefault(true);
      setNotice("Default Inbox number saved for this browser.");
    } catch (error) {
      setErr(error instanceof Error ? error.message : "This browser could not save the default Inbox number.");
    }
  }
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const disconnectDialog = useRef<HTMLDialogElement>(null);
  const [disconnectStep, setDisconnectStep] = useState<"export" | "confirm">("confirm");
  const [disconnectNumberValue, setDisconnectNumberValue] = useState("");
  const [disconnectError, setDisconnectError] = useState("");
  const canDisconnect = overview?.number.status === "ACTIVE" && !overview.number.isPrimary;
  const displayedNumber = overview?.number.displayPhoneNumber;
  const confirmPhone = displayedNumber && /^\d+$/.test(phoneDigits(displayedNumber)) ? displayedNumber : null;
  const disconnectConfirmation = confirmPhone ?? overview?.number.phoneNumberId;
  const disconnectMatches = Boolean(disconnectConfirmation) && (confirmPhone
    ? phoneDigits(disconnectNumberValue) === phoneDigits(confirmPhone)
    : disconnectNumberValue.trim() === disconnectConfirmation);

  function openDisconnect(step: "export" | "confirm") {
    setDisconnectNumberValue("");
    setDisconnectError("");
    setDisconnectStep(step);
    if (!disconnectDialog.current?.open) disconnectDialog.current?.showModal();
  }

  useEffect(() => {
    if (tab !== "move" || !disconnectRequested || !canDisconnect) return;
    setDisconnectRequested(false);
    openDisconnect("export");
  }, [tab, disconnectRequested, canDisconnect]);

  const deregisterDialog = useRef<HTMLDialogElement>(null);
  const [deregisterId, setDeregisterId] = useState("");
  const [deregisterError, setDeregisterError] = useState("");
  const [deregisterNotice, setDeregisterNotice] = useState("");
  const [deregisterOpen, setDeregisterOpen] = useState(false);
  const deregisterResult = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (deregisterNotice) {
      deregisterResult.current?.focus();
    }
  }, [deregisterNotice]);

  async function deregister(event: FormEvent) {
    event.preventDefault();
    const number = overview?.number;
    if (busy || !number || !canDeregister || deregisterId.trim() !== number.phoneNumberId) return;
    setBusy(true);
    setDeregisterError("");
    setDeregisterNotice("");
    setNotice(null);
    try {
      await api.post(`/api/v1/whatsapp/numbers/${encodeURIComponent(number.id)}/deregister`, {
        phoneNumberId: number.phoneNumberId,
      });
      deregisterDialog.current?.close();
      setDeregisterOpen(false);
      setDeregisterNotice("Meta confirmed deregistration. Refreshing the current phone status…");
      // The old connected check is stale after a confirmed provider mutation.
      // A failed refresh must leave status unknown, rather than enabling retry.
      setOverview(current => current ? { ...current, health: {
        ...current.health, status: "unavailable", phoneStatus: null, reason: "status_refresh_required",
      } } : current);
      const refreshed = await loadOverview();
      setDeregisterNotice(refreshed?.health.status === "available" && refreshed.health.phoneStatus
        ? `Meta confirmed deregistration. Current phone status: ${pretty(refreshed.health.phoneStatus)}.`
        : "Meta confirmed deregistration. The current phone status could not be checked; check status before reconnecting.");
    } catch (error) {
      setDeregisterError(error instanceof ApiClientError ? error.message : "Could not verify deregistration.");
    } finally {
      setBusy(false);
    }
  }

  const [readReceipts, setReadReceipts] = useState<ReadReceiptMode | null>(null);
  const [datasetIds, setDatasetIds] = useState<string[]>([]);
  const [datasetNotice, setDatasetNotice] = useState("");
  const [datasetError, setDatasetError] = useState("");
  const [checkingDataset, setCheckingDataset] = useState(false);
  const datasetDialog = useRef<HTMLDialogElement>(null);
  const [datasetName, setDatasetName] = useState("");
  const [createDatasetError, setCreateDatasetError] = useState("");
  const [creatingDataset, setCreatingDataset] = useState(false);

  async function checkDataset() {
    setCheckingDataset(true);
    setDatasetNotice("");
    setDatasetError("");
    setDatasetIds([]);
    try {
      const result = await api.get<{ status: string; datasetIds: string[] }>(
        `/api/v1/whatsapp/numbers/${encodeURIComponent(id)}/conversions-dataset`,
      );
      setDatasetIds(result.datasetIds);
      setDatasetNotice(result.status === "unavailable" ? "Connect a Meta account to check its dataset."
        : result.datasetIds.length ? `Dataset ID: ${result.datasetIds.join(", ")}` : "Meta returned no dataset for this account.");
    } catch (error) {
      setDatasetError(error instanceof ApiClientError ? error.message : "Could not check the dataset.");
    } finally {
      setCheckingDataset(false);
    }
  }

  async function createDataset(event: FormEvent) {
    event.preventDefault();
    const name = datasetName.trim();
    if (creatingDataset || checkingDataset || datasetIds.length || !name) return;
    setCreatingDataset(true);
    setCreateDatasetError("");
    setDatasetNotice("");
    setDatasetError("");
    try {
      const result = await api.post<{ created: boolean; datasetIds: string[] }>(
        `/api/v1/whatsapp/numbers/${encodeURIComponent(id)}/conversions-dataset`,
        { name },
      );
      setDatasetIds(result.datasetIds);
      setDatasetNotice(`${result.created ? "Dataset created" : "This account already has a dataset"}. Dataset ID: ${result.datasetIds.join(", ")}`);
      datasetDialog.current?.close();
    } catch (error) {
      setCreateDatasetError(error instanceof ApiClientError ? error.message : "Could not verify dataset creation.");
    } finally {
      setCreatingDataset(false);
    }
  }

  const [typingIndicator, setTypingIndicator] = useState(false);
  const [receiptError, setReceiptError] = useState("");
  useEffect(() => {
    if (!user || !id || tab !== "settings") return;
    const controller = new AbortController();
    setReadReceipts(null);
    setReceiptError("");
    api.get<ReadReceiptSettings>(`/api/v1/whatsapp/numbers/${encodeURIComponent(id)}/read-receipts`, { signal: controller.signal })
      .then(value => { if (!controller.signal.aborted) { setReadReceipts(receiptMode(value)); setTypingIndicator(value.typingIndicatorEnabled); } })
      .catch(() => { if (!controller.signal.aborted) setReceiptError("Could not load read receipts."); });
    return () => controller.abort();
  }, [user, id, tab]);

  async function saveReadReceipts(mode: ReadReceiptMode, typingIndicatorEnabled = typingIndicator) {
    setBusy(true);
    setReceiptError("");
    try {
      const saved = await api.put<ReadReceiptSettings>(
        `/api/v1/whatsapp/numbers/${encodeURIComponent(id)}/read-receipts`,
        { readReceiptsOnOpen: mode === "open", readReceiptsOnArrival: mode === "arrival", typingIndicatorEnabled: mode !== "never" && typingIndicatorEnabled },
      );
      setReadReceipts(receiptMode(saved));
      setTypingIndicator(saved.typingIndicatorEnabled);
    } catch (error) {
      setReceiptError(error instanceof ApiClientError ? error.message : "Could not save read receipts.");
    } finally {
      setBusy(false);
    }
  }

  const [checking, setChecking] = useState(false);
  const [registrationPin, setRegistrationPin] = useState("");

  const loadOverview = useCallback(async (signal?: AbortSignal) => {
    setChecking(true);
    setErr(null);
    try {
      const o = await api.get<Overview>(`/api/v1/whatsapp/numbers/${id}/overview`, { signal });
      if (signal?.aborted) return;
      setOverview(o);
      setLabel(o.number.label ?? "");
      return o;
    } catch (e) {
      if (!signal?.aborted) setErr(e instanceof ApiClientError ? e.message : "Unable to load this number.");
    } finally {
      if (!signal?.aborted) setChecking(false);
    }
  }, [id]);
  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    void loadOverview(controller.signal);
    return () => controller.abort();
  }, [user, loadOverview]);

  const demoProfile = typeof window !== "undefined"
    && ["localhost", "127.0.0.1"].includes(window.location.hostname)
    && id?.startsWith("localdemo_") && id.endsWith("_number2")
    && overview?.health.reason === "missing_credentials";

  useEffect(() => {
    const dialog = pinDialog.current;
    if (pinOpen && overview && dialog && !dialog.open) dialog.showModal();
  }, [pinOpen, overview, tab]);

  useEffect(() => {
    if (!user || tab !== "profile" || profile || !overview) return;
    if (demoProfile) return;
    const controller = new AbortController();
    setProfileErr(null);
    api.get<Profile>(`/api/v1/whatsapp/numbers/${id}/profile`, { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setProfile(data); })
      .catch((e) => { if (!controller.signal.aborted) setProfileErr(e instanceof ApiClientError ? e.message : "Unable to load the profile."); });
    return () => controller.abort();
  }, [user, id, tab, profile, profileRetry, overview, demoProfile]);

  useEffect(() => {
    if (!user || tab !== "links") return;
    const controller = new AbortController();
    const t = setTimeout(() => {
      api.get<{ url: string; svg: string }>(`/api/v1/whatsapp/numbers/${id}/link${message ? `?message=${encodeURIComponent(message)}` : ""}`, { signal: controller.signal })
        .then((data) => { if (!controller.signal.aborted) setLinkResult({ ...data, message }); })
        .catch((e) => { if (!controller.signal.aborted) { setLinkResult(null); setErr(e instanceof ApiClientError ? e.message : "Unable to build the link."); } });
    }, 300);
    return () => { clearTimeout(t); controller.abort(); };
  }, [user, id, tab, message]);

  async function copyLink(url: string, label = "Link") {
    try {
      await navigator.clipboard.writeText(url);
      setErr(null);
      setNotice(`${label} copied.`);
    } catch {
      setNotice(null);
      setErr(`Could not copy ${label.toLowerCase()}. Select the text to copy it manually.`);
    }
  }

  function openDisplayDialog(action: "name" | "verify") {
    setDisplayAction(action);
    setSwitchPin("");
    setDisplayName("");
    setDisplayError("");
    displayDialog.current?.showModal();
  }

  async function submitDisplayName(event: FormEvent) {
    event.preventDefault();
    if (busy || !overview || demoProfile) return;
    const switching = displayAction === "verify";
    if (switching ? !canSwitchDisplayName || !/^\d{6}$/.test(switchPin) : displayName.trim().length < 2) return;
    setBusy(true);
    setDisplayError("");
    try {
      if (switching) {
        const number = overview.number;
        if (number.isPrimary) {
          await api.post("/api/v1/whatsapp/config/register", { phoneNumberId: number.phoneNumberId, pin: switchPin });
        } else {
          await api.post(`/api/v1/whatsapp/numbers/${encodeURIComponent(number.id)}/register`, { pin: switchPin });
        }
      } else {
        await api.put(`/api/v1/whatsapp/numbers/${encodeURIComponent(id)}/display-name`, { name: displayName.trim() });
      }
      displayDialog.current?.close();
      setNotice(switching ? "Meta confirmed re-registration. Check the display name status for the latest result." : "Meta accepted the display name request.");
      await loadOverview();
    } catch (error) {
      setDisplayError(error instanceof ApiClientError ? error.message : switching ? "Could not re-register the number." : "Could not submit the display name.");
    } finally {
      setBusy(false);
    }
  }

  async function saveProfile(e: FormEvent) {
    e.preventDefault();
    if (!profile) return;
    setBusy(true); setErr(null); setNotice(null);
    try {
      setProfile(await api.put<Profile>(`/api/v1/whatsapp/numbers/${id}/profile`, {
        about: profile.about.trim() || undefined, description: profile.description.trim(), address: profile.address.trim(),
        email: profile.email.trim(), websites: profile.websites.map(withHttps).filter(Boolean), vertical: profile.vertical,
      }));
      setNotice("Profile saved at WhatsApp.");
    } catch (e2) {
      setErr(e2 instanceof ApiClientError ? e2.message : "Unable to save the profile.");
    } finally { setBusy(false); }
  }

  async function patch(body: Record<string, unknown>, done: string) {
    setBusy(true); setErr(null); setNotice(null);
    try {
      await api.patch(`/api/v1/whatsapp/numbers/${id}`, body);
      setNotice(done);
      await loadOverview();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to save.");
    } finally { setBusy(false); }
  }

  async function disconnectNumber(event: FormEvent) {
    event.preventDefault();
    if (busy || !canDisconnect || !disconnectMatches) return;
    setBusy(true);
    setDisconnectError("");
    setNotice(null);
    try {
      await api.patch(`/api/v1/whatsapp/numbers/${encodeURIComponent(id)}`, { status: "DISABLED" });
      setOverview(current => current ? { ...current, number: { ...current.number, status: "DISABLED" } } : current);
      disconnectDialog.current?.close();
      setNotice("Number disconnected from Nexadly.");
      await loadOverview();
    } catch (error) {
      setDisconnectError(error instanceof ApiClientError ? error.message : "Could not disconnect the number.");
    } finally {
      setBusy(false);
    }
  }

  async function resubscribe() {
    setBusy(true); setErr(null); setNotice(null);
    try {
      const { subscribed } = await api.post<{ subscribed: boolean }>(`/api/v1/whatsapp/numbers/${encodeURIComponent(id)}/resubscribe`, {});
      if (subscribed) setNotice("Meta confirmed the webhook subscription.");
      else setErr("Meta did not confirm the subscription. Refresh this number’s connection and try again.");
    } catch (error) {
      setErr(error instanceof ApiClientError ? error.message : "Could not retry the webhook subscription.");
    } finally { setBusy(false); }
  }

  async function changeProfilePhoto(file: File) {
    if (busy) return;
    if (!["image/jpeg", "image/png"].includes(file.type) || file.size > 5 * 1024 * 1024) {
      setNotice(null);
      setErr("Choose a JPEG or PNG photo up to 5 MB.");
      return;
    }
    setBusy(true); setErr(null); setNotice(null);
    try {
      const updated = await api.put<Profile>(`/api/v1/whatsapp/numbers/${encodeURIComponent(id)}/profile/photo`, undefined, {
        body: file, headers: { "Content-Type": file.type },
      });
      setProfile(current => current ? { ...current, profilePictureUrl: updated.profilePictureUrl ?? current.profilePictureUrl } : updated);
      setNotice("Meta accepted the profile photo. It may take a moment to appear in WhatsApp.");
    } catch (error) {
      setErr(error instanceof ApiClientError ? error.message : "Could not update the profile photo.");
    } finally { setBusy(false); }
  }

  async function saveFlowsKey(event: FormEvent) {
    event.preventDefault();
    if (busy || !publicKey.trim()) return;
    setBusy(true); setErr(null); setNotice(null);
    try {
      await api.put(`/api/v1/whatsapp/numbers/${encodeURIComponent(id)}/flows-public-key`, { publicKey });
      setPublicKey("");
      setNotice("Meta confirmed the Flows public key upload.");
    } catch (error) {
      setErr(error instanceof ApiClientError ? error.message : "Could not upload the Flows public key.");
    } finally { setBusy(false); }
  }

  async function saveTwoStepPin(event: FormEvent) {
    event.preventDefault();
    if (busy || !/^\d{6}$/.test(newPin) || newPin !== confirmPin) return;
    setBusy(true);
    setErr(null);
    setNotice(null);
    try {
      await api.put(`/api/v1/whatsapp/numbers/${encodeURIComponent(id)}/two-step-pin`, { pin: newPin });
      pinDialog.current?.close();
      setNotice("Meta confirmed the two-step PIN change.");
    } catch (error) {
      setErr(error instanceof ApiClientError ? error.message : "Could not change the two-step PIN.");
    } finally {
      setNewPin("");
      setBusy(false);
    }
  }

  async function registerNumber(event: FormEvent) {
    event.preventDefault();
    if (registrationPin && !/^\d{6}$/.test(registrationPin)) return;
    setBusy(true); setErr(null); setNotice(null);
    try {
      await api.post(`/api/v1/whatsapp/numbers/${encodeURIComponent(id)}/register`, registrationPin ? { pin: registrationPin } : {});
      await loadOverview();
      setNotice("Meta confirmed registration for this number.");
    } catch (error) {
      setErr(error instanceof ApiClientError ? error.message : "Could not register this number.");
    } finally {
      setRegistrationPin("");
      setBusy(false);
    }
  }

  if (loading || !user) return <PortalLoading />;
  const n = overview?.number;
  const h = overview?.health;
  const impersonating = isImpersonating(tokenStore.getAccess());
  const canDeregister = !busy && !checking && !impersonating && !n?.businessAppConnected && n?.status === "ACTIVE" && Boolean(n.wabaId)
    && h?.status === "available" && h.phoneStatus?.toUpperCase() === "CONNECTED";
  const deregisterBlockedReason = impersonating ? "Deregistration is unavailable during a support session. Sign in as the workspace owner."
    : n?.businessAppConnected ? "This number is managed in the WhatsApp Business app. Disconnect it there: Settings, Account, Business Platform."
    : !n || n.status !== "ACTIVE" || !n.wabaId ? "An active Meta connection is required before deregistration."
    : checking ? "Checking the current Meta phone status…"
    : !h ? "Meta phone status has not been checked. Check status before deregistering."
    : h.status !== "available" ? "Meta phone status is unavailable. Check status before deregistering."
    : !h.phoneStatus ? "Meta did not confirm a phone status. Check status before deregistering."
    : h.phoneStatus.toUpperCase() === "DISCONNECTED" ? "Meta reports this number is already disconnected. No further deregistration is needed."
    : h.phoneStatus.toUpperCase() !== "CONNECTED" ? `Meta phone status is ${pretty(h.phoneStatus)}. Deregistration requires a connected number.`
    : "";
  const canSwitchDisplayName = n?.status === "ACTIVE" && h?.status === "available"
    && ["APPROVED", "AVAILABLE_WITHOUT_REVIEW"].includes(h.nameStatus ?? "");
  const managerUrl = n?.wabaId && /^\d+$/.test(n.wabaId) ? `https://business.facebook.com/wa/manage/phone-numbers/?waba_id=${n.wabaId}` : null;
  const q = h?.qualityRating ? QUALITY[h.qualityRating.toUpperCase()] : null;
  const connection = n ? numberConnectionStatus(n.status, h) : null;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <div className="w-full min-w-0">
      <p className="mb-2 text-sm"><Link href="/whatsapp-numbers" className="text-[var(--nx-muted)] hover:underline">← WhatsApp Numbers</Link></p>
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-[var(--nx-text)]">{n ? n.label || n.displayPhoneNumber || "WhatsApp number" : "WhatsApp number"}</h1>
          {n && <p className="text-sm text-[var(--nx-muted)]">{n.displayPhoneNumber ?? "Phone number not saved"}{n.isPrimary ? " · Primary" : ""}{n.status !== "ACTIVE" ? " · Disconnected" : h?.phoneStatus ? ` · ${pretty(h.phoneStatus)}` : ""}</p>}
        </div>
        {n && <div className="flex flex-wrap gap-2">
          {managerUrl && <a href={managerUrl} target="_blank" rel="noreferrer" className="nx-workspace-button min-h-10">WhatsApp Manager <ArrowUpRight size={16} aria-hidden="true" /></a>}
          <Link className="nx-workspace-button min-h-10" href={`/inbox?number=${encodeURIComponent(n.id)}`}>Inbox</Link>
          {n.isPrimary && <Link className="nx-workspace-button min-h-10" href="/dashboard/templates">Templates</Link>}
        </div>}
      </header>
      <div role="tablist" aria-label="WhatsApp number settings" className="nx-workspace-tabs mb-4 w-fit max-w-full">
        {([["overview", "Overview"], ["profile", "Profile"], ["links", "QR & links"], ["calling", "Calling"], ["connection", "Connection"], ["settings", "Settings"], ["move", "Move / Disconnect"]] as const).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} type="button" onClick={() => { setTab(k); setErr(null); setNotice(null); if (k !== "settings") { setRegistrationPin(""); setNewPin(""); } }}
            className="nx-workspace-tab min-h-8 gap-2 aria-selected:bg-[#13bd89] aria-selected:text-[#0c2119] dark:aria-selected:bg-[var(--ag-green-strong)] dark:aria-selected:text-white">{l}{k === "calling" && <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-amber-900">Beta</span>}</button>
        ))}
      </div>
      {err && <p role="alert" className="mb-3 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950 p-3 text-sm text-red-700 dark:text-red-300">{err}</p>}
      {notice && <p role="status" className="mb-3 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950 p-3 text-sm text-emerald-800 dark:text-emerald-300">{notice}</p>}
      {!overview && !err && <p className="text-sm text-[var(--nx-muted)]">Checking this number with WhatsApp…</p>}
      {!overview && err && <button type="button" disabled={checking} className="nx-workspace-button mb-3" onClick={() => void loadOverview()}>Retry loading number</button>}

      {tab === "overview" && overview && h && (
        <div className="space-y-4">
          <section className="nx-surface space-y-3 p-4" aria-labelledby="number-status">
            <h2 id="number-status" className="font-semibold">Status</h2>
            <p className="text-sm text-[var(--nx-muted)]">Phone verification, Meta registration and messaging availability are separate checks. Numbers in the same Meta business portfolio share a messaging limit.</p>
          {h.status === "unavailable" ? (
            <p className="rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950 p-4 text-sm text-amber-800 dark:text-amber-300">{UNAVAILABLE[h.reason ?? ""] ?? "Health isn't available right now."}</p>
          ) : (
            <dl className="grid gap-x-6 gap-y-3 py-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
              {[
                ["Meta connection", connection?.label ?? "Not checked"],
                ["Meta phone status", pretty(h.phoneStatus)],
                ["Quality", <span key="quality" className={`rounded-full px-2 py-0.5 text-xs font-semibold ${q?.tone ?? "bg-[var(--nx-surface-raised)]"}`}>{q?.label ?? pretty(h.qualityRating)}</span>],
                ["Messaging limit", limitLabel(h.messagingLimit)],
                ["Display name", pretty(h.nameStatus)],
                ["Throughput · Meta status", [h.throughput, h.phoneStatus].filter(Boolean).map((value) => pretty(value ?? null)).join(" · ") || "—"],
                ["Two-step PIN", <button key="pin" type="button" onClick={() => { setTab("settings"); setPinOpen(true); }} className="text-left text-blue-700 underline underline-offset-2 dark:text-blue-300">Manage PIN</button>],
                ["Sending", pretty(h.messagingStatus)],
                ["Phone verification", pretty(h.verificationStatus)],
                ["Added to Nexadly", n ? when(n.createdAt) : "—"],
                ["Checked with Meta", when(h.checkedAt)],
              ].map(([label, value]) => (
                <div key={String(label)} className="min-w-0">
                  <dt className="text-xs text-[var(--nx-muted)]">{label}</dt><dd className="mt-1 break-words font-medium">{value}</dd>
                </div>
              ))}
            </dl>
          )}
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--nx-muted)]">
              {h.status === "unavailable" && <span>Last checked {when(h.checkedAt)}</span>}
              <button type="button" disabled={checking} onClick={() => void loadOverview()} className="nx-workspace-button">{checking ? "Checking…" : "Health check"}</button>
            </div>
          </section>
          {n && <section className="nx-surface space-y-3 p-4">
            <h2 className="font-semibold">IDs</h2>
            <p className="text-sm text-[var(--nx-muted)]">Meta identifiers for this phone number, WhatsApp Business Account and business portfolio.</p>
            <dl className="grid gap-3 sm:grid-cols-2">
              {([["Phone number ID", n.phoneNumberId], ["WhatsApp Business Account ID", n.wabaId], ["Business portfolio ID", h.businessPortfolioId]] as const).map(([label, value]) => (
                <div key={label} className="min-w-0 rounded-lg border border-[var(--nx-border)] px-3 py-2 text-sm">
                  <dt className="text-xs text-[var(--nx-muted)]">{label}</dt>
                  <dd className="flex min-w-0 items-center justify-between gap-2">
                    <span className="break-all font-mono">{value ?? "—"}</span>
                    {value && <button type="button" className="nx-workspace-button" aria-label={`Copy ${label}`} onClick={() => void copyLink(value, label)}><Copy size={15} aria-hidden="true" /></button>}
                  </dd>
                </div>
              ))}
            </dl>
            {managerUrl && <a href={managerUrl} target="_blank" rel="noreferrer" className="nx-workspace-button">Open in WhatsApp Manager <ArrowUpRight size={15} aria-hidden="true" /></a>}
          </section>}
          <section className="nx-surface p-4" aria-labelledby="meta-account-status">
            <h2 id="meta-account-status" className="text-sm font-semibold text-[var(--nx-text)]">Meta account status</h2>
            <dl className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              <div><dt className="text-xs text-[var(--nx-muted)]">Business verification</dt><dd className="text-sm font-medium">{overview.businessVerification ? pretty(overview.businessVerification) : "Unavailable"}</dd></div>
              {h.entities?.map((entity) => <div key={entity.type}><dt className="text-xs text-[var(--nx-muted)]">{healthEntityNames[entity.type]}</dt><dd className="text-sm font-medium">{pretty(entity.messagingStatus)}</dd></div>)}
            </dl>
          </section>
          <dl className="grid grid-cols-3 gap-3">
            {[["Sent (30 days)", overview.last30Days.sent], ["Failed (30 days)", overview.last30Days.failed], ["Open chats", overview.last30Days.openChats]].map(([l, v]) => (
              <div key={l} className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] p-3"><dt className="text-xs text-[var(--nx-muted)]">{l}</dt><dd className="text-lg font-semibold text-[var(--nx-text)]">{Number(v).toLocaleString()}</dd></div>
            ))}
          </dl>
          <section className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4">
            <h2 className="text-sm font-semibold text-[var(--nx-text)]">Quality and limit changes</h2>
            {overview.events.length === 0 ? <p className="mt-2 text-sm text-[var(--nx-muted)]">No changes recorded yet. Changes appear here each time this page checks the number.</p> : (
              <ul className="mt-2 space-y-1.5 text-sm">
                {overview.events.map((e) => (
                  <li key={e.id} className="flex flex-wrap justify-between gap-2">
                    <span>{e.kind === "quality" ? "Quality" : "Daily limit"} was <strong>{eventValue(e.kind, e.previous)}</strong>, now <strong>{eventValue(e.kind, e.current)}</strong></span>
                    <span className="text-xs text-[var(--nx-muted)]">{when(e.createdAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {tab === "profile" && demoProfile && (
        <section aria-labelledby="demo-business-profile">
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <div className="nx-surface min-w-0 p-5">
          <div className="flex flex-wrap items-center gap-4">
            <img src={demoSavedProfile.profilePictureUrl} alt="Demo business profile photo" className="size-16 rounded-full object-cover" />
            <div><h2 id="demo-business-profile" className="text-lg font-semibold">Business profile</h2>
              <p className="text-sm text-[var(--nx-muted)]">Demo preview</p></div>
          </div>
          {demoDraft ? <form className="mt-5 grid gap-4" onSubmit={event => {
            event.preventDefault();
            setDemoSavedProfile(demoDraft);
            setNotice("Demo profile saved.");
          }}>
            <label className="nx-workspace-button w-fit cursor-pointer focus-within:outline focus-within:outline-2">
              Change photo
              <input className="sr-only" type="file" accept="image/png,image/jpeg" onChange={event => {
                const file = event.currentTarget.files?.[0];
                if (!file || !["image/png", "image/jpeg"].includes(file.type) || file.size > 5 * 1024 * 1024) {
                  if (file) setErr("Choose a PNG or JPEG photo up to 5 MB.");
                  return;
                }
                setErr(null);
                const reader = new FileReader();
                reader.onload = () => {
                  const image = reader.result;
                  if (typeof image === "string") setDemoDraft(current => current ? { ...current, profilePictureUrl: image } : current);
                };
                reader.readAsDataURL(file);
              }} />
            </label>
            <label><span className="flex justify-between gap-3">About<span aria-hidden="true" className="tabular-nums text-[var(--nx-muted)]">{demoDraft.about.length}/139</span></span><input className={input} maxLength={139} value={demoDraft.about} onChange={event => setDemoDraft({ ...demoDraft, about: event.target.value })} /></label>
            <label><span className="flex justify-between gap-3">Description<span aria-hidden="true" className="tabular-nums text-[var(--nx-muted)]">{demoDraft.description.length}/512</span></span><textarea className={input} maxLength={512} value={demoDraft.description} onChange={event => setDemoDraft({ ...demoDraft, description: event.target.value })} /></label>
            <label><span className="flex justify-between gap-3">Address<span aria-hidden="true" className="tabular-nums text-[var(--nx-muted)]">{demoDraft.address.length}/256</span></span><input className={input} maxLength={256} value={demoDraft.address} onChange={event => setDemoDraft({ ...demoDraft, address: event.target.value })} /></label>
            <label>Email<input className={input} type="email" maxLength={128} value={demoDraft.email} onChange={event => setDemoDraft({ ...demoDraft, email: event.target.value })} /></label>
            <div className="grid gap-4 sm:grid-cols-2">
            <label>Website<input className={input} type="url" value={demoDraft.websites[0] ?? ""} onChange={event => setDemoDraft({ ...demoDraft, websites: [event.target.value, demoDraft.websites[1] ?? ""] })} /></label>
            <label>Second website<input className={input} type="url" value={demoDraft.websites[1] ?? ""} onChange={event => setDemoDraft({ ...demoDraft, websites: [demoDraft.websites[0] ?? "", event.target.value] })} /></label>
            </div>
            <label>Category<select className={`${input} nx-workspace-select`} value={demoDraft.vertical} onChange={event => setDemoDraft({ ...demoDraft, vertical: event.target.value })}>
              {VERTICALS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select></label>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className="nx-workspace-button" onClick={() => setDemoDraft(null)}>Cancel</button>
              <button type="submit" className="nx-workspace-button nx-workspace-button-primary">Save profile</button>
            </div>
          </form> : <>
            <dl className="mt-5 grid gap-5 text-sm sm:grid-cols-2">
              {[
                ["About", demoSavedProfile.about],
                ["Description", demoSavedProfile.description],
                ["Category", VERTICALS.find(([value]) => value === demoSavedProfile.vertical)?.[1]],
                ["Email", demoSavedProfile.email],
                ["Address", demoSavedProfile.address],
                ["Website", demoSavedProfile.websites[0]],
                ["Second website", demoSavedProfile.websites[1]],
              ].map(([label, value]) => <div key={label} className="min-w-0">
                <dt className="mb-2 font-medium">{label}</dt>
                <dd className="break-words rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3">{value || "—"}</dd>
              </div>)}
            </dl>
            <button type="button" className="nx-workspace-button mt-5" onClick={() => { setNotice(null); setDemoDraft(demoSavedProfile); }}>Edit profile</button>
          </>}
          </div>
          <ProfilePreview profile={demoDraft ?? demoSavedProfile} name={n?.label ?? "Demo business"} />

          </div>
          <section className="nx-surface mt-5 p-5">
            <h3 className="font-semibold">Display name</h3>
            <p className="mt-1 text-sm text-[var(--nx-muted)]">Meta reviews changes before they go live.</p>
            <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
            <p className="text-sm">{n?.label ?? "Demo business"} · Demo</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={displayNameButton} onClick={() => setNotice("Display name status is unavailable for this demo number.")}><RefreshCw size={14} aria-hidden="true" /> Check status</button>
              <button type="button" className={displayNameButton} onClick={() => openDisplayDialog("name")}><Pencil size={14} aria-hidden="true" /> Change display name</button>
              <button type="button" className={displayNameButton} onClick={() => openDisplayDialog("verify")}><ShieldCheck size={14} aria-hidden="true" /> Verify 2FA to switch</button>
            </div>
            </div>
          </section>
        </section>
      )}
      {tab === "profile" && !demoProfile && (
        profileErr ? <div className="nx-surface p-4"><p role="alert" className="mb-2 text-sm text-amber-800 dark:text-amber-200">{profileErr}</p><button type="button" className="nx-workspace-button" onClick={() => setProfileRetry((n) => n + 1)}>Retry loading profile</button></div>
        : !profile ? <p className="text-sm text-[var(--nx-muted)]">Loading the profile from WhatsApp…</p> : (
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <form onSubmit={saveProfile} className="min-w-0 space-y-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4">
            <h2 className="font-semibold">Profile</h2>
            <p className="text-sm text-[var(--nx-muted)]">Customers see this when they open your business on WhatsApp.</p>
            <div className="flex flex-wrap items-center gap-4">
              {profile.profilePictureUrl && <img src={profile.profilePictureUrl} alt="WhatsApp business profile photo" className="size-16 rounded-full object-cover" />}
              <label className="nx-workspace-button min-h-10 cursor-pointer focus-within:outline focus-within:outline-2">
                Change photo
                <input type="file" accept="image/jpeg,image/png" disabled={busy} className="sr-only" onChange={event => {
                  const file = event.currentTarget.files?.[0];
                  if (file) void changeProfilePhoto(file);
                  event.currentTarget.value = "";
                }} />
              </label>
              <span className="text-xs text-[var(--nx-muted)]">JPEG or PNG · up to 5 MB</span>
            </div>
            <label className="block text-xs font-semibold text-[var(--nx-muted)]"><span className="flex justify-between gap-3">About<span aria-hidden="true" className="tabular-nums text-[var(--nx-muted)]">{profile.about.length}/139</span></span>
              <input value={profile.about} maxLength={139} onChange={(e) => setProfile({ ...profile, about: e.target.value })} className={profileInput} />
            </label>
            <label className="block text-xs font-semibold text-[var(--nx-muted)]"><span className="flex justify-between gap-3">Description<span aria-hidden="true" className="tabular-nums text-[var(--nx-muted)]">{profile.description.length}/512</span></span>
              <textarea rows={3} value={profile.description} maxLength={512} onChange={(e) => setProfile({ ...profile, description: e.target.value })} className={`${profileInput} min-h-[78px] py-2`} />
            </label>
              <label className="block text-xs font-semibold text-[var(--nx-muted)]"><span className="flex justify-between gap-3">Address<span aria-hidden="true" className="tabular-nums text-[var(--nx-muted)]">{profile.address.length}/256</span></span>
                <input value={profile.address} maxLength={256} onChange={(e) => setProfile({ ...profile, address: e.target.value })} className={profileInput} />
              </label>
              <label className="block text-xs font-semibold text-[var(--nx-muted)]">Email
                <input type="email" value={profile.email} maxLength={128} onChange={(e) => setProfile({ ...profile, email: e.target.value })} className={profileInput} />
              </label>
            <div className="grid gap-3 sm:grid-cols-2">
              {[0, 1].map((i) => (
                <label key={i} className="block text-xs font-semibold text-[var(--nx-muted)]">{i === 0 ? "Website" : "Second website"}
                  <input type="text" inputMode="url" value={profile.websites[i] ?? ""} placeholder="https://" maxLength={256}
                    onChange={(e) => { const w = [...profile.websites]; w[i] = e.target.value; setProfile({ ...profile, websites: w }); }} className={profileInput} />
                </label>
              ))}
            </div>
              <label className="block text-xs font-semibold text-[var(--nx-muted)]">Category
                <select value={profile.vertical} onChange={(e) => setProfile({ ...profile, vertical: e.target.value })} className={`${profileInput} nx-workspace-select`}>
                  {VERTICALS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </label>
            <button type="submit" disabled={busy} className="nx-workspace-button nx-workspace-button-primary min-h-9">{busy ? "Saving…" : "Save at Meta"}</button>
          </form>
          <ProfilePreview profile={profile} name={h?.verifiedName || n?.displayPhoneNumber || "WhatsApp business"} />
          <section className="nx-surface p-4 lg:col-span-2">
            <h3 className="font-semibold">Display name</h3>
            <p className="mt-1 text-sm text-[var(--nx-muted)]">Meta reviews changes before they go live.</p>
            <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
              <div className="text-sm">
                <p className="text-xs text-[var(--nx-muted)]">Live name (what customers see)</p>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <span className="font-medium">{h?.verifiedName ?? "Unavailable"}</span>
                  {h?.nameStatus && <span className={`rounded-full px-2 py-0.5 text-xs ${h.nameStatus === "APPROVED" ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" : "bg-[var(--nx-surface-raised)]"}`}>{pretty(h.nameStatus)}</span>}
                </div>
              </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={displayNameButton} disabled={checking} onClick={() => void loadOverview()}><RefreshCw size={14} aria-hidden="true" /> Check status</button>
              <button type="button" className={displayNameButton} onClick={() => openDisplayDialog("name")}><Pencil size={14} aria-hidden="true" /> Change display name</button>
              <button type="button" className={displayNameButton} onClick={() => openDisplayDialog("verify")}><ShieldCheck size={14} aria-hidden="true" /> Verify 2FA to switch</button>
            </div>
            </div>
          </section>
          </div>
        )
      )}

      <dialog ref={displayDialog} aria-labelledby="display-name-dialog-title" onClose={() => setSwitchPin("")}
        onCancel={event => { if (busy) event.preventDefault(); }}
        className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 text-[var(--nx-text)] backdrop:bg-slate-950/50">
        <h2 id="display-name-dialog-title" className="text-lg font-semibold">{displayAction === "name" ? "Change display name" : "Verify two-step authentication?"}</h2>
        <form onSubmit={submitDisplayName} className="mt-3 grid gap-4">
          {displayAction === "name" ? <>
            <p className="text-sm text-[var(--nx-muted)]">Meta reviews a new name before it goes live.</p>
            <label className="text-sm font-medium">New display name
              <input className={input} value={displayName} onChange={event => setDisplayName(event.target.value)}
                placeholder="Your business name" minLength={2} maxLength={75} required disabled={busy} />
            </label>
            {demoProfile && <p className="text-sm text-[var(--nx-muted)]">Connect a Meta number to submit for review.</p>}
          </> : <><p className="text-sm text-[var(--nx-muted)]">
            After Meta approves the new name, re-register the number with its existing two-step PIN.
            {managerUrl && <> <a className="text-blue-700 underline dark:text-blue-300" href={managerUrl} target="_blank" rel="noreferrer">Open WhatsApp Manager</a></>}
          </p>
            <label className="text-sm font-medium">Current two-step PIN
              <input className={input} type="password" inputMode="numeric" autoComplete="off"
                value={switchPin} onChange={event => setSwitchPin(event.target.value.replace(/\D/g, ""))}
                maxLength={6} pattern="[0-9]{6}" required disabled={!canSwitchDisplayName || busy} />
            </label>
          </>}
          {displayError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{displayError}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" disabled={busy} className="nx-workspace-button !min-h-9" onClick={() => displayDialog.current?.close()}>Cancel</button>
            {displayAction === "name" && <button type="submit" disabled={busy || demoProfile || displayName.trim().length < 2}
              className="nx-workspace-button nx-workspace-button-primary !min-h-9">Submit for review</button>}
            {displayAction === "verify" && <button type="submit" disabled={busy || !canSwitchDisplayName || switchPin.length !== 6}
              className="nx-workspace-button nx-workspace-button-primary !min-h-9">Verify &amp; switch</button>}
          </div>
        </form>
      </dialog>

      {tab === "links" && (
        <div className="grid max-w-3xl gap-4 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 sm:grid-cols-[1fr_auto]">
          <div className="space-y-3">
            <label className="block text-xs font-semibold text-[var(--nx-muted)]">Message already typed for the customer (optional)
              <input value={message} maxLength={500} onChange={(e) => { setMessage(e.target.value); setErr(null); setNotice(null); }} placeholder="Hi! I'd like to know more" className={input} />
            </label>
            <p className="text-xs text-[var(--nx-muted)]">Add a short code like OFFER10 to tell where chats came from.</p>
            {link && (
              <div className="flex flex-wrap items-center gap-2">
                <code className="max-w-full break-all rounded bg-[var(--nx-surface-raised)] px-2 py-1.5 text-sm">{link.url}</code>
                <button type="button" onClick={() => void copyLink(link.url)} className="nx-workspace-button">Copy link</button>
                <a href={link.url} target="_blank" rel="noreferrer" className="nx-workspace-button">Open link</a>
                <a href={`data:image/svg+xml,${encodeURIComponent(link.svg)}`} download="whatsapp-qr.svg"
                  className="nx-workspace-button">Download QR</a>
              </div>
            )}
            <p className="text-xs text-[var(--nx-muted)]">For saved QR codes and opt-in codes, use <Link href="/qr-codes" className="font-semibold underline">QR codes</Link>.</p>
          </div>
          {link && <img alt="WhatsApp QR code" width={176} height={176} className="rounded-md border border-[var(--nx-border)] bg-[var(--nx-surface)] p-2" src={`data:image/svg+xml,${encodeURIComponent(link.svg)}`} />}
        </div>
      )}

      {tab === "calling" && <section className="nx-surface max-w-2xl space-y-4 p-5" aria-labelledby="whatsapp-calling-readiness-title">
        <div className="flex items-start gap-3"><span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]"><Phone size={20} aria-hidden="true" /></span><div><h2 id="whatsapp-calling-readiness-title" className="text-lg font-semibold">WhatsApp Calling · Beta</h2><p className="mt-1 text-sm text-[var(--nx-muted)]">Incoming WhatsApp audio is separate from your Twilio voice setup.</p></div></div>
        <dl className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4"><dt className="text-xs font-medium text-[var(--nx-muted)]">Browser answering</dt><dd className="mt-2 font-semibold">{browserCallingError?"Availability unavailable":browserCalling===null?"Checking availability…":browserCalling?"Available for permitted members":"Not activated for this session"}</dd><p className="mt-2 text-xs text-[var(--nx-muted)]">Portal activation, member permissions and number eligibility all apply.</p></div>
          <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4"><dt className="text-xs font-medium text-[var(--nx-muted)]">Meta number status</dt><dd className="mt-2"><span className={`inline-flex rounded-full border px-2 py-1 text-sm ${calling===null?"nx-status-neutral":calling?"nx-status-success":"nx-status-neutral"}`}>{calling===null?"Not checked":calling?"Enabled":"Disabled"}</span></dd><p className="mt-2 text-xs text-[var(--nx-muted)]">{callingCheckedAt&&calling!==null?`Checked ${new Date(callingCheckedAt).toLocaleString()}`:"Use Check calling status to read Meta’s current number setting."}</p></div>
        </dl>
        {canConfigureCalling?<><p className="text-sm text-[var(--nx-muted)]">First check the number at Meta. Enabling its call button does not activate browser answering or change your hours and routing.</p><div className="flex flex-wrap gap-3"><button type="button" disabled={busy} className="nx-workspace-button min-h-10 gap-2" onClick={() => void loadCalling()}><RefreshCw size={16} aria-hidden="true" />{busy?"Checking…":"Check calling status"}</button>{calling!==null&&<button type="button" disabled={busy} className={`nx-workspace-button min-h-12 ${calling?"nx-button-danger":"nx-workspace-button-primary"}`} onClick={() => void loadCalling(!calling)}>{calling?"Disable calling":"Enable calling"}</button>}{browserCalling&&<button type="button" className="nx-workspace-button min-h-10" onClick={()=>window.dispatchEvent(new CustomEvent("nexaflow:open-calling-settings",{detail:{numberId:id}}))}>Hours, routing and call button</button>}</div></>:<p className="nx-status-info rounded-xl border p-3 text-sm">Your role can view this number. Changing calling settings requires WhatsApp configuration and call access permissions.</p>}
        {browserCalling&&<button type="button" className="nx-workspace-button min-h-10 gap-2" onClick={()=>window.dispatchEvent(new Event("nexaflow:open-whatsapp-calls"))}><Phone size={16} aria-hidden="true" />Open live calls panel</button>}
        {browserCallingError&&<p className="nx-status-warning rounded-xl border p-3 text-sm">Browser availability could not be checked. Reopen this tab to retry; no calling settings were changed.</p>}
        {managerUrl&&<a href={managerUrl} target="_blank" rel="noreferrer" className="nx-workspace-button min-h-10 gap-2">Open WhatsApp Manager <ArrowUpRight size={16} aria-hidden="true" /></a>}
      </section>}

      {tab === "calling" && <section aria-labelledby="calling-demo-title" className="nx-surface mt-4 max-w-2xl p-5">
        <div className="flex items-center gap-3">
          <span className="grid size-11 place-items-center rounded-xl bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]"><Phone size={20} aria-hidden="true" /></span>
          <div><h2 id="calling-demo-title" className="font-semibold">Calling demo</h2>
            <p className="text-sm text-[var(--nx-muted)]">Simulated call. No audio or WhatsApp connection is used.</p>
          </div>
        </div>
        {demoCall !== "idle" && <div className="mt-4 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4">
          <p className="font-semibold">Demo customer</p>
          <p role="status" className="mt-1 text-sm text-[var(--nx-muted)]">{demoCall === "incoming" ? "Incoming WhatsApp call" : demoCall === "active" ? (demoMuted ? "Call connected · Muted" : "Call connected") : "Call ended"}</p>
        </div>}
        <div className="mt-4 flex flex-wrap gap-2">
          {(demoCall === "idle" || demoCall === "ended") && <button type="button" className="nx-workspace-button nx-workspace-button-primary min-h-10" onClick={() => { setDemoMuted(false); setDemoCall("incoming"); }}>Simulate incoming call</button>}
          {demoCall === "incoming" && <button type="button" className="nx-workspace-button nx-workspace-button-primary min-h-10" onClick={() => setDemoCall("active")}><Phone size={16} aria-hidden="true" /> Answer</button>}
          {demoCall === "active" && <button type="button" aria-pressed={demoMuted} className="nx-workspace-button min-h-10" onClick={() => setDemoMuted(value => !value)}>
            {demoMuted ? <MicOff size={16} aria-hidden="true" /> : <Mic size={16} aria-hidden="true" />} {demoMuted ? "Unmute" : "Mute"}
          </button>}
          {(demoCall === "incoming" || demoCall === "active") && <button type="button" className="nx-workspace-button nx-action-danger min-h-10" onClick={() => setDemoCall("ended")}><PhoneOff size={16} aria-hidden="true" /> {demoCall === "incoming" ? "Decline" : "End call"}</button>}
        </div>
      </section>}

      {(tab === "settings" || tab === "connection" || tab === "move") && n && (
        <div className={tab === "settings" ? "grid items-start gap-4 lg:grid-cols-2" : tab === "connection" ? "space-y-4" : "max-w-3xl space-y-4"}>
          {tab === "settings" && <form onSubmit={(e) => { e.preventDefault(); void patch({ label: label.trim() || null }, "Name saved."); }} className="nx-surface p-4">
            <h2 className="font-semibold">Name and default number</h2>
            <p className="mt-1 text-sm text-[var(--nx-muted)]">Choose what your team calls this number. The Inbox default applies only to this browser; it does not change your primary Meta number.</p>
            <label className="mt-4 block text-sm font-medium">Name in this panel
              <input id="number-label" value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Sales line" className={input} />
            </label>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="submit" disabled={busy || (label.trim() || null) === n.label} className="nx-workspace-button nx-workspace-button-primary">Save</button>
              <button type="button" disabled={!preferenceKey || n.status !== "ACTIVE" || isInboxDefault} onClick={makeInboxDefault} className="nx-workspace-button">
                {isInboxDefault ? "Inbox default" : "Make Inbox default"}
              </button>
            </div>
          </form>}
          {tab === "connection" && <section id="reconnect-number" className="nx-surface scroll-mt-24 space-y-3 p-4">
            <h2 className="font-semibold">Reconnect</h2>
            {connection && <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3 text-sm"><p className="font-medium">{connection.label}</p><p className="mt-1 text-[var(--nx-muted)]">{connection.detail}</p>{n.status === "ACTIVE" && h?.phoneStatus?.toUpperCase() === "PENDING" && <p className="mt-2">A saved Meta connection and verified phone do not complete Cloud API registration. {n.isPrimary ? <Link href="/whatsapp-settings#number-registration" className="font-semibold underline">Finish registration</Link> : "Finish the registration step below."} Meta determines when this number can send messages.</p>}<button type="button" onClick={() => setTab("overview")} className="nx-workspace-button mt-2 min-h-9">View health details</button></div>}
            <p className="text-sm text-[var(--nx-muted)]">Run Meta setup again for this number. Your chats, contacts and settings stay here.</p>
            {n.isPrimary ? <Link href="/whatsapp-settings#primary-connection" className="nx-workspace-button min-h-10">Reconnect primary number</Link> :
              <SecondaryNumberSignup numberId={n.id} businessApp={n.onBusinessApp} onConnected={({ webhookSubscribed }) => {
                setNotice(webhookSubscribed ? "Meta access refreshed and webhook subscription confirmed. Check registration and messaging readiness below." : "Meta access refreshed. Check registration and retry the webhook subscription below.");
                void loadOverview();
              }} />}
          </section>}
          {tab === "connection" && <section className="nx-surface p-4 text-sm">
            <h2 className="font-semibold text-[var(--nx-text)]">Webhook{n.displayPhoneNumber ? ` · ${n.displayPhoneNumber}` : ""}</h2>
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[var(--nx-text)]">
              <dt className="text-[var(--nx-muted)]">Phone number ID</dt><dd className="break-all">{n.phoneNumberId}</dd>
              <dt className="text-[var(--nx-muted)]">WhatsApp account ID</dt><dd className="break-all">{n.wabaId ?? "—"}</dd>
              <dt className="text-[var(--nx-muted)]">Added</dt><dd>{when(n.createdAt)}</dd>
              <dt className="text-[var(--nx-muted)]">Last incoming message</dt><dd>{overview?.lastIncomingMessageAt ? when(overview.lastIncomingMessageAt) : "No incoming message recorded for this number"}</dd>
            </dl>
            <div className="mt-4 grid gap-4 border-t border-[var(--nx-border)] pt-4">
              <div>
                <label htmlFor="number-callback-url" className="font-medium">Callback URL</label>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <input id="number-callback-url" readOnly value={`${API_BASE}/webhooks/whatsapp`} className="nx-workspace-field min-h-10 min-w-0 flex-[1_1_14rem] font-mono" />
                  <button type="button" className="nx-workspace-button min-h-10" onClick={() => void copyLink(`${API_BASE}/webhooks/whatsapp`, "Callback URL")}><Copy size={15} aria-hidden="true" /> Copy callback URL</button>
                </div>
              </div>
              <div>
                <p className="font-medium">Verify token</p>
                <p className="mt-1 text-[var(--nx-muted)]">Managed by Nexadly for the Meta webhook.</p>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" className="nx-workspace-button" disabled={checking} onClick={() => void loadOverview()}>Check again</button>
              {!n.isPrimary && n.wabaId && <button type="button" className="nx-workspace-button" disabled={busy} onClick={() => void resubscribe()}>Retry webhook subscription</button>}
            </div>
            {!n.isPrimary && !n.businessAppConnected && n.status === "ACTIVE" && n.wabaId && (
              <details id="register-number" open={h?.phoneStatus?.toUpperCase() === "PENDING"} className="mt-3 border-t border-[var(--nx-border)] pt-3">
                <summary className="cursor-pointer font-semibold">Register this number at Meta</summary>
                <p className="mt-3 text-sm text-[var(--nx-muted)]">Enter a PIN only if this number already has a six-digit Meta two-step PIN. Leave it empty otherwise and we set a new one; you can change it under Two-step verification. Registration is separate from the SMS code and business verification.</p>
                <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={registerNumber}>
                  <label className="text-xs font-semibold text-[var(--nx-muted)]">Meta two-step PIN
                    <input type="password" inputMode="numeric" autoComplete="off" maxLength={6} pattern="[0-9]{6}" className={`${input} block max-w-40`}
                      value={registrationPin} onChange={(event) => setRegistrationPin(event.target.value.replace(/\D/g, ""))} />
                  </label>
                  <button type="submit" disabled={busy || (registrationPin !== "" && registrationPin.length !== 6)} className="nx-workspace-button nx-workspace-button-primary min-h-9">Register number</button>
                </form>
              </details>
            )}
          </section>}
          {tab === "settings" && <section id="two-step-pin" className="nx-surface p-4">
            <h2 className="font-semibold">Two-step verification</h2>
            <button type="button" className="nx-workspace-button mt-3 min-h-10" onClick={() => { setErr(null); setPinOpen(true); }}>Manage PIN</button>
            <dialog ref={pinDialog} aria-labelledby="number-pin-title"
              onCancel={event => { if (busy) event.preventDefault(); }}
              onClose={() => { setPinOpen(false); setNewPin(""); setConfirmPin(""); }}
              className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 text-[var(--nx-text)] backdrop:bg-slate-950/50">
              <h2 id="number-pin-title" className="text-lg font-semibold">Two-step verification (PIN)</h2>
              <div className="mt-3 space-y-2 text-sm text-[var(--nx-muted)]">
                <p>To manage two-step verification in Meta:</p>
                <ol className="list-decimal space-y-1 ps-5">
                  <li>Open your business in Meta Business Manager.</li>
                  <li>Open WhatsApp Manager and select Phone numbers.</li>
                  <li>Select this number and open Settings → Two-step verification.</li>
                </ol>
                {managerUrl && <a href={managerUrl} target="_blank" rel="noreferrer" className="nx-workspace-button mt-2">Open WhatsApp Manager <ArrowUpRight size={15} aria-hidden="true" /></a>}
              </div>
              <form onSubmit={saveTwoStepPin} className="mt-4 grid gap-4">
                <label className="grid gap-2 text-sm font-medium">New Meta PIN
                  <input type="password" inputMode="numeric" autoComplete="off" maxLength={6} pattern="[0-9]{6}" required
                    value={newPin} onChange={event => setNewPin(event.target.value.replace(/\D/g, ""))} className={input} />
                </label>
                <label className="grid gap-2 text-sm font-medium">Type it again
                  <input type="password" inputMode="numeric" autoComplete="off" maxLength={6} pattern="[0-9]{6}" required
                    value={confirmPin} onChange={event => setConfirmPin(event.target.value.replace(/\D/g, ""))} className={input} />
                </label>
                {confirmPin && newPin !== confirmPin && <p className="text-sm text-red-700 dark:text-red-300">The PINs must match.</p>}
                {(n.status !== "ACTIVE" || !n.wabaId || h?.reason === "missing_credentials") && <p className="text-sm text-[var(--nx-muted)]">Connect this number to Meta to change its PIN.</p>}
                {err && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{err}</p>}
                <div className="flex justify-end gap-2">
                  <button type="button" disabled={busy} className="nx-workspace-button" onClick={() => pinDialog.current?.close()}>Close</button>
                  <button type="submit" disabled={busy || newPin.length !== 6 || newPin !== confirmPin || n.status !== "ACTIVE" || !n.wabaId || h?.reason === "missing_credentials"} className="nx-workspace-button nx-workspace-button-primary">Change PIN</button>
                </div>
              </form>
            </dialog>
          </section>}
          {tab === "settings" && <section id="read-receipts" className="nx-surface scroll-mt-24 p-4">
            <h2 className="font-semibold">Blue ticks and typing</h2>
            <p className="mt-1 text-sm text-[var(--nx-muted)]">Choose when customers see read receipts and typing indicators.</p>
            <fieldset disabled={readReceipts === null || busy} className="mt-4 space-y-2">
              <legend className="mb-2 text-sm font-medium">Send blue ticks</legend>
              {READ_RECEIPT_OPTIONS.map(option => (
                <label key={option.value} className={`flex min-h-11 items-center gap-3 rounded-lg border px-3 py-2 text-sm ${readReceipts === option.value ? "border-emerald-500" : "border-[var(--nx-border)]"}`}>
                  <input type="radio" name="read-receipt-mode" className="size-4 shrink-0 accent-emerald-600" checked={readReceipts === option.value}
                    onChange={() => void saveReadReceipts(option.value)} aria-label={option.label} />
                  <span className="min-w-0">
                    <span className="block font-medium">{option.label}</span>
                    <span className="block text-xs text-[var(--nx-muted)]">{option.description}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            <label className="mt-3 flex items-center gap-3 text-sm">
              <input type="checkbox" role="switch" className="size-5 accent-emerald-600"
                checked={typingIndicator} disabled={readReceipts === null || readReceipts === "never" || busy}
                onChange={event => { if (readReceipts) void saveReadReceipts(readReceipts, event.target.checked); }} />
              Show typing while an agent writes a reply
            </label>
            <p className="mt-2 text-sm text-[var(--nx-muted)]">WhatsApp sends a read receipt with the typing indicator.</p>
            {receiptError && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">{receiptError}</p>}
          </section>}
          {tab === "settings" && <details id="flows-key" open={flowsKeyOpen || undefined} className="nx-surface p-4">
            <summary className="cursor-pointer font-semibold">Upload the Flows encryption key</summary>
            <form onSubmit={saveFlowsKey} className="mt-3 grid gap-3">
              <label className="text-sm font-medium">RSA public key (PEM)
                <textarea required rows={5} maxLength={4096} className={input} value={publicKey} onChange={event => setPublicKey(event.target.value)} />
              </label>
              <p className="text-sm text-[var(--nx-muted)]">Use the public key that matches the private key held by your Flow data endpoint.</p>
              <button type="submit" disabled={busy || n.status !== "ACTIVE" || !publicKey.trim()} className="nx-workspace-button nx-workspace-button-primary min-h-10 justify-self-start">Upload public key</button>
            </form>
          </details>}
          {tab === "settings" && <section id="conversions-dataset" className="nx-surface scroll-mt-24 p-4">
            <h2 className="font-semibold">Conversions API dataset</h2>
            <p className="mt-1 text-sm text-[var(--nx-muted)]">Check or create the dataset for this WhatsApp Business Account.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" disabled={checkingDataset || creatingDataset} onClick={() => void checkDataset()}
                className="nx-workspace-button">{checkingDataset ? "Checking…" : "Check the dataset"}</button>
              <button type="button" disabled={n.status !== "ACTIVE" || !managerUrl || checkingDataset || creatingDataset || datasetIds.length > 0}
                onClick={() => { setDatasetName(""); setCreateDatasetError(""); datasetDialog.current?.showModal(); }}
                className="nx-workspace-button nx-workspace-button-primary">Create dataset</button>
            </div>
            {datasetNotice && <p role="status" className="mt-2 text-sm">{datasetNotice}</p>}
            {datasetError && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">{datasetError}</p>}
            <dialog ref={datasetDialog} aria-labelledby="create-dataset-heading"
              onCancel={event => { if (creatingDataset) event.preventDefault(); }}
              className="nx-surface m-auto w-[calc(100%-2rem)] max-w-md rounded-xl p-5 text-[var(--nx-text)] backdrop:bg-black/40">
              <form onSubmit={createDataset} className="grid gap-4">
                <div>
                  <h3 id="create-dataset-heading" className="text-lg font-semibold">Create Conversions API dataset</h3>
                  <p className="mt-1 text-sm text-[var(--nx-muted)]">Meta checks this WhatsApp Business Account for an existing dataset before creating one.</p>
                </div>
                <label className="grid gap-1 text-sm font-medium">
                  Dataset name
                  <input className={input} value={datasetName} onChange={event => setDatasetName(event.target.value)} maxLength={100} required disabled={creatingDataset} />
                </label>
                {createDatasetError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{createDatasetError}</p>}
                <div className="flex justify-end gap-2">
                  <button type="button" className="nx-workspace-button" onClick={() => datasetDialog.current?.close()} disabled={creatingDataset}>Cancel</button>
                  <button type="submit" className="nx-workspace-button nx-workspace-button-primary" disabled={creatingDataset || !datasetName.trim()}>
                    {creatingDataset ? "Creating…" : "Create dataset"}
                  </button>
                </div>
              </form>
            </dialog>
          </section>}
          {tab === "move" && <>
            <section className="nx-surface space-y-3 p-4">
              <h2 className="font-semibold">1. Save your data</h2>
              <p className="text-sm text-[var(--nx-muted)]">Your chats, contacts, chatbots and campaigns stay in this workspace. Export contacts and campaign reports before moving your number.</p>
              <div className="flex flex-wrap gap-2">
                <Link href="/contacts" className="nx-workspace-button">Contacts export</Link>
                <Link href="/dashboard/campaigns" className="nx-workspace-button">Campaign reports</Link>
              </div>
            </section>
            <section className="nx-surface space-y-3 p-4">
              <h2 className="font-semibold">2. Two-step verification PIN</h2>
              <p className="text-sm text-[var(--nx-muted)]">Your new provider may need the current PIN to register this number.</p>
              <button type="button" className="nx-workspace-button" onClick={() => { setErr(null); setTab("settings"); setPinOpen(true); }}>Manage PIN</button>
            </section>
            <section className="nx-surface space-y-3 p-4">
              <h2 className="font-semibold">3. Details for your new provider</h2>
              <dl className="divide-y divide-[var(--nx-border)] text-sm">
                {([["Phone number", n.displayPhoneNumber], ["Phone number ID", n.phoneNumberId], ["WhatsApp Business Account ID", n.wabaId]] as const).map(([label, value]) => (
                  <div key={label} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <dt className="text-[var(--nx-muted)]">{label}</dt>
                    <dd className="flex flex-wrap items-center gap-2">
                      <span className="break-all font-mono">{value ?? "—"}</span>
                      {value && <button type="button" className="nx-workspace-button" aria-label={`Copy ${label}`} onClick={() => void copyLink(value, label)}><Copy size={15} aria-hidden="true" /></button>}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          </>}
          {tab === "move" && managerUrl && <section id="move-number" className="nx-surface flex flex-wrap items-center justify-between gap-3 p-4">
            <div><h2 className="font-semibold">4. Set up your new provider</h2><p className="text-sm text-[var(--nx-muted)]">Manage the transfer of this number to another WhatsApp account.</p></div>
            <a href={managerUrl} target="_blank" rel="noreferrer" className="nx-workspace-button min-h-10">Open WhatsApp Manager <ArrowUpRight size={16} aria-hidden="true" /></a>
          </section>}
          {tab === "move" && <section id="disconnect-number" className="nx-surface border-red-200 p-4 text-sm dark:border-red-900">
            <h2 className="font-semibold text-[var(--nx-text)]">{n.status === "ACTIVE" ? "5. Disconnect this number" : "Reconnect this number"}</h2>
            {n.isPrimary ? <p className="mt-1 text-[var(--nx-muted)]">This is your primary number. Change the primary number on WhatsApp setup before disconnecting it.</p> : n.status === "ACTIVE" ? (
              <>
                <p className="mt-1 text-[var(--nx-muted)]">Chats and history stay. The number stops sending and receiving here until you reconnect it. Export your contacts first if you are moving away.</p>
                <div className="mt-4 flex flex-wrap gap-3">
                  <button type="button" disabled={busy} onClick={() => openDisconnect("confirm")}
                    className="min-h-11 rounded-lg bg-red-700 px-4 font-semibold text-white hover:bg-red-800 disabled:opacity-50">Disconnect</button>
                </div>
              </>
            ) : (
              <div className="mt-3 space-y-3">
                <p className="text-[var(--nx-muted)]">Enable the saved connection in Nexadly, then check its Meta registration and messaging status in Connection.</p>
                <button type="button" disabled={busy} onClick={() => void patch({ status: "ACTIVE" }, "Saved connection enabled in Nexadly. Check Meta registration and messaging status in Connection.")} className="nx-workspace-button nx-workspace-button-primary min-h-10">Enable saved connection</button>
              </div>
            )}
            <dialog ref={disconnectDialog} aria-labelledby="disconnect-title"
              onCancel={event => { if (busy) event.preventDefault(); }}
              onClose={() => { setDisconnectError(""); setDisconnectNumberValue(""); }}
              className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 text-[var(--nx-text)] backdrop:bg-slate-950/50">
              {disconnectStep === "export" ? <>
                <h2 id="disconnect-title" className="text-lg font-semibold">Export your data before disconnecting</h2>
                <p className="mt-3 text-sm text-[var(--nx-muted)]">Open your workspace contacts and campaign reports to export CSV files.</p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Link href="/contacts" target="_blank" rel="noreferrer" className="nx-workspace-button">Contacts export <ArrowUpRight size={15} aria-hidden="true" /></Link>
                  <Link href="/dashboard/campaigns" target="_blank" rel="noreferrer" className="nx-workspace-button">Campaign reports <ArrowUpRight size={15} aria-hidden="true" /></Link>
                </div>
                <div className="mt-4 flex justify-end gap-2">
                  <button type="button" className="nx-workspace-button" onClick={() => disconnectDialog.current?.close()}>Cancel</button>
                  <button type="button" className="nx-workspace-button nx-workspace-button-primary" onClick={() => setDisconnectStep("confirm")}>Continue</button>
                </div>
              </> : <>
                <h2 id="disconnect-title" className="text-lg font-semibold">Disconnect this number?</h2>
                <p className="mt-3 text-sm text-[var(--nx-muted)]">Messaging stops in Nexadly. The number stays registered with Meta and your history stays here.</p>
                <form className="mt-4 space-y-4" onSubmit={disconnectNumber}>
                  <label className="block text-sm font-medium">
                    {confirmPhone ? "Type the phone number" : "Type the phone number ID"}
                    {disconnectConfirmation && <strong className="mt-1 block break-all font-mono">{disconnectConfirmation}</strong>}
                    <input className={input} type={confirmPhone ? "tel" : "text"} inputMode={confirmPhone ? "tel" : "numeric"} autoComplete="off" autoFocus
                      value={disconnectNumberValue} disabled={busy} onChange={event => setDisconnectNumberValue(event.target.value)} />
                  </label>
                  {disconnectError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{disconnectError}</p>}
                  <div className="flex justify-end gap-2">
                    <button type="button" className="nx-workspace-button" disabled={busy} onClick={() => disconnectDialog.current?.close()}>Cancel</button>
                    <button type="submit" className="nx-workspace-button nx-action-danger" disabled={busy || !canDisconnect || !disconnectMatches}>{busy ? "Disconnecting…" : "Disconnect"}</button>
                  </div>
                </form>
              </>}
            </dialog>
          </section>}
          {tab === "move" && <section className="nx-surface border-red-200 p-4 dark:border-red-900" aria-labelledby="number-deregister-heading">
            <h2 id="number-deregister-heading" className="font-semibold">Danger zone</h2>
            <p className="mt-1 text-sm text-[var(--nx-muted)]">Deregistering stops this number from working on the WhatsApp API across providers.</p>
            {deregisterBlockedReason && <p id="deregister-eligibility" className="mt-3 text-sm text-[var(--nx-muted)]">{deregisterBlockedReason}</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className="nx-workspace-button nx-action-danger" disabled={!canDeregister}
                aria-describedby={deregisterBlockedReason ? "deregister-eligibility" : undefined}
                onClick={() => { setDeregisterId(""); setDeregisterError(""); setDeregisterNotice(""); setDeregisterOpen(true); deregisterDialog.current?.showModal(); }}>Deregister number…</button>
              <button type="button" className="nx-workspace-button" disabled={busy || checking} onClick={() => void loadOverview()}>{checking ? "Checking…" : "Check status"}</button>
            </div>
            {deregisterNotice && <p ref={deregisterResult} role="status" tabIndex={-1} className="mt-3 text-sm font-medium">{deregisterNotice}</p>}
            {!deregisterOpen && deregisterError && <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">{deregisterError}</p>}
            <dialog ref={deregisterDialog} aria-labelledby="deregister-title" onCancel={event => { if (busy) event.preventDefault(); }}
              onClose={() => setDeregisterOpen(false)}
              className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 text-[var(--nx-text)] backdrop:bg-slate-950/50">
              <h2 id="deregister-title" className="text-lg font-semibold">Deregister number?</h2>
              <p className="mt-3 text-sm text-[var(--nx-muted)]">{busy ? "Waiting for Meta to confirm deregistration…" : deregisterBlockedReason || "Confirm the phone number ID to deregister this number at Meta."}</p>
              <form className="mt-4 space-y-4" onSubmit={deregister} aria-busy={busy}>
                <label className="block text-sm font-medium">Phone number ID
                  <input className={input} value={deregisterId} disabled={busy || !canDeregister} onChange={event => setDeregisterId(event.target.value)} />
                </label>
                {deregisterError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{deregisterError}</p>}
                <div className="flex justify-end gap-2">
                  <button type="button" className="nx-workspace-button" disabled={busy} onClick={() => deregisterDialog.current?.close()}>Cancel</button>
                  <button type="submit" className="nx-workspace-button nx-action-danger" disabled={busy || !canDeregister || deregisterId.trim() !== n.phoneNumberId}>{busy ? "Deregistering…" : "Deregister"}</button>
                </div>
              </form>
            </dialog>
          </section>}
        </div>
      )}
      </div>
    </DashboardShell>
  );
}
