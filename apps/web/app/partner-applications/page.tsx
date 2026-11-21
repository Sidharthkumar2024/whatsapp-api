"use client";

// Super Admin → Partner applications: review "Become a partner" requests from
// the public site. Approving creates the partner account and sends the owner a
// set-password link; the link is also shown here once, to share by hand when
// email is not set up.

import Link from "next/link";
import { ArrowUpRight, Clipboard, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";

type Status = "PENDING" | "APPROVED" | "REJECTED";
interface Application {
  id: string; name: string; email: string; phone: string; company: string; city: string | null; website: string | null;
  tierCode: string | null; expectedCustomers: number | null; message: string | null; status: Status;
  reviewNote: string | null; reviewedAt: string | null; partnerTenantId: string | null; createdAt: string;
}
interface Data { applications: Application[]; counts: Partial<Record<Status, number>> }
interface Tier { id: string; code: string; name: string; isActive: boolean }
interface Approved { partnerTenantId: string; ownerEmail: string; inviteUrl: string; emailed: boolean }

const TABS: Status[] = ["PENDING", "APPROVED", "REJECTED"];
const MODELS = [
  { value: "RESELLER", label: "Uses our WhatsApp setup" },
  { value: "BRING_YOUR_OWN_META", label: "Brings own Meta account" },
  { value: "HYBRID", label: "Either, per customer" },
];

export default function PartnerApplicationsPage() {
  const { user, loading, signOut } = useAuth({ required: true, roles: ["SUPER_ADMIN"] });
  const [tab, setTab] = useState<Status>("PENDING");
  const [data, setData] = useState<Data | null>(null);
  const [tiers, setTiers] = useState<Tier[]>([]);
  const [choice, setChoice] = useState<Record<string, { tierCode: string; partnerModel: string; note: string }>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [approved, setApproved] = useState<Approved | null>(null);
  const [copyStatus, setCopyStatus] = useState<string | null>(null);
  const [loadedTab, setLoadedTab] = useState<Status | null>(null);
  const [refreshing, setRefreshing] = useState(true);
  const canReview = !user?.platformRole || user.platformRole === "OWNER";

  const load = useCallback(async (signal?: AbortSignal) => {
    setRefreshing(true);
    setErr(null);
    try {
      const [d, t] = await Promise.all([
        api.get<Data>(`/api/v1/admin/partner-applications?status=${tab}`, { signal }),
        api.get<{ tiers: Tier[] }>("/api/v1/admin/partner-tiers", { signal }),
      ]);
      if (signal?.aborted) return;
      setData(d);
      setLoadedTab(tab);
      setTiers(t.tiers);
    } catch (e) {
      if (!signal?.aborted) setErr(e instanceof ApiClientError ? e.message : "Unable to load applications.");
    } finally {
      if (!signal?.aborted) setRefreshing(false);
    }
  }, [tab]);

  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [user, load]);

  const pick = (a: Application) => choice[a.id] ?? { tierCode: a.tierCode ?? "", partnerModel: "RESELLER", note: "" };
  const setPick = (a: Application, change: Partial<ReturnType<typeof pick>>) => setChoice((all) => ({ ...all, [a.id]: { ...pick(a), ...change } }));

  async function review(a: Application, action: "approve" | "reject") {
    if (!canReview || busy || refreshing) return;
    const c = pick(a);
    if (action === "reject" && !window.confirm(`Reject ${a.company}'s application?`)) return;
    setErr(null); setBusy(a.id);
    try {
      if (action === "approve") {
        const res = await api.post<Approved>(`/api/v1/admin/partner-applications/${a.id}/approve`, {
          tierCode: c.tierCode || null, partnerModel: c.partnerModel, note: c.note || null,
        });
        setApproved(res);
        setCopyStatus(null);
      } else {
        await api.post(`/api/v1/admin/partner-applications/${a.id}/reject`, { note: c.note || null });
      }
      await load();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to save the review.");
    } finally {
      setBusy(null);
    }
  }

  async function copyInvite() {
    if (!approved) return;
    try {
      await navigator.clipboard.writeText(approved.inviteUrl);
      setCopyStatus("Setup link copied.");
    } catch {
      setCopyStatus("Select the link to copy it.");
    }
  }

  if (loading || !user) return <p role="status" className="p-8 text-sm text-slate-600">Loading…</p>;
  const tierName = (code: string | null) => tiers.find((t) => t.code === code)?.name ?? code ?? "Not sure yet";

  return (
    <DashboardShell user={user} signOut={signOut}>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-950">Partner applications</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
            Review requests from the public partner form. Approval opens a partner account and emails the owner a setup link.
          </p>
        </div>
        <button type="button" disabled={refreshing || Boolean(busy)} onClick={() => void load()}
          className="nx-button nx-button-secondary min-h-11">
          <RefreshCw aria-hidden="true" className="size-4" /> {refreshing ? "Refreshing…" : "Refresh"}
        </button>
      </header>
      <div role="group" aria-label="Application status" className="mb-5 flex flex-wrap gap-2">
        {TABS.map((status) => (
          <button key={status} aria-pressed={tab === status} type="button" disabled={Boolean(busy)}
            onClick={() => { setTab(status); setApproved(null); }}
            className={`nx-button min-h-11 ${tab === status ? "nx-button-primary" : "nx-button-secondary"}`}>
            {status[0] + status.slice(1).toLowerCase()}{data && ` (${data.counts[status] ?? 0})`}
          </button>
        ))}
      </div>
      {err && <p role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</p>}
      {approved && (
        <div role="status" className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
          <p className="font-semibold">Partner account created for {approved.ownerEmail}.</p>
          <p className="mt-1">{approved.emailed ? "We emailed them the set-password link." : "The email could not be sent. Send the owner the setup link."}</p>
          <code className="mt-3 block wrap-break-word rounded-lg bg-white p-3 text-xs">{approved.inviteUrl}</code>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="nx-button nx-button-secondary min-h-11" onClick={() => void copyInvite()}>
              <Clipboard aria-hidden="true" className="size-4" /> Copy setup link
            </button>
            <Link href={`/tenants/${approved.partnerTenantId}`} className="nx-button nx-button-secondary min-h-11">
              Open partner <ArrowUpRight aria-hidden="true" className="size-4" />
            </Link>
          </div>
          {copyStatus && <p className="mt-2 text-sm" role="status">{copyStatus}</p>}
          <p className="mt-1 text-xs">The link works once and expires in 72 hours.</p>
        </div>
      )}
      {loadedTab !== tab || !data ? (
        refreshing && <p role="status" className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">Loading applications…</p>
      ) : data.applications.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">No {tab.toLowerCase()} applications.</p>
      ) : (
        <ul className="space-y-4">
          {data.applications.map((a) => {
            const c = pick(a);
            const tierUnavailable = Boolean(c.tierCode && !tiers.some((tier) => tier.code === c.tierCode && tier.isActive));
            return (
              <li key={a.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="wrap-break-word text-base font-semibold text-slate-950">{a.company}</h2>
                    <p className="mt-1 wrap-break-word text-sm text-slate-600">{a.name} · {a.email} · {a.phone}</p>
                    <p className="mt-1 wrap-break-word text-xs text-slate-500">
                      {[a.city, a.website, a.expectedCustomers != null ? `${a.expectedCustomers} clients expected` : null].filter(Boolean).join(" · ")}
                      {" · "}Applied {new Date(a.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                  <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">{tierName(a.tierCode)}</span>
                </div>
                {a.message && <p className="mt-4 whitespace-pre-wrap wrap-break-word rounded-lg bg-slate-50 p-3 text-sm text-slate-700">{a.message}</p>}
                {a.status === "PENDING" && canReview ? (
                  <div className="mt-4 grid gap-3 border-t border-slate-200 pt-4 sm:grid-cols-2 xl:grid-cols-3">
                    <label className="min-w-0 text-sm font-medium text-slate-700">Tier
                      <select value={c.tierCode} onChange={(e) => setPick(a, { tierCode: e.target.value })} className="nx-input mt-1 block min-h-11 w-full min-w-0">
                        <option value="">No tier yet</option>
                        {tierUnavailable && <option value={c.tierCode} disabled>Selected tier is inactive</option>}
                        {tiers.filter((t) => t.isActive).map((t) => <option key={t.code} value={t.code}>{t.name}</option>)}
                      </select>
                      {tierUnavailable && <span className="mt-1 block text-xs text-amber-800">Choose an active tier or select No tier yet.</span>}
                    </label>
                    <label className="min-w-0 text-sm font-medium text-slate-700">WhatsApp setup
                      <select value={c.partnerModel} onChange={(e) => setPick(a, { partnerModel: e.target.value })} className="nx-input mt-1 block min-h-11 w-full min-w-0">
                        {MODELS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                      </select>
                    </label>
                    <label className="min-w-0 text-sm font-medium text-slate-700">Note (internal)
                      <input value={c.note} maxLength={500} onChange={(e) => setPick(a, { note: e.target.value })} className="nx-input mt-1 block min-h-11 w-full min-w-0" />
                    </label>
                    <div className="col-span-full flex flex-wrap justify-end gap-2">
                      <button type="button" disabled={Boolean(busy) || refreshing || tierUnavailable} onClick={() => void review(a, "approve")} className="nx-button nx-button-primary min-h-11">{busy === a.id ? "Saving…" : "Approve"}</button>
                      <button type="button" disabled={Boolean(busy) || refreshing} onClick={() => void review(a, "reject")} className="nx-button nx-button-secondary min-h-11 text-rose-700">Reject</button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
                    <p className="text-sm text-slate-600">
                      {a.status === "PENDING" ? "Pending review" : a.status === "APPROVED" ? "Approved" : "Rejected"}
                      {a.reviewedAt && ` ${new Date(a.reviewedAt).toLocaleDateString()}`}
                      {a.reviewNote && ` · ${a.reviewNote}`}
                    </p>
                    {a.partnerTenantId && (
                      <Link href={`/tenants/${a.partnerTenantId}`} className="nx-button nx-button-secondary min-h-11">
                        Open partner <ArrowUpRight aria-hidden="true" className="size-4" />
                      </Link>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </DashboardShell>
  );
}
