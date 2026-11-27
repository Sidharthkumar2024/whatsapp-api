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
const input = "nx-input mt-1 min-h-10";

export function PublicProfileForm({ brandName, onSave }: {
  brandName: string | null | undefined;
  onSave: (brandName: string | null) => void;
}) {
  const [form, setForm] = useState<Record<keyof Profile, string> | null>(null);
  const [brandNameDraft, setBrandNameDraft] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function load() {
    setMsg(null);
    try {
      const profile = await api.get<Profile>("/api/v1/partner/whitelabel/profile");
      setForm(Object.fromEntries(FIELDS.map((field) => [field.key, profile[field.key] ?? ""])) as Record<keyof Profile, string>);
    } catch {
      setMsg({ ok: false, text: "Unable to load your sign-in page settings." });
    }
  }

  useEffect(() => { void load(); }, []);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!form || busy) return;
    setBusy(true); setMsg(null);
    try {
      const fields = FIELDS.filter((field) => field.key !== "brandName").map((field) => [field.key, form[field.key].trim()]);
      const profile = await api.put<Profile>("/api/v1/partner/whitelabel/profile", {
        ...Object.fromEntries(fields),
        ...(brandNameDraft === undefined ? {} : { brandName: brandNameDraft.trim() }),
      });
      onSave(profile.brandName);
      setForm((current) => current && { ...current, brandName: profile.brandName ?? "" });
      setBrandNameDraft(undefined);
      setMsg({ ok: true, text: "Saved." });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof ApiClientError ? err.message : "Unable to save." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="public-profile-heading" className="nx-surface mb-6 p-4 sm:p-6">
      <h2 id="public-profile-heading" className="text-base font-semibold text-slate-900">Sign-in page and support contacts</h2>
      <p className="mt-0.5 mb-4 text-xs text-slate-400">
        Shown on your domain&apos;s sign-in and sign-up pages, and on the &ldquo;service paused&rdquo; page if your domain ever sleeps. Leave a field empty to hide it.
      </p>
      {!form ? msg ? (
        <>
          <p role="alert" className="text-sm text-rose-700">{msg.text}</p>
          <button type="button" onClick={() => void load()} className="nx-button nx-button-secondary nx-header-action mt-2">Retry loading sign-in settings</button>
        </>
      ) : <p role="status" className="text-sm text-slate-500">Loading sign-in settings…</p> : (
        <form onSubmit={save}>
          <div className="grid gap-4 sm:grid-cols-2">
            {FIELDS.map((f) => (
              <label key={f.key} className="block text-xs font-semibold text-slate-400">
                {f.label}
                <input type={f.type ?? "text"} value={f.key === "brandName" ? brandNameDraft ?? (brandName === undefined ? form.brandName : brandName ?? "") : form[f.key]} placeholder={f.placeholder}
                  onChange={(e) => f.key === "brandName" ? setBrandNameDraft(e.target.value) : setForm({ ...form, [f.key]: e.target.value })} className={input} />
              </label>
            ))}
          </div>
          {msg && <p role={msg.ok ? "status" : "alert"} className={`mt-4 text-xs font-semibold ${msg.ok ? "text-emerald-700" : "text-rose-700"}`}>{msg.text}</p>}
          <button type="submit" disabled={busy} className="nx-workspace-button nx-workspace-button-primary mt-4 min-h-10 px-4 font-semibold">
            {busy ? "Saving…" : "Save sign-in page"}
          </button>
        </form>
      )}
    </section>
  );
}
