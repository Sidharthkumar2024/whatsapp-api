"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { PortalLoading } from "../../src/components/PortalLoading";
import Link from "next/link";
import { Permissions, RolePermissions, emailDesignSchema, emailDesignText, type EmailDesign } from "@nexaflow/shared";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError, browserSessionIsCurrent, captureBrowserSession } from "../../src/lib/api";
import { EmailTemplateLibrary } from "./EmailTemplateLibrary";
import { EmailDesignEditor } from "./EmailDesignEditor";
import { EmailCampaignHistory } from "./EmailCampaignHistory";
import { MarketingChannelsNav } from "../../src/components/MarketingChannelsNav";
import { FileText, History, Mail, PenLine } from "lucide-react";
import { platformActorUiKey } from "../../src/lib/platformNavigation";

interface Segment {
  id: string;
  name: string;
  matchCount: number;
}
type MailReadiness = { configured: boolean; transport: "PARTNER_SMTP" | "PLATFORM_SMTP" | "ENV_SMTP" | "RESEND" | null; senderPolicy: "PARTNER" | "WORKSPACE_VERIFIED" | "PLATFORM"; reason: "TRANSPORT_NOT_CONFIGURED" | "CONFIGURATION_UNAVAILABLE" | "UNSUBSCRIBE_NOT_CONFIGURED" | null; deliveryVerified: false };

export default function EmailMarketingPage() {
  const { user, access, features, products, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  if (loading || !user) return <PortalLoading />;
  const canManage = RolePermissions[user.role].includes(Permissions.TEAM_MANAGE) &&
    (!access || access.permissions.includes(Permissions.TEAM_MANAGE));
  const canSend = RolePermissions[user.role].includes(Permissions.CAMPAIGN_SEND) && (!access || access.permissions.includes(Permissions.CAMPAIGN_SEND));
  const canQueue = canSend && features?.campaigns !== false && products?.campaigns !== false;
  return (
    <DashboardShell user={user} features={features} products={products} signOut={signOut}>
      <header className="mb-5 flex min-w-0 items-start gap-3">
        <span className="grid size-12 shrink-0 place-items-center rounded-2xl border border-[var(--nx-control-selected-border)] bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]"><Mail size={23} aria-hidden="true" /></span>
        <div className="min-w-0"><h1 className="text-2xl font-semibold text-[var(--nx-text)]">Email marketing</h1>
        <p className="mt-1 text-sm text-[var(--nx-muted)]">Build your message, reuse a template and follow each saved campaign.</p></div>
      </header>
      <MarketingChannelsNav current="/email-marketing" role={user.role} permissions={access?.permissions} features={features} products={products} />
      {canManage
        ? <EmailMarketingWorkspace key={platformActorUiKey(user, access?.permissions)} canQueue={canQueue} canCancel={canSend} />
        : <p className="nx-surface p-5 text-sm text-[var(--nx-muted)]">Your role does not have access to manage email marketing.</p>}
    </DashboardShell>
  );
}

function EmailMarketingWorkspace({ canQueue, canCancel }: { canQueue: boolean; canCancel: boolean }) {
  const [view, setView] = useState<"compose" | "templates" | "history">("compose");
  const [focusRevision, setFocusRevision] = useState(0);
  const [segments, setSegments] = useState<Segment[] | null>(null);
  const [segmentRequest, setSegmentRequest] = useState(0);
  const [segmentError, setSegmentError] = useState<string | null>(null);
  const [segmentId, setSegmentId] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [design, setDesign] = useState<EmailDesign | null>(null);
  const [delivery, setDelivery] = useState("NOW");
  const [scheduledAt, setScheduledAt] = useState("");
  const [campaignRevision, setCampaignRevision] = useState(0);
  const [uploading, setUploading] = useState(false);
  const request = useRef<{ key: string; id: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const sendLock = useRef(false);
  const subjectField = useRef<HTMLInputElement>(null);
  const [draftSession] = useState(captureBrowserSession);
  const [mailReadiness, setMailReadiness] = useState<MailReadiness | null>(null);
  const [mailReadinessLoading, setMailReadinessLoading] = useState(true);
  const [mailReadinessError, setMailReadinessError] = useState<string | null>(null);
  const [mailReadinessRequest, setMailReadinessRequest] = useState(0);
  const canDispatch = canQueue && !mailReadinessLoading && !mailReadinessError && mailReadiness?.configured === true;

  useEffect(() => {
    const controller = new AbortController(); const session = captureBrowserSession();
    setMailReadinessLoading(true); setMailReadinessError(null);
    void api.get<MailReadiness>("/api/v1/email-marketing/readiness", { signal: controller.signal }).then(value => {
      if (!controller.signal.aborted && browserSessionIsCurrent(session)) setMailReadiness(value);
    }).catch(cause => {
      if (!controller.signal.aborted && browserSessionIsCurrent(session)) setMailReadinessError(cause instanceof ApiClientError ? cause.message : "Email sender settings could not be checked.");
    }).finally(() => { if (!controller.signal.aborted && browserSessionIsCurrent(session)) setMailReadinessLoading(false); });
    return () => controller.abort();
  }, [mailReadinessRequest]);

  useEffect(() => {
    const openAnchor = () => { if (window.location.hash === "#email-templates") setView("templates"); };
    openAnchor(); window.addEventListener("hashchange", openAnchor);
    return () => window.removeEventListener("hashchange", openAnchor);
  }, []);
  useEffect(() => { if (view === "compose" && focusRevision) subjectField.current?.focus(); }, [view, focusRevision]);

  useEffect(() => {
    const controller = new AbortController();
    const session = captureBrowserSession();
    void api.get<Segment[]>("/api/v1/segments", { signal: controller.signal }).then((data) => {
      if (!controller.signal.aborted && browserSessionIsCurrent(session)) setSegments(data);
    }).catch((err: unknown) => {
      if (!controller.signal.aborted && browserSessionIsCurrent(session)) {
        setSegmentError(err instanceof ApiClientError ? err.message : "Unable to load segments.");
      }
    });
    return () => controller.abort();
  }, [segmentRequest]);

  function useTemplate(content: { name: string; subject: string; body: string; design?: EmailDesign | null }) {
    if (sendLock.current) return;
    if (content.design && !emailDesignSchema.safeParse(content.design).success) { setError("This saved visual design could not be loaded. The current campaign is unchanged."); return; }
    const existingDraft = subject.trim() || body.trim();
    if (existingDraft && (subject !== content.subject || body !== content.body || JSON.stringify(design) !== JSON.stringify(content.design ?? null)) &&
      !window.confirm("Replace the current campaign subject and message with this template?")) return;
    setSubject(content.subject);
    setBody(content.body);
    setDesign(content.design ?? null);
    setError(null);
    setResult(`Template “${content.name}” loaded. Review it before sending.`);
    setView("compose"); setFocusRevision(value => value + 1);
  }

  async function send(mode: "DRAFT" | "SEND" | "SCHEDULE") {
    if (!canQueue || sendLock.current || uploading || !segmentId || !subject.trim() || !body.trim()) return;
    if (mode !== "DRAFT" && !canDispatch) return;
    if (!browserSessionIsCurrent(draftSession)) { setError("The browser account changed. Reload this campaign before sending."); return; }
    const parsed = design ? emailDesignSchema.safeParse(design) : null;
    if (parsed && !parsed.success) { setError(parsed.error.issues[0]?.message ?? "Complete the email blocks."); return; }
    const at = mode === "SCHEDULE" ? new Date(scheduledAt) : null;
    if (at && (!Number.isFinite(at.getTime()) || at.getTime() <= Date.now())) { setError("Choose a future local time for the campaign."); return; }
    sendLock.current = true;
    const session = captureBrowserSession();
    setSending(true);
    setError(null);
    setResult(null);
    try {
      const input = { segmentId, subject: subject.trim(), body, ...(design ? { design } : {}), mode, ...(at ? { scheduledAt: at.toISOString() } : {}) };
      const key = JSON.stringify(input);
      if (request.current?.key !== key) request.current = { key, id: crypto.randomUUID() };
      const res = await api.post<{ id: string; status: string }>(
        "/api/v1/email-marketing/campaigns",
        { ...input, clientRequestId: request.current.id },
      );
      if (!browserSessionIsCurrent(session)) return;
      setResult(res.status === "DRAFT" ? "Campaign snapshot saved as a draft. No emails were sent." : mode === "SCHEDULE" ? "Campaign scheduled. Follow its recipient outcomes in campaign history." : "Campaign queued. Follow transport acceptance in campaign history.");
      setCampaignRevision(value => value + 1);
    } catch (err) {
      if (browserSessionIsCurrent(session)) setError(err instanceof ApiClientError ? err.message : "Broadcast failed.");
    } finally {
      sendLock.current = false;
      if (browserSessionIsCurrent(session)) setSending(false);
    }
  }

  return (
    <div className="min-w-0 space-y-5">
      <nav aria-label="Email marketing sections" className="grid grid-cols-3 gap-1 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-1 sm:w-fit sm:min-w-96">
        {([["compose", "Compose", PenLine], ["templates", "Templates", FileText], ["history", "Campaign history", History]] as const).map(([id, name, Icon]) => <button key={id} type="button" aria-pressed={view === id} aria-controls={`email-${id}-panel`} onClick={() => setView(id)} className={`flex min-h-12 min-w-0 items-center justify-center gap-2 rounded-lg px-2 py-2 text-center text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ag-green-strong)] ${view === id ? "bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]" : "text-[var(--nx-muted)] hover:bg-[var(--nx-surface-raised)]"}`}><Icon size={16} aria-hidden="true" className="hidden shrink-0 sm:block" />{name}</button>)}
      </nav>
      {!canQueue && <p role="status" className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4 text-sm text-[var(--nx-muted)]">Campaign creation and sending are unavailable for your current role or workspace. You can still manage templates and read saved campaign results.</p>}
      <section aria-labelledby="email-sender-heading" className="nx-surface min-w-0 space-y-3 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3"><h2 id="email-sender-heading" className="font-semibold text-[var(--nx-text)]">Email sender setup</h2><button type="button" className="nx-workspace-button min-h-11 px-3" disabled={mailReadinessLoading || sending} onClick={() => setMailReadinessRequest(value => value + 1)}>Recheck sender setup</button></div>
        {mailReadinessLoading ? <p role="status" className="text-sm text-[var(--nx-muted)]">Checking saved email settings…</p> : mailReadinessError ? <p role="alert" className="nx-action-danger text-sm">{mailReadinessError} Sending stays unavailable until this check succeeds. Your campaign draft is kept.</p> : mailReadiness?.configured ? <p role="status" className="text-sm text-[var(--nx-muted)]">Mail transport settings are configured. {mailReadiness.senderPolicy === "PARTNER" ? "Your partner’s saved sender will be used." : mailReadiness.senderPolicy === "WORKSPACE_VERIFIED" ? "Your currently verified workspace sender will be used." : "The platform’s saved sender will be used."} These settings do not confirm provider acceptance or inbox delivery.</p> : <p role="status" className="text-sm text-[var(--nx-muted)]">{mailReadiness?.reason === "CONFIGURATION_UNAVAILABLE" ? "Saved mail configuration could not be confirmed. Recheck setup or contact Support." : mailReadiness?.reason === "UNSUBSCRIBE_NOT_CONFIGURED" ? "The mail transport is saved, but marketing unsubscribe setup is incomplete. Contact Support before sending." : "A mail transport is not configured for this workspace. Contact Support to complete sender setup."} You can save a campaign draft; sending, scheduling and starting a saved draft remain unavailable.</p>}
        <Link href="/dashboard/support" className="nx-workspace-button min-h-11 px-3">Contact Support for sender setup</Link>
      </section>
      <div id="email-compose-panel" hidden={view !== "compose"} className="min-w-0">
      <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(16rem,2fr)]">
      <section aria-labelledby="email-campaign-heading" className="nx-surface min-w-0 p-4 sm:p-5">
        <h2 id="email-campaign-heading" className="text-lg font-semibold text-[var(--nx-text)]">Compose campaign</h2>
        <p className="mt-1 text-sm text-[var(--nx-muted)]">Choose an audience, write your email and save or queue it explicitly.</p>
        <form className="mt-4 space-y-4" onSubmit={(event: FormEvent<HTMLFormElement>) => { event.preventDefault(); void send(delivery === "LATER" ? "SCHEDULE" : "SEND"); }}>
          {segmentError && <p role="alert" className="text-sm text-[var(--nx-text)]">{segmentError}{" "}
            <button type="button" className="nx-workspace-button" onClick={() => {
              setSegmentError(null);
              setSegmentRequest(request => request + 1);
            }}>Retry segments</button></p>}
          {error && <p role="alert" className="nx-action-danger text-sm">{error}</p>}
          <label className="grid gap-1 text-sm font-medium text-[var(--nx-text)]">Segment
            <select required value={segmentId} onChange={(event) => setSegmentId(event.target.value)}
              disabled={!segments || sending} className="nx-workspace-field nx-workspace-select min-h-11 w-full">
              <option value="">{segments ? "Select a segment…" : segmentError ? "Segments unavailable" : "Loading segments…"}</option>
              {segments?.map(segment => <option key={segment.id} value={segment.id}>{segment.name} ({segment.matchCount})</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-sm font-medium text-[var(--nx-text)]">Subject
            <input ref={subjectField} required maxLength={200} value={subject} disabled={sending} onChange={event => setSubject(event.target.value)}
              className="nx-workspace-field min-h-11 w-full" />
          </label>
          <label className="grid gap-1 text-sm font-medium text-[var(--nx-text)]">Campaign format
            <select disabled={sending} className="nx-workspace-field min-h-11 w-full" value={design ? "VISUAL" : "PLAIN"} onChange={event => {
              if (event.target.value === "PLAIN") {
                if (design && !window.confirm("Use the plain-text fallback and remove the visual modules from this draft?")) return;
                setDesign(null);
              } else setDesign({ version: 1, blocks: [{ id: crypto.randomUUID(), type: "TEXT", text: body }] });
            }}><option value="PLAIN">Plain text</option><option value="VISUAL">Visual blocks</option></select>
          </label>
          {design ? <EmailDesignEditor value={design} disabled={sending} onUploadingChange={setUploading} onChange={value => { setDesign(value); setBody(emailDesignText(value)); }} /> : <label className="grid gap-1 text-sm font-medium text-[var(--nx-text)]">Message
            <textarea required maxLength={20000} rows={8} value={body} disabled={sending} onChange={event => setBody(event.target.value)}
              className="nx-workspace-field w-full" />
          </label>}
          <p className="text-xs text-[var(--nx-muted)]">Only contacts with an email address who haven&apos;t opted out receive the campaign. Each email includes an email-only unsubscribe link. Transport acceptance is separate from inbox delivery.</p>
          <label className="grid gap-1 text-sm text-[var(--nx-text)]">Delivery time<select className="nx-workspace-field min-h-11 w-full" disabled={sending} value={delivery} onChange={event => setDelivery(event.target.value)}><option value="NOW">Queue now</option><option value="LATER">Schedule for later</option></select></label>
          {delivery === "LATER" && <label className="grid gap-1 text-sm text-[var(--nx-text)]">Email send at (local time)<input type="datetime-local" required className="nx-workspace-field min-h-11 w-full" disabled={sending} value={scheduledAt} onChange={event => setScheduledAt(event.target.value)} /></label>}
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={!canDispatch || sending || uploading || !segmentId || !subject.trim() || !body.trim()}
              className="nx-workspace-button nx-workspace-button-primary min-h-11">
              {sending ? "Saving…" : delivery === "LATER" ? "Schedule campaign" : "Send campaign"}
            </button>
            <button type="button" className="nx-workspace-button min-h-11" disabled={!canQueue || sending || uploading || !segmentId || !subject.trim() || !body.trim()} onClick={() => void send("DRAFT")}>Save campaign draft</button>
            {result && <p role="status" className="text-sm text-[var(--nx-muted)]">{result}</p>}
          </div>
        </form>
      </section>
      <aside aria-label="Campaign draft summary" className="nx-surface min-w-0 space-y-4 p-4 sm:p-5">
        <h2 className="font-semibold text-[var(--nx-text)]">Review your campaign</h2>
        <dl className="space-y-4 text-sm"><div><dt className="text-xs font-medium uppercase tracking-wide text-[var(--nx-muted)]">Audience</dt><dd className="mt-1 break-words text-[var(--nx-text)]">{segments?.find(segment => segment.id === segmentId)?.name ?? "Choose a saved segment"}</dd></div><div><dt className="text-xs font-medium uppercase tracking-wide text-[var(--nx-muted)]">Subject</dt><dd className="mt-1 break-words text-[var(--nx-text)]">{subject || "Add an email subject"}</dd></div><div><dt className="text-xs font-medium uppercase tracking-wide text-[var(--nx-muted)]">Content</dt><dd className="mt-1 text-[var(--nx-text)]">{design ? `${design.blocks.length} visual blocks` : "Plain text"} · {body.length} characters</dd></div><div><dt className="text-xs font-medium uppercase tracking-wide text-[var(--nx-muted)]">Delivery choice</dt><dd className="mt-1 break-words text-[var(--nx-text)]">{delivery === "LATER" ? scheduledAt ? `Schedule: ${scheduledAt.replace("T", " ")} (browser time)` : "Choose a future date and time" : "Queue after Send campaign"}</dd></div></dl>
        <button type="button" className="nx-workspace-button min-h-11 w-full px-3" onClick={() => setView("templates")}>Browse email templates</button>
        <p className="border-t border-[var(--nx-border)] pt-4 text-xs leading-relaxed text-[var(--nx-muted)]">Saving a draft does not send email. Mail transport acceptance is separate from inbox delivery. Delivery receipts, opens and bounces are not available here.</p>
      </aside></div></div>
      <div id="email-templates-panel" hidden={view !== "templates"}><EmailTemplateLibrary onUse={useTemplate} campaignBusy={sending} /></div>
      <div id="email-history-panel" hidden={view !== "history"}><EmailCampaignHistory revision={campaignRevision} canStart={canDispatch} canCancel={canCancel} active={view === "history"} /></div>
    </div>
  );
}
