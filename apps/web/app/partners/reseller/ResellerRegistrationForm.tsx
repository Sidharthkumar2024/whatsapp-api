"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { API_BASE } from "../../../src/lib/api";

const fields = [
  { name: "name", label: "Your name", type: "text", autoComplete: "name", minLength: 2, maxLength: 80 },
  { name: "company", label: "Company", type: "text", autoComplete: "organization", minLength: 2, maxLength: 120 },
  { name: "email", label: "Work email", type: "email", autoComplete: "email", maxLength: 160 },
] as const;

export function ResellerRegistrationForm() {
  const [busy, setBusy] = useState(false);
  const [received, setReceived] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const data = Object.fromEntries(fields.map(({ name }) => [name, String(form.get(name) ?? "").trim()]));
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`${API_BASE}/api/v1/public/partner-applications/register-reseller`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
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
      setBusy(false);
    }
  }

  if (received) {
    return (
      <div role="status" className="self-start rounded-3xl border border-[#cfe3d6] bg-[#f2faf5] p-6 sm:p-8">
        <h2 className="text-xl font-semibold text-[#285b48]">Check your work email</h2>
        <p className="mt-3 text-sm leading-6 text-[#3f5f52]">
          If this address is eligible, you’ll receive a one-time link to set your password and activate your reseller account.
        </p>
      </div>
    );
  }

  return (
    <form aria-label="Reseller registration" onSubmit={register} className="space-y-4 self-start rounded-3xl border border-[#e4e4eb] bg-white p-5 sm:p-8">
      {fields.map(({ name, label, ...input }) => (
        <label key={name} className="block text-sm font-semibold text-[#2b2b35]">
          {label}
          <input {...input} name={name} required className="mt-1.5 block min-h-11 w-full rounded-xl border border-[#dedbea] px-3 py-2 font-normal focus:border-[#5147c3] focus:outline-none focus:ring-2 focus:ring-[#5147c3]/20" />
        </label>
      ))}
      {error && <p role="alert" className="rounded-xl bg-[#fdf0f0] px-3 py-2 text-sm text-[#9b2c2c]">{error}</p>}
      <button type="submit" disabled={busy} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#34571b] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#274313] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34571b] disabled:opacity-60">
        {busy ? "Creating account…" : "Create account"} <ArrowRight aria-hidden="true" size={16} />
      </button>
      <p className="text-sm leading-6 text-[#526053]">
        Prefer to talk to our team? <Link href="/partners?tier=RESELLER#apply" className="font-semibold text-[#34571b] underline underline-offset-4">Request reseller access</Link>
      </p>
    </form>
  );
}
