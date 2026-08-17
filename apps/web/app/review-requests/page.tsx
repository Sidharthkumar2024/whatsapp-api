"use client";

import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { CalendarClock, ChevronDown, MessageSquare, RotateCcw, Send, Star, Upload } from "lucide-react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";

interface ReviewTemplate {
  id: string; name: string; language: string; bodyText: string; variableCount: number;
}
interface Config {
  sender: { ownership: string; phoneNumberId: string; configured: boolean; error?: string | null };
  templates: ReviewTemplate[];
  costPerMessage: number;
}
interface CampaignRow {
  id: string; name: string; status: string; totalContacts: number; sentCount: number;
  deliveredCount: number; readCount: number; failedCount: number; scheduledFor: string | null;
  sent: number; delivered: number; read: number; failed: number;
  createdAt: string; template: { name: string; language: string } | null;
}
interface Summary {
  campaigns: CampaignRow[];
  totals: { batches: number; recipients: number; sent: number; delivered: number; read: number; failed: number; refundedCredits: number; scheduled: number };
  costPerMessage: number;
}
interface CampaignDetail extends CampaignRow {
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
  messages: Array<{
    id: string; status: string; failureReason: string | null; createdAt: string;
    refundCredits: number; refundedAt: string | null;
    conversation: { contact: { phoneNumber: string; name: string | null } };
  }>;
}

function parseNumbers(value: string): { numbers: string[]; rejected: number } {
  const tokens = value.split(/[\r\n,;]+/).map((item) => item.trim()).filter(Boolean);
  const seen = new Set<string>();
  const numbers: string[] = [];
  for (const token of tokens) {
    const digits = token.replace(/\D/g, "");
    if (digits.length < 7 || digits.length > 15 || seen.has(digits)) continue;
    seen.add(digits);
    numbers.push(`+${digits}`);
  }
  return { numbers, rejected: Math.max(0, tokens.length - numbers.length) };
}

function Stat({ label, value, tone = "slate" }: { label: string; value: number | string; tone?: "slate" | "emerald" | "indigo" | "red" }) {
  const tones = { slate: "text-slate-950", emerald: "text-emerald-600", indigo: "text-indigo-600", red: "text-red-600" };
  return <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
    <p className={`mt-2 text-2xl font-bold ${tones[tone]}`}>{value}</p>
  </div>;
}

export default function ReviewRequestsPage() {
  const { user, features, products, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN", "TEAM_LEAD"] });
  const [config, setConfig] = useState<Config | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [name, setName] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [reviewUrl, setReviewUrl] = useState("");
  const [rawNumbers, setRawNumbers] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [variables, setVariables] = useState<string[]>([]);
  const [mode, setMode] = useState<"now" | "schedule">("now");
  const [scheduledFor, setScheduledFor] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [consentConfirmed, setConsentConfirmed] = useState(false);
  const [detail, setDetail] = useState<CampaignDetail | null>(null);
  const [detailLoadingId, setDetailLoadingId] = useState<string | null>(null);

  const recipients = useMemo(() => parseNumbers(rawNumbers), [rawNumbers]);
  const selectedTemplate = config?.templates.find((item) => item.id === templateId) ?? null;
  const estimatedCredits = recipients.numbers.length * (config?.costPerMessage ?? 0);

  const load = useCallback(async () => {
    try {
      const [nextConfig, nextSummary] = await Promise.all([
        api.get<Config>("/api/v1/review-requests/config"),
        api.get<Summary>("/api/v1/review-requests"),
      ]);
      setConfig(nextConfig); setSummary(nextSummary);
      setTemplateId((current) => current || nextConfig.templates[0]?.id || "");
      setErr(null);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Could not load Ask for Reviews.");
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    void load();
    const timer = window.setInterval(() => void load(), 15_000);
    return () => window.clearInterval(timer);
  }, [user, load]);

  useEffect(() => {
    const count = selectedTemplate?.variableCount ?? 0;
    setVariables((current) => Array.from({ length: count }, (_, i) => current[i] ?? ""));
  }, [selectedTemplate?.id, selectedTemplate?.variableCount]);

  useEffect(() => {
    setVariables((current) => current.map((value, index) => (
      index === 0 ? businessName : index === 1 ? reviewUrl : value
    )));
  }, [businessName, reviewUrl]);

  async function openDetail(campaignId: string, page = 1) {
    if (detail?.id === campaignId && page === detail.pagination.page) return setDetail(null);
    setDetailLoadingId(campaignId); setErr(null);
    try { setDetail(await api.get<CampaignDetail>(`/api/v1/review-requests/${campaignId}?page=${page}&pageSize=100`)); }
    catch (e) { setErr(e instanceof ApiClientError ? e.message : "Could not load recipient report."); }
    finally { setDetailLoadingId(null); }
  }

  async function resume(campaignId: string) {
    setDetailLoadingId(campaignId); setErr(null); setNotice(null);
    try {
      await api.post(`/api/v1/review-requests/${campaignId}/send`, {});
      setNotice("Campaign resumed. Customers already accepted by Meta will be skipped.");
      await load();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Campaign could not be resumed.");
    } finally {
      setDetailLoadingId(null);
    }
  }

  function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setRawNumbers(String(reader.result ?? ""));
    reader.readAsText(file);
  }

  async function submit(event: FormEvent) {
    event.preventDefault(); setErr(null); setNotice(null);
    if (!templateId || recipients.numbers.length === 0) return setErr("Choose an approved template and add at least one valid number.");
    if (!consentConfirmed) return setErr("Confirm that every recipient opted in to receive this WhatsApp review request.");
    if (variables.some((item) => !item.trim())) return setErr("Fill every template variable before sending.");
    setBusy(true);
    try {
      const result = await api.post<{ id: string; acceptedRecipients: number; invalidInputCount: number; dispatched: boolean }>("/api/v1/review-requests", {
        name: name.trim() || `Review request · ${new Date().toLocaleDateString("en-IN")}`,
        templateId, numbers: rawNumbers.split(/[\r\n,;]+/).filter(Boolean), businessName,
        reviewUrl, bodyParams: variables, consentConfirmed: true,
        ...(mode === "schedule" ? { scheduledFor: new Date(scheduledFor).toISOString() } : {}),
      });
      if (mode === "now") await api.post(`/api/v1/review-requests/${result.id}/send`, {});
      setNotice(`${result.acceptedRecipients} recipients accepted${result.invalidInputCount ? `; ${result.invalidInputCount} invalid or duplicate rows removed` : ""}.`);
      setName(""); setRawNumbers(""); setScheduledFor(""); setConsentConfirmed(false); await load();
    } catch (e) { setErr(e instanceof ApiClientError ? e.message : "Review request could not be created."); }
    finally { setBusy(false); }
  }

  if (loading || !user) return null;
  return <DashboardShell user={user} features={features} products={products} signOut={signOut}>
    <div className="mx-auto max-w-7xl space-y-6">
      <header className="overflow-hidden rounded-3xl bg-[linear-gradient(120deg,#171329,#312e81_55%,#5b21b6)] p-6 text-white shadow-xl sm:p-8">
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <div className="max-w-2xl"><div className="mb-3 inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-medium"><Star className="h-3.5 w-3.5" /> WhatsApp review engine</div>
            <h1 className="text-3xl font-bold tracking-tight">Ask for reviews at the right moment</h1>
            <p className="mt-2 text-sm leading-6 text-indigo-100">Upload customer numbers, choose one of the admin-approved Meta templates, send now or schedule, and track delivery, reads, failures and automatic credit returns.</p></div>
          <div className="rounded-2xl border border-white/15 bg-white/10 p-4 text-sm backdrop-blur"><p className="text-indigo-200">Sender policy</p><p className="mt-1 font-semibold">{config?.sender.ownership?.replaceAll("_", " ") ?? "Not configured"}</p><p className="mt-1 font-mono text-xs text-indigo-200">{config?.sender.configured ? `•••• ${config.sender.phoneNumberId.slice(-6)}` : "Needs admin setup"}</p></div>
        </div>
      </header>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <Stat label="Recipients" value={summary?.totals.recipients ?? 0} />
        <Stat label="Sent" value={summary?.totals.sent ?? 0} tone="indigo" />
        <Stat label="Delivered" value={summary?.totals.delivered ?? 0} tone="emerald" />
        <Stat label="Read" value={summary?.totals.read ?? 0} tone="emerald" />
        <Stat label="Failed" value={summary?.totals.failed ?? 0} tone="red" />
        <Stat label="Credits returned" value={summary?.totals.refundedCredits ?? 0} tone="indigo" />
      </div>

      {err && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{err}</div>}
      {notice && <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-700">{notice}</div>}

      <div className="grid gap-6 xl:grid-cols-[1.05fr_.95fr]">
        <form onSubmit={submit} className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div><h2 className="text-lg font-semibold text-slate-950">Create a review request</h2><p className="mt-1 text-sm text-slate-500">Only E.164 numbers are accepted; duplicates are removed before billing.</p></div>
          <div className="grid gap-4 sm:grid-cols-2"><label className="text-sm font-medium text-slate-700">Campaign name<input value={name} onChange={(e) => setName(e.target.value)} placeholder="August happy customers" className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5" /></label>
            <label className="text-sm font-medium text-slate-700">Business name<input required value={businessName} onChange={(e) => setBusinessName(e.target.value)} placeholder="Nexa Dental" className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5" /></label></div>
          <label className="block text-sm font-medium text-slate-700">Review destination URL<input required type="url" value={reviewUrl} onChange={(e) => setReviewUrl(e.target.value)} placeholder="https://reviews.example.com/your-business" className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5" /></label>
          <div><div className="flex items-center justify-between"><label className="text-sm font-medium text-slate-700">Customer WhatsApp numbers</label><label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-indigo-600"><Upload className="h-4 w-4" /> Upload CSV<input type="file" accept=".csv,.txt" onChange={upload} className="sr-only" /></label></div>
            <textarea required value={rawNumbers} onChange={(e) => setRawNumbers(e.target.value)} rows={6} placeholder={"+919876543210\n+14165550123"} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 font-mono text-sm" />
            <p className="mt-1 text-xs text-slate-500">{recipients.numbers.length} valid unique · {recipients.rejected} invalid/duplicate · 25,000 per batch</p></div>
          <label className="block text-sm font-medium text-slate-700">Approved Meta template<select required value={templateId} onChange={(e) => setTemplateId(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5"><option value="">Choose template</option>{config?.templates.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.language}</option>)}</select></label>
          {selectedTemplate && <div className="rounded-2xl bg-[#efeafe] p-4"><p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">WhatsApp preview</p><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-800">{selectedTemplate.bodyText}</p></div>}
          {variables.map((value, index) => <label key={index} className="block text-sm font-medium text-slate-700">{index === 0 ? "Business name · {{1}}" : index === 1 ? "Review destination · {{2}}" : `Template variable {{${index + 1}}}`}<input required readOnly={index < 2} value={value} onChange={(e) => setVariables((items) => items.map((item, i) => i === index ? e.target.value : item))} className={`mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 ${index < 2 ? "bg-slate-50 text-slate-600" : ""}`} /></label>)}
          <div className="grid gap-3 sm:grid-cols-2"><button type="button" onClick={() => setMode("now")} className={`flex items-center gap-3 rounded-xl border p-4 text-left ${mode === "now" ? "border-indigo-500 bg-indigo-50" : "border-slate-200"}`}><Send className="h-5 w-5 text-indigo-600" /><span><strong className="block text-sm">Send now</strong><small className="text-slate-500">Queue immediately</small></span></button>
            <button type="button" onClick={() => setMode("schedule")} className={`flex items-center gap-3 rounded-xl border p-4 text-left ${mode === "schedule" ? "border-indigo-500 bg-indigo-50" : "border-slate-200"}`}><CalendarClock className="h-5 w-5 text-indigo-600" /><span><strong className="block text-sm">Schedule</strong><small className="text-slate-500">Pick date and time</small></span></button></div>
          {mode === "schedule" && <input required type="datetime-local" value={scheduledFor} onChange={(e) => setScheduledFor(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2.5" />}
          <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700"><input required type="checkbox" checked={consentConfirmed} onChange={(e) => setConsentConfirmed(e.target.checked)} className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600" /><span><strong className="block text-slate-900">Recipient opt-in confirmed</strong>Every uploaded customer agreed to receive this WhatsApp review request. Opted-out contacts are always skipped.</span></label>
          {!config?.sender.configured && config?.sender.error && <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">{config.sender.error}</p>}
          <div className="flex flex-col justify-between gap-3 rounded-xl bg-slate-950 p-4 text-white sm:flex-row sm:items-center"><div><p className="text-xs text-slate-400">Estimated wallet debit</p><p className="text-xl font-bold">{estimatedCredits.toLocaleString()} credits</p></div><button disabled={busy || !config?.templates.length || !config?.sender.configured} className="rounded-xl bg-[#25D366] px-5 py-3 text-sm font-bold text-slate-950 disabled:opacity-50">{busy ? "Creating…" : mode === "now" ? "Send review requests" : "Schedule requests"}</button></div>
        </form>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"><div className="flex items-center justify-between"><div><h2 className="text-lg font-semibold text-slate-950">Live campaign report</h2><p className="mt-1 text-sm text-slate-500">Refreshes every 15 seconds from signed Meta webhooks.</p></div><button onClick={() => void load()} className="rounded-lg border border-slate-200 p-2 text-slate-500"><RotateCcw className="h-4 w-4" /></button></div>
            <div className="mt-5 space-y-3">{summary?.campaigns.length === 0 && <div className="rounded-xl border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500"><MessageSquare className="mx-auto mb-3 h-8 w-8" />Your first batch will appear here.</div>}
            {summary?.campaigns.map((campaign) => <article key={campaign.id} className="rounded-xl border border-slate-200 p-4"><div className="flex items-start justify-between gap-3"><div><h3 className="font-semibold text-slate-900">{campaign.name}</h3><p className="mt-1 text-xs text-slate-500">{campaign.template?.name} · {new Date(campaign.createdAt).toLocaleString("en-IN")}</p></div><span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-600">{campaign.status}</span></div>
              <div className="mt-4 grid grid-cols-5 gap-2 text-center"><div><strong className="block text-slate-900">{campaign.totalContacts}</strong><span className="text-[10px] text-slate-500">TOTAL</span></div><div><strong className="block text-indigo-600">{campaign.sent}</strong><span className="text-[10px] text-slate-500">SENT</span></div><div><strong className="block text-emerald-600">{campaign.delivered}</strong><span className="text-[10px] text-slate-500">DELIVERED</span></div><div><strong className="block text-indigo-600">{campaign.read}</strong><span className="text-[10px] text-slate-500">READ</span></div><div><strong className="block text-red-600">{campaign.failed}</strong><span className="text-[10px] text-slate-500">FAILED</span></div></div>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-[#25D366]" style={{ width: `${campaign.totalContacts ? Math.min(100, (campaign.delivered / campaign.totalContacts) * 100) : 0}%` }} /></div>
              <div className="mt-3 flex gap-2">{campaign.status === "PAUSED" && <button type="button" disabled={detailLoadingId === campaign.id} onClick={() => void resume(campaign.id)} className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">Resume unsent</button>}<button type="button" onClick={() => void openDetail(campaign.id)} className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-slate-200 py-2 text-xs font-semibold text-indigo-600"><ChevronDown className={`h-3.5 w-3.5 transition ${detail?.id === campaign.id ? "rotate-180" : ""}`} />{detailLoadingId === campaign.id ? "Loading…" : detail?.id === campaign.id ? "Hide recipients" : "View recipient report"}</button></div>
              {detail?.id === campaign.id && <div className="mt-3 overflow-hidden rounded-lg border border-slate-200"><div className="max-h-72 overflow-auto"><table className="w-full min-w-[560px] text-left text-xs"><thead className="sticky top-0 bg-slate-50 text-slate-500"><tr><th className="px-3 py-2">Customer</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Failure</th><th className="px-3 py-2 text-right">Credit return</th></tr></thead><tbody className="divide-y divide-slate-100">{detail.messages.map((message) => <tr key={message.id}><td className="px-3 py-2"><span className="block font-medium text-slate-800">{message.conversation.contact.name || "Customer"}</span><span className="font-mono text-slate-500">{message.conversation.contact.phoneNumber}</span></td><td className="px-3 py-2 font-semibold text-slate-700">{message.status}</td><td className="max-w-[200px] px-3 py-2 text-slate-500">{message.failureReason || "—"}</td><td className="px-3 py-2 text-right font-semibold text-indigo-600">{message.refundCredits ? `+${message.refundCredits}` : "—"}</td></tr>)}</tbody></table></div><div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500"><span>{detail.pagination.total} message attempts · page {detail.pagination.page}/{detail.pagination.totalPages}</span><div className="flex gap-2"><button disabled={detail.pagination.page <= 1} onClick={() => void openDetail(campaign.id, detail.pagination.page - 1)} className="rounded border border-slate-200 bg-white px-2 py-1 disabled:opacity-40">Previous</button><button disabled={detail.pagination.page >= detail.pagination.totalPages} onClick={() => void openDetail(campaign.id, detail.pagination.page + 1)} className="rounded border border-slate-200 bg-white px-2 py-1 disabled:opacity-40">Next</button></div></div></div>}
            </article>)}</div>
          <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs leading-5 text-amber-900"><strong>Billing protection:</strong> Meta-accepted messages are debited once. A signed final failure webhook creates an idempotent credit reversal; duplicate callbacks cannot refund twice.</div>
        </section>
      </div>
    </div>
  </DashboardShell>;
}
