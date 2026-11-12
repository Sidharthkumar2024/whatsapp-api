"use client";

// One WhatsApp number: Overview (live health, history of quality and limit
// changes, last 30 days), Profile (what customers see in WhatsApp), Links &
// QR, and Settings (name, disconnect or reconnect).

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError } from "../../../src/lib/api";
import { QUALITY, limitLabel } from "../../../src/components/numbers/labels";

type Tab = "overview" | "profile" | "links" | "settings";
interface Overview {
  number: { id: string; label: string | null; displayPhoneNumber: string | null; phoneNumberId: string; wabaId: string | null; isPrimary: boolean; status: string; createdAt: string };
  health: { status: "available" | "unavailable"; checkedAt: string; qualityRating: string | null; messagingLimit: string | null; phoneStatus: string | null; nameStatus: string | null; messagingStatus: string | null; reason: string | null };
  events: Array<{ id: string; kind: "quality" | "limit"; previous: string | null; current: string | null; createdAt: string }>;
  last30Days: { sent: number; failed: number; openChats: number };
}
interface Profile { about: string; description: string; address: string; email: string; websites: string[]; vertical: string }

const VERTICALS: Array<[string, string]> = [
  ["OTHER", "Other"], ["AUTO", "Automotive"], ["BEAUTY", "Beauty, spa and salon"], ["APPAREL", "Clothing"], ["EDU", "Education"],
  ["ENTERTAIN", "Entertainment"], ["EVENT_PLAN", "Event planning"], ["FINANCE", "Finance"], ["GROCERY", "Grocery"], ["GOVT", "Public service"],
  ["HOTEL", "Hotel"], ["HEALTH", "Health"], ["NONPROFIT", "Non-profit"], ["PROF_SERVICES", "Professional services"], ["RETAIL", "Shopping and retail"],
  ["TRAVEL", "Travel"], ["RESTAURANT", "Restaurant"],
];
const UNAVAILABLE: Record<string, string> = {
  missing_credentials: "This number isn't connected to WhatsApp yet, so its health can't be checked.",
  meta_unavailable: "WhatsApp didn't answer the health check. Try again in a moment.",
  disabled: "This number is disconnected.",
};
const input = "mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm";
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
const pretty = (v: string | null) => (v ? v.replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase()) : "—");
const eventValue = (kind: string, v: string | null) => (kind === "quality" ? (v ? QUALITY[v.toUpperCase()]?.label ?? pretty(v) : "not rated") : v ? limitLabel(v) : "unknown");

export default function WhatsAppNumberPage() {
  const id = useParams<{ id: string }>()?.id;
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN"] });
  const [tab, setTab] = useState<Tab>("overview");
  const [overview, setOverview] = useState<Overview | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileErr, setProfileErr] = useState<string | null>(null);
  const [link, setLink] = useState<{ url: string; svg: string } | null>(null);
  const [message, setMessage] = useState("");
  const [label, setLabel] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadOverview = useCallback(async () => {
    if (!id) return;
    try {
      const o = await api.get<Overview>(`/api/v1/whatsapp/numbers/${id}/overview`);
      setOverview(o);
      setLabel(o.number.label ?? "");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load this number.");
    }
  }, [id]);
  useEffect(() => { if (user) void loadOverview(); }, [user, loadOverview]);

  useEffect(() => {
    if (!user || !id || tab !== "profile" || profile) return;
    setProfileErr(null);
    api.get<Profile>(`/api/v1/whatsapp/numbers/${id}/profile`).then(setProfile).catch((e) => setProfileErr(e instanceof ApiClientError ? e.message : "Unable to load the profile."));
  }, [user, id, tab, profile]);

  useEffect(() => {
    if (!user || !id || tab !== "links") return;
    const t = setTimeout(() => {
      api.get<{ url: string; svg: string }>(`/api/v1/whatsapp/numbers/${id}/link${message ? `?message=${encodeURIComponent(message)}` : ""}`)
        .then(setLink).catch((e) => { setLink(null); setErr(e instanceof ApiClientError ? e.message : "Unable to build the link."); });
    }, 300);
    return () => clearTimeout(t);
  }, [user, id, tab, message]);

  async function saveProfile(e: FormEvent) {
    e.preventDefault();
    if (!profile) return;
    setBusy(true); setErr(null); setNotice(null);
    try {
      setProfile(await api.put<Profile>(`/api/v1/whatsapp/numbers/${id}/profile`, {
        about: profile.about.trim() || undefined, description: profile.description.trim(), address: profile.address.trim(),
        email: profile.email.trim(), websites: profile.websites.map((w) => w.trim()).filter(Boolean), vertical: profile.vertical,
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

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;
  const n = overview?.number;
  const h = overview?.health;
  const q = h?.qualityRating ? QUALITY[h.qualityRating.toUpperCase()] : null;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <p className="mb-2 text-sm"><Link href="/whatsapp-numbers" className="text-slate-600 hover:underline">← All numbers</Link></p>
      <header className="mb-4">
        <h1 className="text-2xl font-semibold text-slate-950">{n ? n.label || n.displayPhoneNumber || "WhatsApp number" : "WhatsApp number"}</h1>
        {n && <p className="text-sm text-slate-500">{n.displayPhoneNumber ?? "Phone number not saved"}{n.isPrimary ? " · Primary" : ""}{n.status !== "ACTIVE" ? " · Disconnected" : ""}</p>}
      </header>
      <div role="tablist" className="mb-4 flex flex-wrap gap-2">
        {([["overview", "Overview"], ["profile", "Profile"], ["links", "Links & QR"], ["settings", "Settings"]] as const).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} type="button" onClick={() => { setTab(k); setErr(null); setNotice(null); }}
            className={`rounded-md px-3 py-1.5 text-sm font-semibold ${tab === k ? "bg-slate-900 text-white" : "border border-slate-300 text-slate-700"}`}>{l}</button>
        ))}
      </div>
      {err && <p role="alert" className="mb-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</p>}
      {notice && <p role="status" className="mb-3 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
      {!overview && !err && <p className="text-sm text-slate-500">Checking this number with WhatsApp…</p>}

      {tab === "overview" && overview && h && (
        <div className="space-y-4">
          {h.status === "unavailable" ? (
            <p className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">{UNAVAILABLE[h.reason ?? ""] ?? "Health isn't available right now."}</p>
          ) : (
            <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <div className="rounded-lg border border-slate-200 bg-white p-3"><dt className="text-xs text-slate-500">Quality</dt><dd><span className={`rounded-full px-2 py-0.5 text-sm font-semibold ${q?.tone ?? "bg-slate-100 text-slate-700"}`}>{q?.label ?? pretty(h.qualityRating)}</span></dd></div>
              <div className="rounded-lg border border-slate-200 bg-white p-3"><dt className="text-xs text-slate-500">Daily limit</dt><dd className="text-sm font-semibold text-slate-900">{limitLabel(h.messagingLimit)}</dd></div>
              <div className="rounded-lg border border-slate-200 bg-white p-3"><dt className="text-xs text-slate-500">Sending</dt><dd className="text-sm font-semibold text-slate-900">{pretty(h.messagingStatus)}</dd></div>
              <div className="rounded-lg border border-slate-200 bg-white p-3"><dt className="text-xs text-slate-500">Display name</dt><dd className="text-sm font-semibold text-slate-900">{pretty(h.nameStatus)}</dd></div>
            </dl>
          )}
          <p className="text-xs text-slate-500">Checked {when(h.checkedAt)} · <button type="button" onClick={() => void loadOverview()} className="font-semibold underline">Check again</button></p>
          <dl className="grid grid-cols-3 gap-3">
            {[["Sent (30 days)", overview.last30Days.sent], ["Failed (30 days)", overview.last30Days.failed], ["Open chats", overview.last30Days.openChats]].map(([l, v]) => (
              <div key={l} className="rounded-lg border border-slate-200 bg-white p-3"><dt className="text-xs text-slate-500">{l}</dt><dd className="text-lg font-semibold text-slate-900">{Number(v).toLocaleString()}</dd></div>
            ))}
          </dl>
          <section className="rounded-lg border border-slate-200 bg-white p-4">
            <h2 className="text-sm font-semibold text-slate-900">Quality and limit changes</h2>
            {overview.events.length === 0 ? <p className="mt-2 text-sm text-slate-500">No changes recorded yet. Changes appear here each time this page checks the number.</p> : (
              <ul className="mt-2 space-y-1.5 text-sm">
                {overview.events.map((e) => (
                  <li key={e.id} className="flex flex-wrap justify-between gap-2">
                    <span>{e.kind === "quality" ? "Quality" : "Daily limit"} was <strong>{eventValue(e.kind, e.previous)}</strong>, now <strong>{eventValue(e.kind, e.current)}</strong></span>
                    <span className="text-xs text-slate-500">{when(e.createdAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {tab === "profile" && (
        profileErr ? <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">{profileErr}</p>
        : !profile ? <p className="text-sm text-slate-500">Loading the profile from WhatsApp…</p> : (
          <form onSubmit={saveProfile} className="max-w-2xl space-y-3 rounded-lg border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">This is what customers see when they open your business in WhatsApp. Saving sends it to WhatsApp straight away.</p>
            <label className="block text-xs font-semibold text-slate-600">About (short line under your name)
              <input value={profile.about} maxLength={139} onChange={(e) => setProfile({ ...profile, about: e.target.value })} className={input} />
            </label>
            <label className="block text-xs font-semibold text-slate-600">Description
              <textarea rows={3} value={profile.description} maxLength={512} onChange={(e) => setProfile({ ...profile, description: e.target.value })} className={input} />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-semibold text-slate-600">Category
                <select value={profile.vertical} onChange={(e) => setProfile({ ...profile, vertical: e.target.value })} className={input}>
                  {VERTICALS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </label>
              <label className="block text-xs font-semibold text-slate-600">Email
                <input type="email" value={profile.email} maxLength={128} onChange={(e) => setProfile({ ...profile, email: e.target.value })} className={input} />
              </label>
              <label className="block text-xs font-semibold text-slate-600 sm:col-span-2">Address
                <input value={profile.address} maxLength={256} onChange={(e) => setProfile({ ...profile, address: e.target.value })} className={input} />
              </label>
              {[0, 1].map((i) => (
                <label key={i} className="block text-xs font-semibold text-slate-600">Website {i + 1}
                  <input type="url" value={profile.websites[i] ?? ""} placeholder="https://" maxLength={256}
                    onChange={(e) => { const w = [...profile.websites]; w[i] = e.target.value; setProfile({ ...profile, websites: w }); }} className={input} />
                </label>
              ))}
            </div>
            <button type="submit" disabled={busy} className="rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Saving…" : "Save profile"}</button>
          </form>
        )
      )}

      {tab === "links" && (
        <div className="grid max-w-3xl gap-4 rounded-lg border border-slate-200 bg-white p-4 sm:grid-cols-[1fr_auto]">
          <div className="space-y-3">
            <label className="block text-xs font-semibold text-slate-600">Message already typed for the customer (optional)
              <input value={message} maxLength={500} onChange={(e) => setMessage(e.target.value)} placeholder="Hi! I'd like to know more" className={input} />
            </label>
            <p className="text-xs text-slate-500">Add a short code like OFFER10 to tell where chats came from.</p>
            {link && (
              <div className="flex flex-wrap items-center gap-2">
                <code className="max-w-full break-all rounded bg-slate-100 px-2 py-1.5 text-sm">{link.url}</code>
                <button type="button" onClick={() => void navigator.clipboard?.writeText(link.url)} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm">Copy</button>
                <a href={link.url} target="_blank" rel="noreferrer" className="rounded-md border border-slate-300 px-3 py-1.5 text-sm">Open</a>
              </div>
            )}
            <p className="text-xs text-slate-500">For saved QR codes and opt-in codes, use <Link href="/qr-codes" className="font-semibold underline">QR codes</Link>.</p>
          </div>
          {link && <div aria-label="QR code" className="h-44 w-44 rounded-md border border-slate-200 bg-white p-2 [&>svg]:h-full [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: link.svg }} />}
        </div>
      )}

      {tab === "settings" && n && (
        <div className="max-w-2xl space-y-4">
          <form onSubmit={(e) => { e.preventDefault(); void patch({ label: label.trim() || null }, "Name saved."); }} className="rounded-lg border border-slate-200 bg-white p-4">
            <label className="block text-xs font-semibold text-slate-600">Name shown to your team
              <input value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Sales line" className={input} />
            </label>
            <button type="submit" disabled={busy} className="mt-3 rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Save name</button>
          </form>
          <section className="rounded-lg border border-slate-200 bg-white p-4 text-sm">
            <h2 className="font-semibold text-slate-900">Connection</h2>
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-slate-700">
              <dt className="text-slate-500">Phone number ID</dt><dd className="break-all">{n.phoneNumberId}</dd>
              <dt className="text-slate-500">WhatsApp account ID</dt><dd className="break-all">{n.wabaId ?? "—"}</dd>
              <dt className="text-slate-500">Added</dt><dd>{when(n.createdAt)}</dd>
            </dl>
          </section>
          <section className="rounded-lg border border-red-200 bg-white p-4 text-sm">
            <h2 className="font-semibold text-slate-900">{n.status === "ACTIVE" ? "Disconnect this number" : "Reconnect this number"}</h2>
            {n.isPrimary ? <p className="mt-1 text-slate-600">This is your primary number. Change the primary number on WhatsApp setup before disconnecting it.</p> : n.status === "ACTIVE" ? (
              <>
                <p className="mt-1 text-slate-600">Chats and history stay. The number stops sending and receiving here until you reconnect it. Export your contacts first if you are moving away.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Link href="/contacts" className="rounded-md border border-slate-300 px-3 py-1.5">Go to contacts export</Link>
                  <button type="button" disabled={busy} onClick={() => window.confirm("Disconnect this number? It stops sending and receiving here.") && void patch({ status: "DISABLED" }, "Number disconnected.")}
                    className="rounded-md bg-red-600 px-3 py-1.5 font-semibold text-white disabled:opacity-50">Disconnect</button>
                </div>
              </>
            ) : (
              <button type="button" disabled={busy} onClick={() => void patch({ status: "ACTIVE" }, "Number reconnected.")} className="mt-3 rounded-md bg-slate-900 px-3 py-1.5 font-semibold text-white disabled:opacity-50">Reconnect</button>
            )}
          </section>
        </div>
      )}
    </DashboardShell>
  );
}
