"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { api, API_BASE } from "../../lib/api";

const fields = [
  { name: "name", label: "Your name", type: "text", autoComplete: "name", minLength: 2, maxLength: 80 },
  { name: "company", label: "Company", type: "text", autoComplete: "organization", minLength: 2, maxLength: 120 },
  { name: "email", label: "Work email", type: "email", autoComplete: "email", maxLength: 160 },
] as const;

const endpoint = "/api/v1/public/partner-applications";
const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 });

type Tier = { code: string; name: string; feePaise: number; termMonths: number };

export function PartnerRegistrationForm({ mode, requestedTierCode }: { mode: "reseller" | "white-label"; requestedTierCode?: string }) {
  const whiteLabel = mode === "white-label";
  const accountName = whiteLabel ? "White-label" : "reseller";
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const [received, setReceived] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tiers, setTiers] = useState<Tier[] | null>(null);
  const [tierError, setTierError] = useState(false);
  const [tierReload, setTierReload] = useState(0);
  const [tierCode, setTierCode] = useState(requestedTierCode ?? "");
  const selectedTier = tiers?.find((tier) => tier.code === tierCode) ?? tiers?.[0];

  useEffect(() => {
    if (!whiteLabel) return;
    const controller = new AbortController();
    void api.get<{ tiers: Tier[] }>(`${endpoint}/white-label-tiers`, {
      auth: false,
      signal: controller.signal,
    }).then((catalog) => {
      if (!controller.signal.aborted) setTiers(catalog.tiers);
    }).catch(() => {
      if (!controller.signal.aborted) setTierError(true);
    });
    return () => controller.abort();
  }, [tierReload, whiteLabel]);

  async function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || (whiteLabel && !selectedTier)) return;
    submitting.current = true;
    const form = new FormData(event.currentTarget);
    const data = Object.fromEntries(fields.map(({ name }) => [name, String(form.get(name) ?? "").trim()]));
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`${API_BASE}${endpoint}/register-${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(whiteLabel ? { ...data, tierCode: selectedTier?.code } : data),
      });
      if (response.status === 429) throw new Error("Too many attempts. Try again later.");
      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.data?.received) {
        throw new Error(body?.error?.message ?? "Could not start registration. Try again.");
      }
      setReceived(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start registration. Try again.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  if (received) {
    return (
      <div role="status" className="self-start rounded-3xl border border-[#cfe3d6] bg-[#f2faf5] p-6 sm:p-8">
        <h2 className="text-xl font-semibold text-[#285b48]">Check your work email</h2>
        <p className="mt-3 text-sm leading-6 text-[#3f5f52]">
          If this address is eligible, you’ll receive a one-time link to set your password and activate your {accountName} account.
        </p>
      </div>
    );
  }

  return (
    <form aria-label={whiteLabel ? "White-label registration" : "Reseller registration"} onSubmit={register} className="space-y-4 self-start rounded-3xl border border-[#e4e4eb] bg-white p-5 sm:p-8">
      {whiteLabel && (
        <div>
          <label className="block text-sm font-semibold text-[#2b2b35]">
            White-label plan
            <select aria-describedby="white-label-tier-details" className="mt-1.5 block min-h-11 w-full rounded-xl border border-[#dedbea] px-3 py-2 font-normal focus:border-[#5147c3] focus:outline-none focus:ring-2 focus:ring-[#5147c3]/20"
              value={selectedTier?.code ?? ""} onChange={(event) => setTierCode(event.target.value)} disabled={!selectedTier}>
              {!selectedTier && <option value="">{tierError ? "Plans unavailable" : tiers ? "No active plans" : "Loading plans…"}</option>}
              {tiers?.map((tier) => <option key={tier.code} value={tier.code}>{tier.name}</option>)}
            </select>
          </label>
          <p id="white-label-tier-details" className="mt-2 text-sm leading-6 text-[#526053]">
            {selectedTier
              ? `${currency.format(selectedTier.feePaise / 100)} per ${selectedTier.termMonths} months. Pay from your partner wallet after registration.`
              : tiers ? "Try again when a paid White-label tier is available." : ""}
          </p>
          {tierError && <button type="button" className="min-h-11 text-sm font-semibold text-[#34571b] underline" onClick={() => { setTierError(false); setTierReload((value) => value + 1); }}>Retry loading plans</button>}
        </div>
      )}
      {fields.map(({ name, label, ...input }) => (
        <label key={name} className="block text-sm font-semibold text-[#2b2b35]">
          {label}
          <input {...input} name={name} required className="mt-1.5 block min-h-11 w-full rounded-xl border border-[#dedbea] px-3 py-2 font-normal focus:border-[#5147c3] focus:outline-none focus:ring-2 focus:ring-[#5147c3]/20" />
        </label>
      ))}
      {error && <p role="alert" className="rounded-xl bg-[#fdf0f0] px-3 py-2 text-sm text-[#9b2c2c]">{error}</p>}
      <button type="submit" disabled={busy || (whiteLabel && !selectedTier)} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#34571b] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#274313] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34571b] disabled:opacity-60">
        {busy ? "Creating account…" : "Create account"} <ArrowRight aria-hidden="true" size={16} />
      </button>
      {!whiteLabel && (
        <p className="text-sm leading-6 text-[#526053]">
          Prefer to talk to our team? <Link href="/partners?tier=RESELLER#apply" className="font-semibold text-[#34571b] underline underline-offset-4">Request reseller access</Link>
        </p>
      )}
    </form>
  );
}
