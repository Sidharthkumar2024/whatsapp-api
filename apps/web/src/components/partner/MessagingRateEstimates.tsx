"use client";

import { useEffect, useState } from "react";
import { Bell, Megaphone } from "lucide-react";
import { api } from "../../lib/api";
import { calculatorCountries, rateFor, type PublicRate, type PublicRateCountry } from "../../lib/metaCostCalculator";

const categories = [
  { key: "MARKETING", label: "Marketing", description: "Promotions, offers and campaigns", icon: Megaphone },
  { key: "UTILITY", label: "Utility", description: "Order updates, alerts and reminders", icon: Bell },
] as const;

function regionName(code: string) {
  try { return new Intl.DisplayNames(["en-IN"], { type: "region" }).of(code) ?? code; }
  catch { return code; }
}

function formatRate(rate: PublicRate | null) {
  if (!rate || !/^\d+$/.test(rate.perMessageMicros)) return null;
  try {
    return new Intl.NumberFormat("en-IN", { style: "currency", currency: rate.currency, maximumFractionDigits: 6 })
      .format(Number(rate.perMessageMicros) / 1_000_000);
  } catch { return null; }
}

export function MessagingRateEstimates() {
  const [rates, setRates] = useState<PublicRateCountry[] | null>(null);
  const [country, setCountry] = useState("");
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void api.get<{ countries: PublicRateCountry[] }>("/api/v1/public/whatsapp-rates", { auth: false, signal: controller.signal })
      .then(({ countries }) => {
        if (controller.signal.aborted) return;
        if (!Array.isArray(countries)) {
          setUnavailable(true);
          return;
        }
        setRates(countries);
        setCountry((countries.find(row => row.countryCode === "IN") ?? countries[0])?.countryCode ?? "");
      })
      .catch(() => { if (!controller.signal.aborted) setUnavailable(true); });
    return () => controller.abort();
  }, []);

  const countries = calculatorCountries(rates ?? [], regionName);
  const pending = !rates && !unavailable;

  return (
    <section aria-labelledby="partner-message-rates" aria-busy={pending} className="nx-surface mb-6 p-4 sm:p-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h2 id="partner-message-rates" className="text-lg font-semibold text-[var(--nx-text)]">WhatsApp message estimates</h2>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">Published Meta rate estimates per template, before taxes and payment fees.</p>
        </div>
        {countries.length > 0 && (
          <label className="flex w-full flex-col gap-1 text-xs font-medium text-[var(--nx-text)] sm:w-52">
            Recipient country
            <select value={country} onChange={(event) => setCountry(event.target.value)} className="nx-workspace-field min-h-11 w-full text-sm">
              {countries.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
            </select>
          </label>
        )}
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {categories.map(({ key, label, description, icon: Icon }) => {
          const price = formatRate(rateFor(rates ?? [], country, key));
          return (
            <div key={key} className="flex min-w-0 flex-wrap items-center gap-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] px-3.5 py-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]">
                <Icon aria-hidden="true" className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-semibold text-[var(--nx-text)]">{label}</h3>
                <p className="text-xs text-[var(--nx-muted)]">{description}</p>
              </div>
              <p className="text-sm font-semibold text-[var(--nx-text)] tabular-nums">
                {price ?? (pending ? "Loading…" : unavailable ? "Unavailable" : "Not published")}
              </p>
            </div>
          );
        })}
      </div>
    </section>
  );
}
