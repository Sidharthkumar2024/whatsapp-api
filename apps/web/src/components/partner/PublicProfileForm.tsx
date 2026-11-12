"use client";

// Partner → White-label: what customers see on the sign-in, sign-up and
// "service paused" pages of the partner's custom domain.

import { useEffect, useState, type FormEvent } from "react";
import { api, ApiClientError } from "../../lib/api";

interface Profile {
  brandName: string | null; logoDarkUrl: string | null; loginTitle: string | null; loginSubtitle: string | null;
  supportEmail: string | null; supportPhone: string | null; supportWhatsapp: string | null; termsUrl: string | null; privacyUrl: string | null;
}
const FIELDS: Array<{ key: keyof Profile; label: string; type?: string; placeholder?: string }> = [
  { key: "brandName", label: "Brand name", placeholder: "Shown instead of your company name" },
  { key: "logoDarkUrl", label: "Logo for dark backgrounds (URL)", type: "url", placeholder: "https://" },
  { key: "loginTitle", label: "Sign-in heading", placeholder: "Welcome back" },
  { key: "loginSubtitle", label: "Sign-in subheading", placeholder: "Your WhatsApp inbox, campaigns and chatbots" },
  { key: "supportEmail", label: "Support email", type: "email" },
  { key: "supportPhone", label: "Support phone", type: "tel", placeholder: "+91 98xxx xxxxx" },
  { key: "supportWhatsapp", label: "Support WhatsApp", type: "tel", placeholder: "+91 98xxx xxxxx" },
  { key: "termsUrl", label: "Terms of service (URL)", type: "url", placeholder: "https://" },
  { key: "privacyUrl", label: "Privacy policy (URL)", type: "url", placeholder: "https://" },
];
const input = "mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-white placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none";

export function PublicProfileForm() {
  const [form, setForm] = useState<Record<keyof Profile, string> | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    api.get<Profile>("/api/v1/partner/whitelabel/profile")
      .then((p) => setForm(Object.fromEntries(FIELDS.map((f) => [f.key, p[f.key] ?? ""])) as Record<keyof Profile, string>))
      .catch(() => setMsg({ ok: false, text: "Unable to load your sign-in page settings." }));
  }, []);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!form) return;
    setBusy(true); setMsg(null);
    try {
      await api.put("/api/v1/partner/whitelabel/profile", Object.fromEntries(FIELDS.map((f) => [f.key, form[f.key].trim()])));
      setMsg({ ok: true, text: "Saved." });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof ApiClientError ? err.message : "Unable to save." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="public-profile-heading" className="mb-6 rounded-xl border border-slate-800 bg-slate-900/60 p-6 backdrop-blur-md">
      <h2 id="public-profile-heading" className="text-base font-bold text-white">Sign-in page and support contacts</h2>
      <p className="mt-0.5 mb-4 text-xs text-slate-400">
        Shown on your domain&apos;s sign-in and sign-up pages, and on the &ldquo;service paused&rdquo; page if your domain ever sleeps. Leave a field empty to hide it.
      </p>
      {!form ? <p className="text-sm text-slate-400">{msg?.text ?? "Loading…"}</p> : (
        <form onSubmit={save}>
          <div className="grid gap-4 sm:grid-cols-2">
            {FIELDS.map((f) => (
              <label key={f.key} className="block text-xs font-semibold text-slate-400">
                {f.label}
                <input type={f.type ?? "text"} value={form[f.key]} placeholder={f.placeholder}
                  onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} className={input} />
              </label>
            ))}
          </div>
          {msg && <p role={msg.ok ? "status" : "alert"} className={`mt-4 text-xs font-semibold ${msg.ok ? "text-emerald-400" : "text-rose-400"}`}>{msg.text}</p>}
          <button type="submit" disabled={busy} className="mt-4 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-60">
            {busy ? "Saving…" : "Save sign-in page"}
          </button>
        </form>
      )}
    </section>
  );
}
