"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Check, Send } from "lucide-react";
import { API_BASE } from "../../lib/api";

const TIERS = [
  { code: "REFERRAL", label: "Referral — introduce clients, earn commission" },
  { code: "RESELLER", label: "Reseller — sell and manage client accounts" },
  { code: "FREE_WHITE_LABEL", label: "White-label — your brand, no platform fee" },
  { code: "PAID_WHITE_LABEL", label: "White-label — your brand, free accounts included" },
  { code: "WHITE_LABEL_2_YEAR", label: "White-label — two-year term" },
] as const;

const field =
  "mt-1.5 block min-h-11 w-full rounded-xl border border-[#dedbea] bg-white px-3 py-2 text-sm text-[#17171f] placeholder:text-[#8a8a96] focus:border-[#5147c3] focus:outline-none focus:ring-2 focus:ring-[#5147c3]/20";
const label = "block text-sm font-semibold text-[#2b2b35]";

export function PartnerApplyForm({ selectedTier = "" }: { selectedTier?: (typeof TIERS)[number]["code"] | "" }) {
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);
  const tierSelect = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    if (tierSelect.current) tierSelect.current.value = selectedTier;
  }, [selectedTier]);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (state !== "idle") return;
    setError(null);
    const f = new FormData(e.currentTarget);
    const text = (k: string) => String(f.get(k) ?? "").trim();
    const expected = text("expectedCustomers");
    setState("sending");
    try {
      const res = await fetch(`${API_BASE}/api/v1/public/partner-applications`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: text("name"),
          email: text("email"),
          phone: text("phone"),
          company: text("company"),
          city: text("city") || null,
          website: text("website") || null,
          tierCode: text("tierCode") || null,
          expectedCustomers: expected ? Number(expected) : null,
          message: text("message") || null,
          companyFax: text("companyFax") || undefined,
        }),
      });
      if (res.status === 429) throw new Error("Too many applications from this network. Please try again in an hour.");
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error?.message?.replace(/^Validation failed: /, "") ?? "Could not send your application.");
      setState("sent");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send your application.");
      setState("idle");
    }
  }

  if (state === "sent") {
    return (
      <div role="status" className="rounded-3xl border border-[#cfe3d6] bg-[#f2faf5] p-6 sm:p-8">
        <p className="flex items-center gap-2 text-lg font-bold text-[#285b48]">
          <Check aria-hidden="true" className="h-5 w-5" /> Application received
        </p>
        <p className="mt-2 text-sm leading-6 text-[#3f5f52]">
          We review applications within two working days. Once approved, you&apos;ll get an email with a link to set your password and open your partner portal.
        </p>
      </div>
    );
  }

  return (
    <form aria-label="Partner application" onSubmit={onSubmit} className="rounded-3xl border border-[#e4e4eb] bg-white p-5 shadow-[0_12px_30px_rgba(31,29,73,.05)] sm:p-7">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={label}>Your name<input name="name" required minLength={2} maxLength={80} autoComplete="name" className={field} /></label>
        <label className={label}>Company<input name="company" required minLength={2} maxLength={120} autoComplete="organization" className={field} /></label>
        <label className={label}>Work email<input name="email" type="email" required maxLength={160} autoComplete="email" className={field} /></label>
        <label className={label}>Phone / WhatsApp<input name="phone" type="tel" required pattern="\+?[0-9 \(\)\-]{8,20}" autoComplete="tel" placeholder="+91 98xxx xxxxx" className={field} /></label>
        <label className={label}>City<input name="city" maxLength={80} autoComplete="address-level2" className={field} /></label>
        <label className={label}>Website<input name="website" maxLength={200} inputMode="url" placeholder="https://" className={field} /></label>
        <label className={`${label} sm:col-span-2`}>How do you want to partner?
          <select ref={tierSelect} name="tierCode" defaultValue={selectedTier} className={field}>
            <option value="">Not sure yet</option>
            {TIERS.map((t) => <option key={t.code} value={t.code}>{t.label}</option>)}
          </select>
        </label>
        <label className={label}>Clients you expect in year one<input name="expectedCustomers" type="number" min={0} max={100000} className={field} /></label>
        <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
          <label>Fax<input name="companyFax" tabIndex={-1} autoComplete="off" /></label>
        </div>
        <label className={`${label} sm:col-span-2`}>Anything we should know?
          <textarea name="message" rows={3} maxLength={1000} className={`${field} min-h-24`} placeholder="Industries you serve, branding or custom domain needs…" />
        </label>
      </div>
      {error && <p role="alert" className="mt-4 rounded-xl bg-[#fdf0f0] px-3 py-2 text-sm font-medium text-[#9b2c2c]">{error}</p>}
      <button type="submit" disabled={state === "sending"} className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#34571b] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#274313] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34571b] disabled:opacity-60">
        <Send aria-hidden="true" className="h-4 w-4" /> {state === "sending" ? "Sending…" : "Apply to partner"}
      </button>
      <p className="mt-3 text-xs text-[#6b6b76]">We use these details only to review your application and contact you about it.</p>
    </form>
  );
}
