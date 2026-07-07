"use client";

// Agent "My Queue" home. A focused landing for agents: at-a-glance workload
// (open / awaiting-reply / SLA-breached) + the most urgent assigned threads,
// instead of dropping straight into the bare inbox. Reuses the existing
// conversations endpoints — no new API.

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useAuth } from "../../../src/hooks/useAuth";
import { AgentShell } from "../../../src/components/AgentShell";
import { api } from "../../../src/lib/api";

interface Convo {
  id: string;
  channel?: "WHATSAPP" | "INSTAGRAM" | "FACEBOOK" | "WEBCHAT";
  isActive: boolean;
  lastMessageAt: string | null;
  lastInboundAt: string | null;
  lastOutboundAt: string | null;
  slaBreachedAt: string | null;
  contact: { id: string; name: string; phoneNumber: string };
  messages: Array<{ id: string; content: string; direction: "INBOUND" | "OUTBOUND" }>;
}

function awaitingReply(c: Convo): boolean {
  if (!c.lastInboundAt) return false;
  if (!c.lastOutboundAt) return true;
  return new Date(c.lastInboundAt) > new Date(c.lastOutboundAt);
}

function waitedMinutes(iso: string | null): number {
  if (!iso) return 0;
  return Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
}

const CHANNEL_LABEL: Record<string, string> = {
  INSTAGRAM: "Instagram",
  FACEBOOK: "Facebook",
  WEBCHAT: "Web chat",
  WHATSAPP: "WhatsApp",
};

export default function AgentHomePage() {
  const { user, loading, signOut } = useAuth({ required: true, roles: ["AGENT"] });
  const [convos, setConvos] = useState<Convo[] | null>(null);

  useEffect(() => {
    if (!user) return;
    api
      .get<Convo[]>("/api/v1/conversations?assignedToMe=true&limit=100")
      .then((d) => setConvos(Array.isArray(d) ? d : []))
      .catch(() => setConvos([]));
  }, [user]);

  const stats = useMemo(() => {
    const list = convos ?? [];
    return {
      open: list.filter((c) => c.isActive).length,
      awaiting: list.filter(awaitingReply).length,
      breached: list.filter((c) => c.slaBreachedAt).length,
    };
  }, [convos]);

  // Most-urgent first: SLA-breached, then longest-waiting inbound.
  const urgent = useMemo(() => {
    const list = (convos ?? []).filter((c) => c.isActive);
    return [...list]
      .sort((a, b) => {
        const ab = a.slaBreachedAt ? 1 : 0;
        const bb = b.slaBreachedAt ? 1 : 0;
        if (ab !== bb) return bb - ab;
        return waitedMinutes(b.lastInboundAt) - waitedMinutes(a.lastInboundAt);
      })
      .slice(0, 12);
  }, [convos]);

  if (loading || !user) return null;

  return (
    <AgentShell user={user} signOut={signOut}>
      <div className="mb-5">
        <h1 className="text-xl font-semibold text-slate-900">My Queue</h1>
        <p className="mt-0.5 text-sm text-slate-500">
          Hi {user.name.split(" ")[0]} — here&apos;s what needs you.
        </p>
      </div>

      <div className="mb-6 grid grid-cols-3 gap-3">
        <Stat label="Open" value={stats.open} tone="slate" />
        <Stat label="Awaiting reply" value={stats.awaiting} tone="amber" />
        <Stat label="SLA breached" value={stats.breached} tone="red" />
      </div>

      <div className="rounded-lg border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-900">Most urgent</h2>
          <Link href="/agent/inbox" className="text-xs font-medium text-indigo-600 hover:underline">
            Open inbox →
          </Link>
        </div>
        {convos === null ? (
          <p className="px-4 py-8 text-center text-sm text-slate-400">Loading…</p>
        ) : urgent.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-slate-400">
            You&apos;re all caught up. 🎉
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {urgent.map((c) => {
              const last = c.messages[0];
              const waiting = awaitingReply(c);
              const mins = waitedMinutes(c.lastInboundAt);
              return (
                <li key={c.id}>
                  <Link
                    href="/agent/inbox"
                    className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium text-slate-900">
                          {c.contact.name}
                        </span>
                        {c.channel && c.channel !== "WHATSAPP" && (
                          <span className="shrink-0 rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-semibold text-violet-700">
                            {CHANNEL_LABEL[c.channel] ?? c.channel}
                          </span>
                        )}
                      </div>
                      {last && (
                        <p className="truncate text-xs text-slate-500">{last.content}</p>
                      )}
                    </div>
                    {c.slaBreachedAt ? (
                      <span className="shrink-0 rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                        SLA breached
                      </span>
                    ) : waiting ? (
                      <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                        waiting {mins}m
                      </span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </AgentShell>
  );
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: "slate" | "amber" | "red";
}) {
  const cls =
    tone === "red"
      ? "text-red-600"
      : tone === "amber"
        ? "text-amber-600"
        : "text-slate-900";
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <div className={`text-2xl font-semibold ${cls}`}>{value}</div>
      <div className="mt-0.5 text-xs text-slate-500">{label}</div>
    </div>
  );
}
