"use client";

// Channels overview (T-042). One place to see every inbox channel — WhatsApp,
// Instagram, Facebook Messenger, Web chat — its connection status, and the
// webhook / embed URL needed to wire it up. Read-only aggregation over the
// existing per-channel endpoints; each fetch degrades gracefully so a missing
// endpoint never blanks the page.

import { useEffect, useState } from "react";
import Link from "next/link";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api } from "../../src/lib/api";
import { resolveApiBase } from "../../src/lib/apiBase";

type Status = "connected" | "not_connected" | "available" | "unknown";

interface ChannelCard {
  key: string;
  name: string;
  blurb: string;
  status: Status;
  detail?: string | null;
  webhookUrl?: string | null;
  configureHref?: string;
  configureLabel?: string;
}

const apiBase = resolveApiBase();

function StatusPill({ status }: { status: Status }) {
  const map: Record<Status, { label: string; cls: string }> = {
    connected: { label: "Connected", cls: "bg-emerald-100 text-emerald-700" },
    not_connected: { label: "Not connected", cls: "bg-amber-100 text-amber-700" },
    available: { label: "Ready", cls: "bg-indigo-100 text-indigo-700" },
    unknown: { label: "Unknown", cls: "bg-slate-100 text-slate-600" },
  };
  const m = map[status];
  return (
    <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${m.cls}`}>
      {m.label}
    </span>
  );
}

export default function ChannelsPage() {
  const { user, features, loading, signOut } = useAuth({ required: true });
  const [cards, setCards] = useState<ChannelCard[] | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    async function load() {
      // WhatsApp
      let waStatus: Status = "unknown";
      let waDetail: string | null = null;
      try {
        const cfg = await api.get<{
          phoneNumberId: string | null;
          displayPhoneNumber: string | null;
          hasAccessToken: boolean;
        }>("/api/v1/whatsapp/config");
        waStatus = cfg.hasAccessToken && cfg.phoneNumberId ? "connected" : "not_connected";
        waDetail = cfg.displayPhoneNumber;
      } catch {
        /* leave unknown */
      }

      // Instagram
      let igStatus: Status = "unknown";
      let igDetail: string | null = null;
      try {
        const ig = await api.get<{ connected: boolean; username: string | null }>(
          "/api/v1/instagram/account",
        );
        igStatus = ig.connected ? "connected" : "not_connected";
        igDetail = ig.username ? `@${ig.username}` : null;
      } catch {
        /* leave unknown */
      }

      // Facebook Messenger (reuses a connected FACEBOOK social account)
      let fbStatus: Status = "unknown";
      let fbDetail: string | null = null;
      try {
        const accounts = await api.get<
          Array<{ platform: string; handle: string; status: string }>
        >("/api/v1/social");
        const fb = accounts.find(
          (a) => a.platform === "FACEBOOK" && a.status === "CONNECTED",
        );
        fbStatus = fb ? "connected" : "not_connected";
        fbDetail = fb ? fb.handle : null;
      } catch {
        /* leave unknown */
      }

      const next: ChannelCard[] = [
        {
          key: "whatsapp",
          name: "WhatsApp",
          blurb: "Your primary channel — broadcasts, chatbots, and the team inbox.",
          status: waStatus,
          detail: waDetail,
          configureHref: "/whatsapp-settings",
          configureLabel: "WhatsApp settings",
        },
        {
          key: "instagram",
          name: "Instagram DMs",
          blurb:
            "Instagram direct messages land in the shared inbox. Paste this webhook into your Meta app.",
          status: igStatus,
          detail: igDetail,
          webhookUrl: `${apiBase}/api/v1/instagram/webhook`,
          configureHref: "/instagram",
          configureLabel: "Instagram setup",
        },
        {
          key: "facebook",
          name: "Facebook Messenger",
          blurb:
            "Page messages land in the shared inbox using your connected Facebook page. Paste this webhook into your Meta app.",
          status: fbStatus,
          detail: fbDetail,
          webhookUrl: `${apiBase}/api/v1/facebook/webhook`,
          configureHref: "/social",
          configureLabel: "Connect a page",
        },
        {
          key: "webchat",
          name: "Web chat",
          blurb:
            "A floating chat widget for your website. Visitor messages land in the shared inbox.",
          status: "available",
          configureHref: "/webchat",
          configureLabel: "Get embed code",
        },
      ];
      if (!cancelled) setCards(next);
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [user]);

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(url);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      /* clipboard blocked */
    }
  }

  if (loading || !user) return null;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <div className="mb-6">
        <p className="text-sm font-medium text-indigo-600">Omnichannel</p>
        <h1 className="text-2xl font-semibold text-slate-950">Channels</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Every channel that feeds your shared inbox. Connect a channel, then
          reply to all of them from one place.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {cards === null
          ? Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-40 animate-pulse rounded-lg border border-slate-200 bg-slate-50" />
            ))
          : cards.map((c) => (
              <section
                key={c.key}
                className="flex flex-col rounded-lg border border-slate-200 bg-white p-5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">{c.name}</h2>
                    {c.detail && (
                      <p className="text-xs text-slate-400">{c.detail}</p>
                    )}
                  </div>
                  <StatusPill status={c.status} />
                </div>
                <p className="mt-2 flex-1 text-sm text-slate-600">{c.blurb}</p>

                {c.webhookUrl && (
                  <div className="mt-3">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Webhook URL
                    </div>
                    <div className="mt-1 flex items-center gap-2">
                      <code className="flex-1 truncate rounded bg-slate-50 px-2 py-1 font-mono text-[11px] text-slate-600">
                        {c.webhookUrl}
                      </code>
                      <button
                        onClick={() => void copy(c.webhookUrl!)}
                        className="rounded-md border border-slate-300 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                      >
                        {copied === c.webhookUrl ? "Copied" : "Copy"}
                      </button>
                    </div>
                  </div>
                )}

                {c.configureHref && (
                  <div className="mt-4">
                    <Link
                      href={c.configureHref}
                      className="inline-flex items-center rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700"
                    >
                      {c.configureLabel ?? "Configure"}
                    </Link>
                  </div>
                )}
              </section>
            ))}
      </div>
    </DashboardShell>
  );
}
