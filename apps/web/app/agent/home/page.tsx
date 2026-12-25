"use client";

// Agent "My Queue" home. A focused landing for agents: at-a-glance workload
// (open / awaiting-reply / SLA-breached) + the most urgent assigned threads,
// instead of dropping straight into the bare inbox. Reuses the existing
// conversations endpoints — no new API.

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useAuth } from "../../../src/hooks/useAuth";
import { AgentShell } from "../../../src/components/AgentShell";
import { ApiClientError } from "../../../src/lib/api";
import { useScopedPlatformApi } from "../../../src/hooks/useScopedPlatformApi";
import { platformActorUiKey } from "../../../src/lib/platformNavigation";

interface Convo {
  id: string;
  channel?: "WHATSAPP" | "INSTAGRAM" | "FACEBOOK" | "WEBCHAT" | "TELEGRAM";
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
  TELEGRAM: "Telegram",
};
const QUEUE_LIMIT = 100;

export default function AgentHomePage() {
  const auth = useAuth({ required: true, roles: ["AGENT"] });
  if (auth.loading || !auth.user) return null;
  return <AgentHomeWorkspace key={platformActorUiKey(auth.user, auth.access?.permissions)} user={auth.user} signOut={auth.signOut} />;
}

function AgentHomeWorkspace({ user, signOut }: { user: NonNullable<ReturnType<typeof useAuth>["user"]>; signOut: () => void }) {
  const { api, isCurrent, invalidated } = useScopedPlatformApi();
  const [convos, setConvos] = useState<Convo[] | null>(null);
  const [readState, setReadState] = useState<"loading" | "loaded" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setReadState("loading"); setError(null);
    void api.get<Convo[]>(`/api/v1/conversations?assignedToMe=true&limit=${QUEUE_LIMIT}`, { signal: controller.signal })
      .then(data => {
        if (controller.signal.aborted || !isCurrent()) return;
        if (!Array.isArray(data)) throw new Error("Invalid queue response");
        setConvos(data); setReadState("loaded");
      })
      .catch(error => {
        if (controller.signal.aborted || !isCurrent()) return;
        setError(error instanceof ApiClientError ? error.message : "Unable to load your queue."); setReadState("error");
      });
    return () => controller.abort();
  }, [api, isCurrent, revision]);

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

  if (invalidated) return <p role="status" className="p-6">The browser account changed. Reopen My Queue to continue.</p>;

  return (
    <AgentShell user={user} signOut={signOut}>
      <div className="mb-6 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <p className="nx-mono mb-2 text-[9px] font-semibold text-[#0b8560]">Agent command desk</p>
          <h1 className="nx-display text-3xl text-[#17171f]">My Queue</h1>
          <p className="mt-1 text-sm text-[#6c6c78]">
          Hi {user.name.split(" ")[0]} — here&apos;s what needs you.
          </p>
        </div>
        <div className="flex flex-wrap gap-2"><button type="button" disabled={readState === "loading"} onClick={() => setRevision(value => value + 1)} className="nx-workspace-button min-h-10">{readState === "loading" ? "Refreshing…" : "Refresh queue"}</button><Link
          href="/agent/inbox"
          className="w-fit nx-workspace-button nx-workspace-button-primary min-h-10 rounded-xl px-4"
        >
          Open live inbox →
        </Link></div>
      </div>

      <p className="mb-2 text-sm font-semibold text-[var(--nx-text)]">Recent queue counts</p>
      <p className="mb-4 text-xs text-[var(--nx-muted)]">Counts cover only the chats loaded on this page, newest first. The priority list shows up to 12 open chats.</p>
      {readState === "loaded" && convos && convos.length >= QUEUE_LIMIT && <p role="note" className="mb-4 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3 text-sm text-[var(--nx-text)]">Showing the {QUEUE_LIMIT} most recent assigned chats. More chats may be available in Inbox.</p>}
      <div aria-label="Recent queue counts" role="region" aria-busy={readState === "loading"} className="mb-6 grid grid-cols-3 gap-3">
        <Stat label="Open" value={readState === "loaded" ? stats.open : null} tone="slate" />
        <Stat label="Awaiting reply" value={readState === "loaded" ? stats.awaiting : null} tone="amber" />
        <Stat label="SLA breached" value={readState === "loaded" ? stats.breached : null} tone="red" />
      </div>
      {error && <div role="alert" className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-[var(--nx-danger-border)] bg-[var(--nx-danger-surface)] p-4 text-sm text-[var(--nx-danger-text)]"><p>{error}</p><button type="button" onClick={() => setRevision(value => value + 1)} className="nx-workspace-button min-h-10">Retry queue</button></div>}

      <div className="overflow-hidden rounded-[18px] border border-[#e4e4eb] bg-white shadow-[0_1px_2px_rgba(18,18,26,.03)]">
        <div className="flex items-center justify-between border-b border-[#ececf1] px-5 py-4">
          <div>
            <p className="nx-mono text-[8px] font-semibold text-[#8b8b97]">Response priority</p>
            <h2 className="mt-1 text-sm font-bold text-[#17171f]">Priority in loaded conversations</h2>
          </div>
          <Link href="/agent/inbox" className="text-xs font-semibold text-[#5147c3] hover:underline">
            Open inbox →
          </Link>
        </div>
        {readState === "loading" ? (
          <p role="status" className="px-4 py-8 text-center text-sm text-[var(--nx-muted)]">Loading your queue…</p>
        ) : readState === "error" ? (
          <p className="px-4 py-8 text-center text-sm text-[var(--nx-muted)]">Queue details are unavailable. Retry to check your workload.</p>
        ) : urgent.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-slate-400">
            No open chats in the loaded queue.
          </p>
        ) : (
          <ul className="divide-y divide-[#eeeeF3]">
            {urgent.map((c) => {
              const last = c.messages[0];
              const waiting = awaitingReply(c);
              const mins = waitedMinutes(c.lastInboundAt);
              return (
                <li key={c.id}>
                  <Link
                    href={`/agent/inbox?${new URLSearchParams({ conversation: c.id, channel: c.channel ?? "WHATSAPP" })}`}
                    className="flex items-center gap-3 px-5 py-3.5 text-[var(--nx-text)] transition-colors hover:bg-[var(--nx-surface-raised)] focus-visible:bg-[var(--nx-surface-raised)] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--ag-green-strong)]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-semibold text-[var(--nx-text)]">
                          {c.contact.name}
                        </span>
                        {c.channel && c.channel !== "WHATSAPP" && (
                          <span className="shrink-0 rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-semibold text-violet-700">
                            {CHANNEL_LABEL[c.channel] ?? c.channel}
                          </span>
                        )}
                      </div>
                      {last && (
                        <p className="truncate text-xs text-[var(--nx-muted)]">{last.content}</p>
                      )}
                    </div>
                    {c.slaBreachedAt ? (
                      <span className="shrink-0 rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                        SLA breached
                      </span>
                    ) : waiting ? (
                      <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                        waiting {mins < 60 ? `${mins} min` : mins < 1440 ? `${Math.floor(mins / 60)} hr` : `${Math.floor(mins / 1440)} days`}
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
  value: number | null;
  tone: "slate" | "amber" | "red";
}) {
  const cls =
    tone === "red"
      ? "text-red-600"
      : tone === "amber"
        ? "text-amber-600"
        : "text-slate-900";
  return (
    <div className="rounded-[18px] border border-[#e4e4eb] bg-white p-4 shadow-[0_1px_2px_rgba(18,18,26,.03)]">
      <div className={`nx-display text-3xl ${cls}`}>{value ?? "—"}</div>
      <div className="nx-mono mt-1 text-[8px] font-semibold text-[#8b8b97]">{label}</div>
    </div>
  );
}
