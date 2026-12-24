"use client";

import { phoneLabel } from "../../src/lib/contactIdentity";
import { PortalLoading } from "../../src/components/PortalLoading";
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import Link from "next/link";
import { CalendarClock, RefreshCw, Send, Upload } from "lucide-react";
import { Permissions, RolePermissions, type Permission } from "@nexaflow/shared";
import { DashboardShell } from "../../src/components/DashboardShell";
import { ActionRequiredNotice } from "../../src/components/ActionRequiredNotice";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError, browserSessionIsCurrent, captureBrowserSession } from "../../src/lib/api";
import { plainWords } from "../../src/lib/utils";

interface ReviewTemplate {
  id: string;
  name: string;
  language: string;
  bodyText: string;
  variableCount: number;
}

interface Config {
  sender: { phoneNumberId: string; displayPhoneNumber?: string | null; billing?: "META_DIRECT"; configured: boolean; error?: string | null };
  templates: ReviewTemplate[];
}

interface Campaign {
  id: string;
  name: string;
  status: string;
  totalContacts: number;
  sent: number;
  delivered: number;
  read: number;
  failed: number;
  scheduledFor: string | null;
  createdAt: string;
  template: { name: string; language: string } | null;
}

interface Summary {
  campaigns: Campaign[];
  totals: { recipients: number; sent: number; delivered: number; read: number; failed: number };
}

interface CampaignDetail {
  id: string;
  pagination: { page: number; total: number; totalPages: number };
  messages: Array<{
    id: string;
    status: string;
    failureReason: string | null;
    conversation: { contact: { phoneNumber: string; name: string | null } };
  }>;
}

const endpoint = "/api/v1/review-requests";
const maxRecipients = 25_000;
const panel = "nx-surface min-w-0 rounded-xl border border-[var(--nx-border)] p-4 sm:p-5";
const label = "grid min-w-0 gap-1 text-sm font-medium text-[var(--nx-text)]";
const field = "nx-workspace-field min-h-11 w-full font-normal";
const button = "nx-workspace-button min-h-10";
const primary = button + " nx-workspace-button-primary";
const metrics = [
  ["recipients", "Recipients"], ["sent", "Sent"], ["delivered", "Delivered"], ["read", "Read"], ["failed", "Failed"],
] as const;

function parseNumbers(value: string) {
  const rows = value.split(/[\r\n,;]+/).map(item => item.trim()).filter(Boolean);
  const unique = new Set<string>();
  for (const row of rows) {
    const digits = row.replace(/\D/g, "");
    if (digits.length >= 7 && digits.length <= 15) unique.add(digits);
  }
  return { rows, count: unique.size, rejected: rows.length - unique.size };
}

function isReviewLink(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname.includes(".") && !url.username && !url.password;
  } catch {
    return false;
  }
}

function isFutureDate(date: Date) {
  return date.getTime() > Date.now();
}

export default function ReviewRequestsPage() {
  const { user, access, features, products, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN", "TEAM_LEAD"] });
  if (loading || !user) return <PortalLoading />;
  const can = (permission: Permission) => RolePermissions[user.role].includes(permission) && (!access || access.permissions.includes(permission));
  const hasAccess = can(Permissions.CAMPAIGN_CREATE) && features?.campaigns !== false && products?.campaigns !== false;
  return (
    <DashboardShell user={user} features={features} products={products} signOut={signOut}>
      <div className="mx-auto max-w-7xl space-y-5">
        <header>
          <h1 className="text-2xl font-semibold text-[var(--nx-text)]">Ask for Reviews</h1>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">Send an approved WhatsApp message inviting customers to review your business.</p>
        </header>
        {hasAccess
          ? <ReviewWorkspace key={user.tenantId + ":" + user.id} canSend={can(Permissions.CAMPAIGN_SEND)} canConfigure={can(Permissions.WABA_CONFIGURE)} />
          : <p role="status" className={panel}>Ask for Reviews is unavailable for your role or plan.</p>}
      </div>
    </DashboardShell>
  );
}

function ReviewWorkspace({ canSend, canConfigure }: { canSend: boolean; canConfigure: boolean }) {
  const [session] = useState(captureBrowserSession);
  const [config, setConfig] = useState<Config | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [businessName, setBusinessName] = useState("");
  const [reviewUrl, setReviewUrl] = useState("");
  const [rawNumbers, setRawNumbers] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [extraValues, setExtraValues] = useState<{ templateId: string; values: string[] } | null>(null);
  const [mode, setMode] = useState<"now" | "schedule">("now");
  const [scheduledFor, setScheduledFor] = useState("");
  const [consentConfirmed, setConsentConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [readingFile, setReadingFile] = useState(false);
  const [detail, setDetail] = useState<CampaignDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const actionLock = useRef(false);
  const requestId = useRef(0);
  const detailRequest = useRef(0);

  const recipients = parseNumbers(rawNumbers);
  const sender = config?.sender;
  const senderReady = sender?.billing === "META_DIRECT" && sender.configured;
  const selectedTemplate = config?.templates.find(item => item.id === templateId) ?? config?.templates[0] ?? null;
  const additionalVariables = Array.from({ length: Math.max(0, (selectedTemplate?.variableCount ?? 0) - 2) }, (_, index) =>
    extraValues && extraValues.templateId === selectedTemplate?.id ? extraValues.values[index] ?? "" : "");
  const variables = [businessName.trim(), reviewUrl.trim(), ...additionalVariables.map(value => value.trim())];
  const preview = selectedTemplate?.bodyText.replace(/\{\{(\d+)\}\}/g, (token, position: string) => variables[Number(position) - 1] || token);

  const load = useCallback(async (signal?: AbortSignal) => {
    const id = ++requestId.current;
    const [nextConfig, nextSummary] = await Promise.allSettled([
      api.get<Config>(endpoint + "/config", { signal }),
      api.get<Summary>(endpoint, { signal }),
    ]);
    if (signal?.aborted || id !== requestId.current || !browserSessionIsCurrent(session)) return;
    if (nextConfig.status === "fulfilled") setConfig(nextConfig.value);
    else setConfig(null);
    if (nextSummary.status === "fulfilled") setSummary(nextSummary.value);
    setLoadError(nextConfig.status === "rejected" || nextSummary.status === "rejected"
      ? "Some review data could not be loaded. Refresh to try again." : null);
  }, [session]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    const timer = window.setInterval(() => void load(controller.signal), 15_000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [load]);

  async function readNumbers(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setReadingFile(true);
    setActionError(null);
    try {
      const contents = await file.text();
      if (browserSessionIsCurrent(session)) setRawNumbers(contents);
    } catch {
      if (browserSessionIsCurrent(session)) setActionError("Could not read that file. Paste the numbers or choose another file.");
    } finally {
      if (browserSessionIsCurrent(session)) setReadingFile(false);
    }
  }

  async function openDetail(campaignId: string, page = 1) {
    const id = ++detailRequest.current;
    if (detail?.id === campaignId && page === detail.pagination.page) {
      setDetail(null);
      setDetailLoading(false);
      return;
    }
    setDetailLoading(true);
    setActionError(null);
    try {
      const result = await api.get<CampaignDetail>(endpoint + "/" + encodeURIComponent(campaignId) + "?page=" + page + "&pageSize=100");
      if (id === detailRequest.current && browserSessionIsCurrent(session)) setDetail(result);
    } catch (error) {
      if (id === detailRequest.current && browserSessionIsCurrent(session)) {
        setActionError(error instanceof ApiClientError ? error.message : "Could not load recipient report.");
      }
    } finally {
      if (id === detailRequest.current && browserSessionIsCurrent(session)) setDetailLoading(false);
    }
  }

  async function queueCampaign(campaignId: string) {
    await api.post(endpoint + "/" + encodeURIComponent(campaignId) + "/send", {});
  }

  async function resume(campaignId: string) {
    if (actionLock.current || !senderReady || !canSend) return;
    actionLock.current = true;
    setBusy(true);
    setActionError(null);
    setNotice(null);
    try {
      await queueCampaign(campaignId);
      if (!browserSessionIsCurrent(session)) return;
      setNotice("Review requests queued. Follow delivery in the campaign report.");
      await load();
    } catch (error) {
      if (browserSessionIsCurrent(session)) setActionError(error instanceof ApiClientError ? error.message : "Campaign could not be queued.");
    } finally {
      actionLock.current = false;
      if (browserSessionIsCurrent(session)) setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (actionLock.current || !senderReady || !canSend || readingFile) return;
    setActionError(null);
    setNotice(null);
    if (!businessName.trim() || !isReviewLink(reviewUrl.trim())) return setActionError("Enter your business name and a public HTTPS review link.");
    if (!selectedTemplate || recipients.count === 0) return setActionError("Choose an approved template and add at least one valid number.");
    if (recipients.rows.length > maxRecipients) return setActionError("Use up to 25,000 number entries per batch.");
    if (!consentConfirmed) return setActionError("Confirm that the recipients opted in.");
    if (variables.some(value => !value)) return setActionError("Fill in every required template variable.");
    const schedule = mode === "schedule" ? new Date(scheduledFor) : null;
    if (schedule && !isFutureDate(schedule)) return setActionError("Choose a future date and time.");

    actionLock.current = true;
    setBusy(true);
    let created = false;
    try {
      const result = await api.post<{ id: string; acceptedRecipients: number; invalidInputCount: number }>(endpoint, {
        name: (businessName.trim() + " reviews").slice(0, 120),
        templateId: selectedTemplate.id,
        numbers: recipients.rows,
        businessName: businessName.trim(),
        reviewUrl: reviewUrl.trim(),
        bodyParams: variables,
        consentConfirmed: true,
        ...(schedule && { scheduledFor: schedule.toISOString() }),
      });
      if (!browserSessionIsCurrent(session)) return;
      created = true;
      setRawNumbers("");
      setScheduledFor("");
      setConsentConfirmed(false);
      if (!schedule) await queueCampaign(result.id);
      if (!browserSessionIsCurrent(session)) return;
      const timing = schedule ? "Scheduled for " + schedule.toLocaleString() + "." : "Review requests queued.";
      const removed = result.invalidInputCount ? " " + result.invalidInputCount + " invalid or duplicate entries skipped." : "";
      setNotice(timing + " " + result.acceptedRecipients + " recipients." + removed);
    } catch (error) {
      if (browserSessionIsCurrent(session)) {
        setActionError(created ? "The request was saved as a draft. Select Send batch in the report to retry."
          : error instanceof ApiClientError ? error.message : "Review request could not be created.");
      }
    } finally {
      if (created && browserSessionIsCurrent(session)) await load();
      actionLock.current = false;
      if (browserSessionIsCurrent(session)) setBusy(false);
    }
  }

  return (
    <>
      <section className={panel + " flex flex-wrap items-start justify-between gap-3"} aria-labelledby="review-sender-heading">
        <div>
          <h2 id="review-sender-heading" className="font-semibold text-[var(--nx-text)]">Your WhatsApp sender</h2>
          {senderReady
            ? <p className="mt-1 text-sm text-[var(--nx-muted)]">{sender?.displayPhoneNumber || "Verified WhatsApp number"} · Meta bills message charges directly.</p>
            : config
              ? <ActionRequiredNotice title="WhatsApp sender needs setup" className="mt-3">
                <p>{sender?.billing === "META_DIRECT" && sender.error
                  ? sender.error : "Connect and verify your WhatsApp Business account before sending review requests."}</p>
              </ActionRequiredNotice>
              : <p className="mt-1 text-sm text-[var(--nx-muted)]">{loadError ? "WhatsApp sender status could not be checked. Retry loading before sending." : "Checking your WhatsApp number…"}</p>}
        </div>
        {canConfigure && <Link href="/whatsapp-settings" className={button}>Open WhatsApp settings</Link>}
      </section>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {metrics.map(([key, title]) => <div key={key} className="nx-surface rounded-lg border border-[var(--nx-border)] p-3">
          <p className="text-xs text-[var(--nx-muted)]">{title}</p>
          <p className="text-lg font-semibold tabular-nums text-[var(--nx-text)]">{summary?.totals[key]?.toLocaleString() ?? "—"}</p>
        </div>)}
      </div>
      {loadError && <div role="alert" className={panel + " flex flex-wrap items-center gap-3 text-sm text-[var(--nx-muted)]"}>
        <p>{loadError}</p><button type="button" className={button} onClick={() => void load()}>Retry loading</button>
      </div>}
      {actionError && <p role="alert" className="nx-action-danger rounded-lg p-3 text-sm">{actionError}</p>}
      {notice && <p role="status" className={panel + " text-sm text-[var(--nx-text)]"}>{notice}</p>}
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <section className={panel} aria-labelledby="new-review-request-heading">
          <h2 id="new-review-request-heading" className="text-lg font-semibold text-[var(--nx-text)]">Create a review request</h2>
          {!canSend && <p className="mt-2 text-sm text-[var(--nx-muted)]">Your role can view reports. Sending requires campaign send permission.</p>}
          <form onSubmit={submit} className="mt-4 space-y-4">
            <label className={label}>Business name
              <input required value={businessName} maxLength={120} onChange={event => setBusinessName(event.target.value)} className={field} disabled={busy} />
            </label>
            <label className={label}>Review link
              <input required type="url" value={reviewUrl} maxLength={1000} onChange={event => setReviewUrl(event.target.value)} className={field}
                placeholder="https://…" disabled={busy} />
            </label>
            <label className={label}>Approved Meta template
              <select value={selectedTemplate?.id ?? ""} className={field + " nx-workspace-select"} disabled={busy || !config?.templates.length}
                onChange={event => { setTemplateId(event.target.value); setExtraValues(null); }}>
                {!config?.templates.length && <option value="">No approved templates</option>}
                {config?.templates.map(template => <option value={template.id} key={template.id}>{template.name} · {template.language}</option>)}
              </select>
            </label>
            {senderReady && config?.templates.length === 0 && canConfigure && <Link className={button} href="/dashboard/templates">Manage WhatsApp templates</Link>}
            {selectedTemplate && additionalVariables.map((value, index) => <label className={label} key={index}>Template variable {index + 3}
              <input required value={value} maxLength={1000} className={field} disabled={busy} onChange={event => {
                const next = additionalVariables.slice();
                next[index] = event.target.value;
                setExtraValues({ templateId: selectedTemplate.id, values: next });
              }} />
            </label>)}
            {preview && <div className="rounded-lg bg-[var(--nx-surface-raised)] p-3">
              <p className="text-xs font-medium text-[var(--nx-muted)]">Message preview</p>
              <p className="mt-1 whitespace-pre-wrap break-words text-sm text-[var(--nx-text)]">{preview}</p>
            </div>}
            <div className="space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className={label} htmlFor="review-numbers">Customer WhatsApp numbers</label>
                <label className={button + " cursor-pointer"}>
                  <Upload aria-hidden="true" className="size-4" /> Upload CSV
                  <input type="file" accept=".csv,.txt" disabled={busy || readingFile} onChange={event => void readNumbers(event)} className="sr-only" />
                </label>
              </div>
              <textarea id="review-numbers" required rows={4} value={rawNumbers} onChange={event => setRawNumbers(event.target.value)} disabled={busy || readingFile}
                aria-describedby="review-numbers-help" placeholder="+919876543210" className={field} />
              <p id="review-numbers-help" className="text-xs text-[var(--nx-muted)]">
                Include the country code. {recipients.count} unique · {recipients.rejected} invalid or duplicate · up to 25,000 entries
              </p>
            </div>
            <fieldset className="flex flex-wrap gap-2">
              <legend className="mb-2 text-sm font-medium text-[var(--nx-text)]">Timing</legend>
              <button type="button" aria-pressed={mode === "now"} onClick={() => setMode("now")} disabled={busy} className={mode === "now" ? primary : button}>
                <Send aria-hidden="true" className="size-4" /> Send now
              </button>
              <button type="button" aria-pressed={mode === "schedule"} onClick={() => setMode("schedule")} disabled={busy} className={mode === "schedule" ? primary : button}>
                <CalendarClock aria-hidden="true" className="size-4" /> Schedule
              </button>
            </fieldset>
            {mode === "schedule" && <label className={label}>Scheduled date and time
              <input required type="datetime-local" value={scheduledFor} onChange={event => setScheduledFor(event.target.value)} className={field} disabled={busy} />
            </label>}
            <label className="flex min-h-11 items-start gap-2 text-sm text-[var(--nx-text)]">
              <input required type="checkbox" checked={consentConfirmed} onChange={event => setConsentConfirmed(event.target.checked)}
                className="mt-1 accent-emerald-700" disabled={busy} /> Every recipient opted in to receive this WhatsApp review request.
            </label>
            <button type="submit" disabled={busy || readingFile || !senderReady || !selectedTemplate || !canSend} className={primary}>
              {busy ? "Working…" : mode === "now" ? "Send review requests" : "Schedule review requests"}
            </button>
          </form>
        </section>
        <section className={panel} aria-labelledby="review-campaigns-heading">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 id="review-campaigns-heading" className="text-lg font-semibold text-[var(--nx-text)]">Campaign report</h2>
              <p className="mt-1 text-sm text-[var(--nx-muted)]">Delivery results refresh every 15 seconds.</p>
            </div>
            <button type="button" className={button} onClick={() => void load()}>
              <RefreshCw aria-hidden="true" className="size-4" /> Refresh report
            </button>
          </div>
          <div className="mt-4 space-y-3">
            {summary?.campaigns.length === 0 && <p className="text-sm text-[var(--nx-muted)]">Your first batch will appear here.</p>}
            {!summary && !loadError && <p role="status" className="text-sm text-[var(--nx-muted)]">Loading campaign report…</p>}
            {summary?.campaigns.map(campaign => <article key={campaign.id} className="min-w-0 rounded-lg border border-[var(--nx-border)] p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="break-words font-semibold text-[var(--nx-text)]">{campaign.name}</h3>
                  <p className="text-xs text-[var(--nx-muted)]">{campaign.template?.name ?? "Review template"} · {new Date(campaign.createdAt).toLocaleDateString()}</p>
                  {campaign.status === "SCHEDULED" && campaign.scheduledFor &&
                    <p className="mt-1 text-xs text-[var(--nx-muted)]">Scheduled for {new Date(campaign.scheduledFor).toLocaleString()}</p>}
                </div>
                <span className="rounded-md bg-[var(--nx-surface-raised)] px-2 py-1 text-xs text-[var(--nx-text)]">{campaign.status.replaceAll("_", " ")}</span>
              </div>
              <dl className="mt-3 grid grid-cols-3 gap-2 text-xs text-[var(--nx-muted)] sm:grid-cols-5">
                {metrics.map(([key, title]) => <div key={key}>
                  <dt>{title}</dt><dd className="font-semibold text-[var(--nx-text)]">{key === "recipients" ? campaign.totalContacts : campaign[key]}</dd>
                </div>)}
              </dl>
              <div className="mt-3 flex flex-wrap gap-2">
                {canSend && senderReady && (campaign.status === "DRAFT" || campaign.status === "PAUSED") &&
                  <button type="button" disabled={busy} onClick={() => void resume(campaign.id)} className={button}>
                    {campaign.status === "DRAFT" ? "Send batch" : "Resume unsent"}
                  </button>}
                <button type="button" disabled={detailLoading} aria-expanded={detail?.id === campaign.id}
                  onClick={() => void openDetail(campaign.id)} className={button}>{detail?.id === campaign.id ? "Hide recipients" : "View recipient report"}</button>
              </div>
              {detail?.id === campaign.id && <div className="mt-3 space-y-2">
                <div className="max-h-72 overflow-auto rounded-md border border-[var(--nx-border)]">
                  <table className="w-full min-w-[24rem] text-left text-xs">
                    <thead className="bg-[var(--nx-surface-raised)] text-[var(--nx-muted)]"><tr>
                      <th className="p-2" scope="col">Customer</th><th className="p-2" scope="col">Status</th><th className="p-2" scope="col">Failure reason</th>
                    </tr></thead>
                    <tbody className="divide-y divide-[var(--nx-border)] text-[var(--nx-text)]">
                      {detail.messages.map(message => <tr key={message.id}>
                        <td className="p-2">{message.conversation.contact.name ?? "Customer"}<span className="block text-[var(--nx-muted)]">{phoneLabel(message.conversation.contact.phoneNumber)}</span></td>
                        <td className="p-2">{plainWords(message.status)}</td><td className="max-w-52 break-words p-2">{message.failureReason ?? "—"}</td>
                      </tr>)}
                      {detail.messages.length === 0 && <tr><td colSpan={3} className="p-2 text-[var(--nx-muted)]">No send attempts have been recorded.</td></tr>}
                    </tbody>
                  </table>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--nx-muted)]">
                  <span>{detail.pagination.total} attempts · Page {detail.pagination.page} of {Math.max(1, detail.pagination.totalPages)}</span>
                  <button type="button" className={button} disabled={detailLoading || detail.pagination.page <= 1} onClick={() => void openDetail(campaign.id, detail.pagination.page - 1)}>Previous</button>
                  <button type="button" className={button} disabled={detailLoading || detail.pagination.page >= detail.pagination.totalPages} onClick={() => void openDetail(campaign.id, detail.pagination.page + 1)}>Next</button>
                </div>
              </div>}
            </article>)}
          </div>
        </section>
      </div>
    </>
  );
}
