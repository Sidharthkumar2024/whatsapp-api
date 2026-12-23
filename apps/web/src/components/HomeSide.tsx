"use client";

import Link from "next/link";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { ArrowRight, Check, Copy, MessageCircle, MonitorSmartphone, QrCode, Sparkles, Users, Wallet } from "lucide-react";
import { AI_DRAFT_EVENT } from "./AiCommandBar";
import { api } from "../lib/api";

const IDEAS = ["A weekend offer for customers who bought before", "A quick reply for delivery questions", "A chatbot that books appointments"];

/** Home's main box: hands the request to the AI draft panel, which never sends anything itself. */
export function HomeAssistant() {
  const [prompt, setPrompt] = useState("");
  const ready = prompt.trim().length >= 5;
  function submit(event: FormEvent) {
    event.preventDefault();
    if (ready) window.dispatchEvent(new CustomEvent(AI_DRAFT_EVENT, { detail: prompt.trim() }));
  }
  return (
    <section aria-labelledby="home-assistant-heading" className="nx-card p-5 sm:p-7">
      <div className="mx-auto max-w-2xl">
        <h2 id="home-assistant-heading" className="flex items-center gap-2 text-lg font-semibold text-[var(--nx-text)]">
          <Sparkles aria-hidden="true" className="size-5 text-[var(--ag-green-strong)]" /> What should we write today?
        </h2>
        <p className="mt-1 text-sm text-[var(--nx-muted)]">Describe a message, reply or chatbot. You review every draft before it is used.</p>
        <div className="mt-4 grid gap-2">
          {IDEAS.map((idea) => (
            <button key={idea} type="button" onClick={() => setPrompt(idea)}
              className="min-h-11 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] px-4 py-2 text-start text-sm font-medium text-[var(--nx-text)] transition-colors hover:border-[var(--nx-control-selected-border)] hover:bg-[var(--nx-live-soft)]">
              {idea}
            </button>
          ))}
        </div>
        <form onSubmit={submit} className="mt-4 rounded-2xl border border-[var(--nx-control-selected-border)] p-2 focus-within:ring-2 focus-within:ring-[var(--ag-green-strong)]">
          <label htmlFor="home-assistant-input" className="sr-only">What you want written</label>
          <textarea id="home-assistant-input" rows={3} maxLength={1000} value={prompt} onChange={(event) => setPrompt(event.target.value)}
            placeholder="Type what you need, in English or Hinglish"
            className="block w-full resize-none bg-transparent px-3 py-2 text-sm text-[var(--nx-text)] outline-none placeholder:text-[var(--nx-muted)]" />
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <p className="px-2 text-xs text-[var(--nx-muted)]">Uses AI credits. Nothing is sent.</p>
            <button type="submit" disabled={!ready} className="nx-workspace-button nx-workspace-button-primary min-h-10 disabled:opacity-50">Write draft</button>
          </div>
        </form>
      </div>
    </section>
  );
}

export function HomeNumberLink({ label, phone }: { label: string | null; phone: string }) {
  const [copied, setCopied] = useState(false);
  const link = `wa.me/${phone.replace(/\D/g, "")}`;
  async function copy() {
    try {
      await navigator.clipboard.writeText(`https://${link}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* The link stays selectable when the browser blocks copying. */ }
  }
  return (
    <section aria-label="Your WhatsApp link" className="overflow-hidden rounded-2xl border border-[#1d4438] bg-[#12362b] text-white">
      <div className="p-4">
        {label && <p className="text-sm font-medium text-[#c5ddd2]">{label}</p>}
        <p className="text-lg font-semibold tabular-nums">{phone}</p>
      </div>
      <div className="m-3 mt-0 flex items-center gap-2 rounded-xl bg-white p-2 ps-3 text-[#17352b]">
        <span className="min-w-0 flex-1 break-all text-sm">{link}</span>
        <button type="button" onClick={() => void copy()} aria-label={copied ? "Link copied" : "Copy link"} className="grid size-9 shrink-0 place-items-center rounded-lg hover:bg-[#e8f3ed]">
          {copied ? <Check aria-hidden="true" className="size-4" /> : <Copy aria-hidden="true" className="size-4" />}
        </button>
        <Link href="/qr-codes" aria-label="Make a QR code" className="grid size-9 shrink-0 place-items-center rounded-lg hover:bg-[#e8f3ed]"><QrCode aria-hidden="true" className="size-4" /></Link>
      </div>
    </section>
  );
}

export function HomeWalletPlan({ tenantId, children }: { tenantId: string; children?: ReactNode }) {
  const [plan, setPlan] = useState<string | null>(null);
  const [credits, setCredits] = useState<number | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    setPlan(null);
    setCredits(null);
    void api.get<{ currentSubscription?: { plan?: { displayName?: string | null; name?: string } } | null }>("/api/v1/billing", options)
      .then((data) => { if (!controller.signal.aborted) setPlan(data.currentSubscription?.plan?.displayName ?? data.currentSubscription?.plan?.name ?? "No active plan"); })
      .catch(() => undefined);
    void api.get<{ primaryWallet?: { balanceCredits?: number } | null }>("/api/v1/customer/wallets", options)
      .then((data) => { if (!controller.signal.aborted) setCredits(data.primaryWallet?.balanceCredits ?? null); })
      .catch(() => undefined);
    return () => controller.abort();
  }, [tenantId]);
  return (
    <section aria-labelledby="home-wallet-heading" className="nx-card p-4">
      <h2 id="home-wallet-heading" className="font-semibold text-[var(--nx-text)]">Wallet and plan</h2>
      <div className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-[var(--nx-surface-raised)] p-3">
        <div className="min-w-0"><p className="text-xs text-[var(--nx-muted)]">Current plan</p><p className="font-semibold text-[var(--nx-text)]">{plan ?? "—"}</p></div>
        <Link href="/dashboard/billing" className="nx-workspace-button min-h-10">View plans</Link>
      </div>
      <div className="mt-3 flex items-center justify-between gap-3 p-3 pt-0">
        <div className="flex min-w-0 items-center gap-3">
          <Wallet aria-hidden="true" className="size-5 shrink-0 text-[var(--ag-green-strong)]" />
          <div><p className="text-xs text-[var(--nx-muted)]">WhatsApp credits</p><p className="text-lg font-semibold tabular-nums text-[var(--nx-text)]">{credits?.toLocaleString("en-IN") ?? "—"}</p></div>
        </div>
        <Link href="/dashboard/wallet" className="nx-workspace-button nx-workspace-button-primary min-h-10">Add credits</Link>
      </div>
      {children}
    </section>
  );
}

const SHORTCUTS = [
  { href: "/qr-codes", title: "WhatsApp link and QR code", text: "Share one link that opens a chat", icon: MessageCircle },
  { href: "/chat-widgets", title: "Website chat button", text: "Add WhatsApp to your site", icon: MonitorSmartphone },
  { href: "/settings/teams", title: "Invite your team", text: "Answer chats together", icon: Users },
];

export function HomeShortcuts() {
  return (
    <nav aria-label="Quick setup" className="nx-card divide-y divide-[var(--nx-border)] overflow-hidden">
      {SHORTCUTS.map(({ href, title, text, icon: Icon }) => (
        <Link key={href} href={href} className="flex min-h-14 items-center gap-3 px-4 py-3 hover:bg-[var(--nx-live-soft)]">
          <Icon aria-hidden="true" className="size-5 shrink-0 text-[var(--ag-green-strong)]" />
          <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-[var(--nx-text)]">{title}</span><span className="block text-xs text-[var(--nx-muted)]">{text}</span></span>
          <ArrowRight aria-hidden="true" className="size-4 shrink-0 text-[var(--nx-muted)] rtl:rotate-180" />
        </Link>
      ))}
    </nav>
  );
}
