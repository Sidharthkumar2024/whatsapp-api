"use client";

// Super Admin → Partner applications: review "Become a partner" requests from
// the public site. Approving creates the partner account and sends the owner a
// set-password link; the link is also shown here once, to share by hand when
// email is not set up.

import { useCallback, useEffect, useRef, useState } from "react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";
import { useScopedUiSession } from "../../src/hooks/useScopedUiSession";
import { canRevealPlatformSecrets, platformActorUiKey } from "../../src/lib/platformNavigation";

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
  const auth = useAuth({ required: true, roles: ["SUPER_ADMIN"] });
  if (auth.loading || !auth.user) return null;
  return <PartnerApplicationsWorkspace key={platformActorUiKey(auth.user)} user={auth.user} signOut={auth.signOut} />;
}
function PartnerApplicationsWorkspace({ user, signOut }: { user: NonNullable<ReturnType<typeof useAuth>["user"]>; signOut: () => void }) {
  const { isCurrent, invalidated } = useScopedUiSession();
  const [readReady, setReadReady] = useState(false);
  const latestLoad = useRef(0);
  const canReview = canRevealPlatformSecrets(user.platformRole) && readReady && !invalidated;
  const [tab, setTab] = useState<Status>("PENDING");
  const [data, setData] = useState<Data | null>(null);
  const [tiers, setTiers] = useState<Tier[]>([]);
  const [choice, setChoice] = useState<Record<string, { tierCode: string; partnerModel: string; note: string }>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [approved, setApproved] = useState<Approved | null>(null);

  const load = useCallback(async () => {
    if (!isCurrent()) return;
    const request = ++latestLoad.current; setReadReady(false); setErr(null);
    try {
      const [d, t] = await Promise.all([
        api.get<Data>(`/api/v1/admin/partner-applications?status=${tab}`),
        api.get<{ tiers: Tier[] }>("/api/v1/admin/partner-tiers"),
      ]);
      if (!isCurrent() || request !== latestLoad.current) return;
      setData(d);
      setTiers(t.tiers);
      setReadReady(true);
    } catch (e) {
      if (!isCurrent() || request !== latestLoad.current) return;
      setErr(e instanceof ApiClientError ? e.message : "Unable to load applications.");
    }
  }, [tab, isCurrent]);

  useEffect(() => { void load(); return () => { latestLoad.current += 1; }; }, [load]);

  const pick = (a: Application) => choice[a.id] ?? { tierCode: a.tierCode ?? "", partnerModel: "RESELLER", note: "" };
  const setPick = (a: Application, change: Partial<ReturnType<typeof pick>>) => setChoice((all) => ({ ...all, [a.id]: { ...pick(a), ...change } }));

  async function review(a: Application, action: "approve" | "reject") {
    if (!canReview || busy || !isCurrent()) return;
    const c = pick(a);
    if (action === "reject" && !window.confirm(`Reject ${a.company}'s application?`)) return;
    setErr(null); setBusy(a.id);
    try {
      if (action === "approve") {
        const res = await api.post<Approved>(`/api/v1/admin/partner-applications/${a.id}/approve`, {
          tierCode: c.tierCode || null, partnerModel: c.partnerModel, note: c.note || null,
        });
        if (!isCurrent()) return;
        setApproved(res);
      } else {
        await api.post(`/api/v1/admin/partner-applications/${a.id}/reject`, { note: c.note || null });
        if (!isCurrent()) return;
      }
      await load();
    } catch (e) {
      if (!isCurrent()) return;
      setErr(e instanceof ApiClientError ? e.message : "Unable to save the review.");
    } finally {
      if (isCurrent()) setBusy(null);
    }
  }

  const tierName = (code: string | null) => tiers.find((t) => t.code === code)?.name ?? code ?? "Not sure yet";

  return (
    <DashboardShell user={user} signOut={signOut}>
      <header className="mb-6">
        <h1 className="text-2xl font-semibold text-slate-950">Partner applications</h1>
        <p className="max-w-3xl text-sm text-slate-500">
          Requests from the public &ldquo;Become a partner&rdquo; form. Approving creates the partner account and emails the owner a link to set their password.
        </p>
      </header>
      {!canRevealPlatformSecrets(user.platformRole) && <p role="status" className="mb-4 text-sm text-slate-500">Only a platform owner can approve or reject partner applications.</p>}
      <button type="button" disabled={busy !== null} onClick={() => void load()} className="mb-4 rounded-md border border-slate-300 px-3 py-2 text-sm">Refresh applications</button>
      <div role="tablist" className="mb-4 flex gap-2">
        {TABS.map((s) => (
          <button key={s} role="tab" aria-selected={tab === s} type="button" disabled={busy !== null} onClick={() => { setTab(s); setApproved(null); }}
            className={`rounded-md px-3 py-1.5 text-sm font-semibold ${tab === s ? "bg-slate-900 text-white" : "border border-slate-300 text-slate-700"}`}>
            {s.charAt(0) + s.slice(1).toLowerCase()} {data?.counts[s] ? `(${data.counts[s]})` : ""}
          </button>
        ))}
      </div>
      {err && <p role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</p>}
      {approved && !invalidated && (
        <div role="status" className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          <p className="font-semibold">Partner account created for {approved.ownerEmail}.</p>
          <p className="mt-1">{approved.emailed ? "We emailed them the set-password link." : "The email could not be sent. Share this link with them:"}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="max-w-full break-all rounded bg-white px-2 py-1 text-xs">{approved.inviteUrl}</code>
            <button type="button" className="rounded-md border border-emerald-300 px-2 py-1 text-xs font-semibold" onClick={() => { if (isCurrent()) void navigator.clipboard?.writeText(approved.inviteUrl); }}>Copy</button>
          </div>
          <p className="mt-1 text-xs">The link works once and expires in 72 hours.</p>
        </div>
      )}
      {!data ? <p className="text-sm text-slate-500">Loading…</p> : data.applications.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">No {tab.toLowerCase()} applications.</p>
      ) : (
        <ul className="space-y-3">
          {data.applications.map((a) => {
            const c = pick(a);
            return (
              <li key={a.id} className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-base font-semibold text-slate-950">{a.company}</p>
                    <p className="text-sm text-slate-600">{a.name} · {a.email} · {a.phone}</p>
                    <p className="text-xs text-slate-500">
                      {[a.city, a.website, a.expectedCustomers != null ? `${a.expectedCustomers} clients expected` : null].filter(Boolean).join(" · ")}
                      {" · "}Applied {new Date(a.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">Asked for: {tierName(a.tierCode)}</span>
                </div>
                {a.message && <p className="mt-2 whitespace-pre-wrap rounded-md bg-slate-50 p-2 text-sm text-slate-700">{a.message}</p>}
                {a.status === "PENDING" ? (
                  <fieldset disabled={!canReview || busy !== null} className="mt-3 grid min-w-0 gap-2 sm:grid-cols-[1fr_1fr_1.5fr_auto]">
                    <label className="text-xs font-semibold text-slate-600">Tier
                      <select value={c.tierCode} onChange={(e) => setPick(a, { tierCode: e.target.value })} className="mt-1 block w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm">
                        <option value="">No tier yet</option>
                        {tiers.filter((t) => t.isActive).map((t) => <option key={t.code} value={t.code}>{t.name}</option>)}
                      </select>
                    </label>
                    <label className="text-xs font-semibold text-slate-600">WhatsApp setup
                      <select value={c.partnerModel} onChange={(e) => setPick(a, { partnerModel: e.target.value })} className="mt-1 block w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm">
                        {MODELS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                      </select>
                    </label>
                    <label className="text-xs font-semibold text-slate-600">Note (internal)
                      <input value={c.note} maxLength={500} onChange={(e) => setPick(a, { note: e.target.value })} className="mt-1 block w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
                    </label>
                    <div className="flex items-end gap-2">
                      <button type="button" disabled={busy === a.id} onClick={() => void review(a, "approve")} className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-60">Approve</button>
                      <button type="button" disabled={busy === a.id} onClick={() => void review(a, "reject")} className="rounded-md border border-red-300 px-3 py-1.5 text-sm font-semibold text-red-700 disabled:opacity-60">Reject</button>
                    </div>
                  </fieldset>
                ) : (
                  <p className="mt-2 text-xs text-slate-500">
                    {a.status === "APPROVED" ? "Approved" : "Rejected"}{a.reviewedAt ? ` ${new Date(a.reviewedAt).toLocaleDateString()}` : ""}
                    {a.reviewNote ? ` · ${a.reviewNote}` : ""}
                    {a.partnerTenantId ? <> · <a className="font-semibold text-slate-700 underline" href={`/tenants/${a.partnerTenantId}`}>Open partner</a></> : null}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </DashboardShell>
  );
}
