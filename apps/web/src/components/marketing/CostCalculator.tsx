"use client";

// Public WhatsApp cost calculator (ADR-089). Rates come from the same table
// the billing engine charges from; nothing here is hard-coded.

import { useEffect, useMemo, useState } from "react";
import { api } from "../../lib/api";
import {
  calculatorCountries,
  estimateMonthlyCost,
  rateFor,
  RATE_CATEGORIES,
  type PublicRateCountry,
  type RateCategory,
} from "../../lib/metaCostCalculator";

const CATEGORY_COPY: Record<RateCategory, { label: string; hint: string }> = {
  MARKETING: { label: "Marketing", hint: "Offers, new arrivals, win-back messages" },
  UTILITY: { label: "Utility", hint: "Order, booking and payment updates you start" },
  AUTHENTICATION: { label: "Authentication", hint: "One-time passwords and login codes" },
  SERVICE: { label: "Service replies", hint: "Your replies within 24 hours of the customer's message" },
};

const STARTING_VOLUMES: Record<RateCategory, string> = { MARKETING: "2000", UTILITY: "1500", AUTHENTICATION: "0", SERVICE: "3000" };

function money(amount: number, currency: string, maxDigits = 2) {
  try {
    return new Intl.NumberFormat("en-IN", { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: maxDigits }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(maxDigits)}`;
  }
}

function regionName(code: string) {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

const pct = (bps: number) => `${(bps / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}%`;

export function CostCalculator() {
  const [card, setCard] = useState<PublicRateCountry[] | null>(null);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [country, setCountry] = useState("");
  const [volumes, setVolumes] = useState<Record<RateCategory, string>>(STARTING_VOLUMES);

  useEffect(() => {
    const controller = new AbortController();
    api.get<{ countries: PublicRateCountry[]; checkedAt: string }>("/api/v1/public/whatsapp-rates", { auth: false, signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return;
        setCard(data.countries);
        setCheckedAt(data.checkedAt);
        const first = data.countries.find((c) => c.countryCode === "IN") ?? data.countries[0];
        if (first) setCountry(first.countryCode);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, []);

  const countries = useMemo(() => calculatorCountries(card ?? [], regionName), [card]);
  const estimate = useMemo(
    () => estimateMonthlyCost(card ?? [], country, Object.fromEntries(RATE_CATEGORIES.map((c) => [c, Number(volumes[c])])) as Record<RateCategory, number>),
    [card, country, volumes],
  );

  if (failed) {
    return (
      <p role="alert" className="rounded-2xl border border-[#f0d9b5] bg-[#fff8ec] p-5 text-sm leading-6 text-[#6b4a12]">
        We couldn&apos;t load the rate card just now. Refresh the page in a moment, or see{" "}
        <a className="font-semibold underline" href="https://developers.facebook.com/docs/whatsapp/pricing" target="_blank" rel="noreferrer">Meta&apos;s pricing page</a>.
      </p>
    );
  }
  if (!card) {
    return <div className="h-72 animate-pulse rounded-[24px] border border-[#e4e4eb] bg-white" aria-busy="true" aria-label="Loading rates" />;
  }
  if (!countries.length) {
    return (
      <div className="rounded-2xl border border-[#e4e4eb] bg-white p-6 text-sm leading-6 text-[#565663]">
        <p className="font-semibold text-[#17171f]">Rates aren&apos;t published here yet.</p>
        <p className="mt-1">
          Until they are, Meta&apos;s own{" "}
          <a className="font-semibold text-[#34571b] underline" href="https://developers.facebook.com/docs/whatsapp/pricing" target="_blank" rel="noreferrer">pricing page</a>{" "}
          lists the charge per message for every country, or <a className="font-semibold text-[#34571b] underline" href="/contact-us">ask us</a> for an estimate.
        </p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]">
      <form className="rounded-[24px] border border-[#e4e4eb] bg-white p-5 sm:p-6" onSubmit={(e) => e.preventDefault()} aria-labelledby="calc-inputs">
        <h2 id="calc-inputs" className="text-lg font-bold text-[#17171f]">Your month on WhatsApp</h2>
        <label className="mt-5 block text-sm font-semibold text-[#3f3f49]">
          Where your customers are
          <select value={country} onChange={(e) => setCountry(e.target.value)} className="mt-1.5 block min-h-11 w-full rounded-xl border border-[#d9d9e2] bg-white px-3 text-sm text-[#17171f]">
            {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
          </select>
        </label>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          {RATE_CATEGORIES.map((category) => (
            <label key={category} className="block text-sm font-semibold text-[#3f3f49]">
              {CATEGORY_COPY[category].label}
              <input
                type="number" inputMode="numeric" min={0} max={100_000_000} step={1}
                value={volumes[category]}
                onChange={(e) => setVolumes((v) => ({ ...v, [category]: e.target.value }))}
                className="mt-1.5 block min-h-11 w-full rounded-xl border border-[#d9d9e2] px-3 text-sm text-[#17171f]"
                aria-describedby={`hint-${category}`}
              />
              <span id={`hint-${category}`} className="mt-1 block text-xs font-normal leading-5 text-[#6c6c78]">{CATEGORY_COPY[category].hint}</span>
            </label>
          ))}
        </div>
        <p className="mt-4 text-xs leading-5 text-[#6c6c78]">Messages per month. Meta charges for each message delivered.</p>
      </form>

      <section aria-labelledby="calc-result" aria-live="polite" className="rounded-[24px] border border-[#dce9cf] bg-[#f6faef] p-5 sm:p-6">
        <h2 id="calc-result" className="text-lg font-bold text-[#17171f]">Estimated WhatsApp charges</h2>
        {estimate.totals.length === 0 ? (
          <p className="mt-4 text-sm text-[#565663]">Enter some messages to see an estimate.</p>
        ) : estimate.totals.map((t) => (
          <p key={t.currency} className="nx-display mt-3 text-4xl text-[#17171f]">
            {money(t.total, t.currency)} <span className="text-base font-semibold text-[#565663]">a month</span>
          </p>
        ))}
        {estimate.lines.length > 0 && (
          <div role="region" aria-label="Message charge breakdown" tabIndex={0} className="mt-5 overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34571b]">
            <table className="w-full min-w-[420px] text-left text-sm">
              <thead className="text-xs font-semibold text-[#565663]">
                <tr>
                  <th scope="col" className="py-2 pr-3">Type</th>
                  <th scope="col" className="py-2 pr-3 text-right">Messages</th>
                  <th scope="col" className="py-2 pr-3 text-right">Per message</th>
                  <th scope="col" className="py-2 text-right">Charges</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#dfe8d5]">
                {estimate.lines.map((l) => (
                  <tr key={l.category}>
                    <td className="py-2 pr-3 font-semibold text-[#17171f]">{CATEGORY_COPY[l.category].label}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{l.messages.toLocaleString("en-IN")}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{l.perMessage === 0 ? "Free" : money(l.perMessage, l.currency, 4)}</td>
                    <td className="py-2 text-right tabular-nums">{money(l.charges, l.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {estimate.totals.map((t) => (
          <dl key={`sum-${t.currency}`} className="mt-4 space-y-1 border-t border-[#dfe8d5] pt-3 text-sm text-[#3f3f49]">
            <div className="flex justify-between"><dt>Message charges</dt><dd className="tabular-nums">{money(t.charges, t.currency)}</dd></div>
            {t.tax > 0 && <div className="flex justify-between"><dt>Tax{(() => { const bps = [...new Set(estimate.lines.filter((l) => l.currency === t.currency && l.tax > 0).map((l) => l.taxBps))]; return bps.length === 1 ? ` (${pct(bps[0])})` : ""; })()}</dt><dd className="tabular-nums">{money(t.tax, t.currency)}</dd></div>}
            {t.fee > 0 && <div className="flex justify-between"><dt>Payment fee</dt><dd className="tabular-nums">{money(t.fee, t.currency)}</dd></div>}
            <div className="flex justify-between font-bold text-[#17171f]"><dt>Total</dt><dd className="tabular-nums">{money(t.total, t.currency)}</dd></div>
          </dl>
        ))}
        {estimate.missing.length > 0 && (
          <p className="mt-4 rounded-xl bg-white/70 p-3 text-xs leading-5 text-[#6b4a12]">
            No published rate for {estimate.missing.map((c) => CATEGORY_COPY[c].label.toLowerCase()).join(", ")} in this country yet, so they aren&apos;t counted.
          </p>
        )}
        <p className="mt-4 text-xs leading-5 text-[#565663]">
          Meta doesn&apos;t charge for utility messages sent while the customer&apos;s 24-hour window is open. This estimate counts every utility
          message, so your real bill can be lower.{checkedAt ? ` Rates as of ${new Date(checkedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}.` : ""}
        </p>
      </section>

      {country && (
        <section aria-labelledby="calc-rates" className="rounded-[24px] border border-[#e4e4eb] bg-white p-5 sm:p-6 lg:col-span-2">
          <h2 id="calc-rates" className="text-base font-bold text-[#17171f]">Per-message rates for {countries.find((c) => c.code === country)?.name ?? country}</h2>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {RATE_CATEGORIES.map((category) => {
              const rate = rateFor(card, country, category);
              return (
                <li key={category} className="rounded-xl border border-[#ececf2] p-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-[#6c6c78]">{CATEGORY_COPY[category].label}</p>
                  <p className="mt-1 text-lg font-bold tabular-nums text-[#17171f]">
                    {!rate ? "Not published" : Number(rate.perMessageMicros) === 0 ? "Free" : money(Number(rate.perMessageMicros) / 1_000_000, rate.currency, 4)}
                  </p>
                  {rate && rate.taxBps > 0 && <p className="text-xs text-[#6c6c78]">+ {pct(rate.taxBps)} tax</p>}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
