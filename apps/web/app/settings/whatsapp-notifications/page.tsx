"use client";

import { FormEvent, useEffect, useState } from "react";
import { BellRing, FileText, LogIn, MessageSquare, type LucideIcon } from "lucide-react";
import { DashboardShell } from "../../../src/components/DashboardShell";
import {
  customerSettingsNav,
  SettingsConsoleFrame,
} from "../../../src/components/SettingsConsoleFrame";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError } from "../../../src/lib/api";

interface SettingsResponse {
  preference: {
    phoneNumber: string;
    loginAlerts: boolean;
    inboundReplies: boolean;
    reportReady: boolean;
  };
  costCredits: number;
  platformAvailable: boolean;
  templateAvailability: Record<string, boolean>;
  deliveries: Array<{
    id: string;
    eventType: string;
    status: string;
    failureReason: string | null;
    sentAt: string | null;
    createdAt: string;
  }>;
}

export default function WhatsAppNotificationsPage() {
  const { user, features, products, loading, signOut } = useAuth({ required: true });
  const [data, setData] = useState<SettingsResponse | null>(null);
  const [form, setForm] = useState({ phoneNumber: "", loginAlerts: false, inboundReplies: false, reportReady: false });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function load() {
    try {
      const next = await api.get<SettingsResponse>("/api/v1/whatsapp-notifications");
      setData(next);
      setForm(next.preference);
    } catch (error) {
      setErr(error instanceof ApiClientError ? error.message : "Could not load notification settings.");
    }
  }

  useEffect(() => { if (user) void load(); }, [user]);

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setErr(null); setNotice(null);
    try {
      await api.put("/api/v1/whatsapp-notifications", form);
      await load();
      setNotice("Paid WhatsApp notification preferences saved.");
    } catch (error) {
      setErr(error instanceof ApiClientError ? error.message : "Could not save settings.");
    } finally { setBusy(false); }
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading...</div>;

  const anyEnabled = form.loginAlerts || form.inboundReplies || form.reportReady;
  return (
    <DashboardShell user={user} features={features} products={products} signOut={signOut}>
      <SettingsConsoleFrame activeKey="notifications" navItems={customerSettingsNav(user.role)} eyebrow="Account settings" title="WhatsApp notifications" description="Choose which operational alerts NexaFlow sends to your WhatsApp number. Each Meta-accepted notification uses wallet credits." workspaceLabel="Personal notifications">
        {!data?.platformAvailable && <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">The platform sender is not active yet. You can save preferences, but messages will not send or debit until SuperAdmin enables the approved utility templates.</div>}
        {err && <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{err}</div>}
        {notice && <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-700">{notice}</div>}

        <form onSubmit={save} className="space-y-5 rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4"><div><h2 className="font-semibold text-slate-950">Delivery number</h2><p className="mt-1 text-sm text-slate-500">Use international format, for example +919876543210.</p></div><div className="rounded-full bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700">{data?.costCredits ?? 1} credit{(data?.costCredits ?? 1) === 1 ? "" : "s"} / accepted notification</div></div>
          <label className="block text-sm font-medium text-slate-700">WhatsApp number<input value={form.phoneNumber} onChange={(event) => setForm({ ...form, phoneNumber: event.target.value })} required={anyEnabled} placeholder="+919876543210" className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2.5" /></label>
          <div className="grid gap-3 lg:grid-cols-3">
            <PreferenceCard id="sign-in-alerts" icon={LogIn} title="Successful login" description="Get date, time and source IP after your account signs in." enabled={form.loginAlerts} available={data?.templateAvailability.LOGIN_ALERT ?? false} onChange={(value) => setForm({ ...form, loginAlerts: value })} />
            <PreferenceCard icon={MessageSquare} title="Customer replied" description="Receive the contact name, message preview and inbox link." enabled={form.inboundReplies} available={data?.templateAvailability.INBOUND_REPLY ?? false} onChange={(value) => setForm({ ...form, inboundReplies: value })} />
            <PreferenceCard icon={FileText} title="PDF report ready" description="Get weekly/monthly PDF report readiness and dashboard link." enabled={form.reportReady} available={data?.templateAvailability.REPORT_READY ?? false} onChange={(value) => setForm({ ...form, reportReady: value })} />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3"><p className="max-w-2xl text-xs leading-5 text-slate-500">One credit reservation is written before provider handoff so concurrent sends cannot overspend the wallet. Meta rejection or confirmed delivery failure receives one exact, idempotent compensating credit.</p><button disabled={busy} className="rounded-lg bg-slate-950 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Saving..." : "Save preferences"}</button></div>
        </form>

        <section className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-100 p-5"><div className="flex items-center gap-2"><BellRing className="h-4 w-4 text-indigo-600" /><h2 className="font-semibold text-slate-950">Recent delivery ledger</h2></div><p className="mt-1 text-sm text-slate-500">Latest 30 notification attempts for this signed-in user.</p></div><div className="divide-y divide-slate-100">{data?.deliveries.map((item) => <div key={item.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between"><div><p className="text-sm font-medium text-slate-900">{item.eventType.replace(/_/g, " ")}</p><p className="text-xs text-slate-500">{new Date(item.sentAt ?? item.createdAt).toLocaleString()}{item.failureReason ? ` · ${item.failureReason}` : ""}</p></div><span className={`w-fit rounded-full px-2 py-1 text-xs font-semibold ${item.status === "SENT" ? "bg-emerald-50 text-emerald-700" : item.status === "FAILED" ? "bg-red-50 text-red-700" : "bg-slate-100 text-slate-600"}`}>{item.status}</span></div>)}{data?.deliveries.length === 0 && <div className="p-8 text-center text-sm text-slate-500">No WhatsApp notification has been attempted yet.</div>}</div></section>
      </SettingsConsoleFrame>
    </DashboardShell>
  );
}

function PreferenceCard({ id, icon: Icon, title, description, enabled, available, onChange }: { id?: string; icon: LucideIcon; title: string; description: string; enabled: boolean; available: boolean; onChange: (value: boolean) => void }) {
  return <label id={id} className={`cursor-pointer scroll-mt-24 rounded-xl border p-4 transition ${enabled ? "border-indigo-300 bg-indigo-50/60" : "border-slate-200"}`}><div className="flex items-start justify-between gap-3"><Icon className="h-5 w-5 text-indigo-600" /><input type="checkbox" checked={enabled} onChange={(event) => onChange(event.target.checked)} className="h-4 w-4 rounded border-slate-300 text-indigo-600" /></div><p className="mt-4 text-sm font-semibold text-slate-950">{title}</p><p className="mt-1 text-xs leading-5 text-slate-500">{description}</p><p className={`mt-3 text-[11px] font-semibold uppercase tracking-wide ${available ? "text-emerald-700" : "text-amber-700"}`}>{available ? "Template ready" : "Admin template pending"}</p></label>;
}
