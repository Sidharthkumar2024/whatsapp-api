"use client";

import { Suspense, useEffect, useState } from "react";
import { PortalLoading } from "../../src/components/PortalLoading";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { platformWebHost, type AuthUserPublic } from "@nexaflow/shared";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { AgentShell } from "../../src/components/AgentShell";
import { WhatsAppInbox, type InboxChannelFilter, type InboxNumberOption } from "../../src/components/WhatsAppInbox";
import { readInboxDefaultNumber } from "../../src/lib/inboxDefaultNumber";
import { api } from "../../src/lib/api";
import { navigatePlatform, platformAppHref } from "../../src/lib/platformOrigins";
import { enabledChannels } from "../../src/lib/channelAvailability";

function InboxConversationView({ user, agentPortal, features }: { user: AuthUserPublic; agentPortal: boolean; features: Record<string, boolean> | null }) {
  const params = useSearchParams();
  const router = useRouter();
  const scopeKey = `${user.tenantId ?? ""}:${user.id}`;
  const [channelAccess, setChannelAccess] = useState<{ key: string; history: Record<string, boolean>; sending: Record<string, boolean>; discovery?: { calls?: boolean } } | null>(null);
  const [channelError, setChannelError] = useState("");
  const [channelAttempt, setChannelAttempt] = useState(0);
  const currentAccess = channelAccess?.key === scopeKey ? channelAccess : null;
  const knownChannels = ["WHATSAPP", "INSTAGRAM", "FACEBOOK", "WEBCHAT", "TELEGRAM"] as const;
  const availableChannels = currentAccess ? knownChannels.filter(channel => currentAccess.history[channel]) : enabledChannels(features);
  const sendingChannels = currentAccess ? knownChannels.filter(channel => currentAccess.sending[channel]) : enabledChannels(features);
  useEffect(() => {
    const controller = new AbortController();
    setChannelError("");
    void api.get<{ history: Record<string, boolean>; sending: Record<string, boolean>; discovery?: { calls?: boolean } }>("/api/v1/conversations/channels", { signal: controller.signal })
      .then(access => { if (!controller.signal.aborted) setChannelAccess({ key: scopeKey, ...access }); })
      .catch(() => { if (!controller.signal.aborted) setChannelError("Could not check access to saved conversations. Retry to load channels removed from your plan."); });
    return () => controller.abort();
  }, [scopeKey, features, channelAttempt]);
  const canChooseNumber = user.role === "BUSINESS_ADMIN" && availableChannels.includes("WHATSAPP");
  const tenantId = user.tenantId;
  const explicitNumber = params?.get("number");
  const requestedChannel = params?.get("channel");
  const channel: InboxChannelFilter = requestedChannel === "WHATSAPP" || requestedChannel === "INSTAGRAM" || requestedChannel === "FACEBOOK" || requestedChannel === "WEBCHAT" || requestedChannel === "TELEGRAM" ? requestedChannel : "ALL";
  const [defaultNumber, setDefaultNumber] = useState<string | null>(null);
  const [loadedNumbers, setLoadedNumbers] = useState<{ tenantId: string; items: InboxNumberOption[] } | null>(null);
  const numberOptions = loadedNumbers?.tenantId === tenantId ? loadedNumbers.items : [];

  const numberId = canChooseNumber && (channel === "ALL" || channel === "WHATSAPP")
    ? explicitNumber ?? (!requestedChannel && numberOptions.some(number => number.id === defaultNumber && number.status === "ACTIVE") ? defaultNumber : null)
    : null;

  useEffect(() => {
    setDefaultNumber(null);
    if (!canChooseNumber || !tenantId) return;
    try { setDefaultNumber(readInboxDefaultNumber(user.id, tenantId)); } catch { /* Storage can be disabled. */ }
  }, [canChooseNumber, tenantId, user.id]);

  useEffect(() => {
    if (!canChooseNumber || !tenantId) return;
    const controller = new AbortController();
    void api.get<InboxNumberOption[]>("/api/v1/whatsapp/numbers", { signal: controller.signal })
      .then((items) => { if (!controller.signal.aborted) setLoadedNumbers({ tenantId, items }); })
      .catch(() => { if (!controller.signal.aborted) setLoadedNumbers(null); });
    return () => controller.abort();
  }, [canChooseNumber, tenantId]);

  function chooseNumber(nextNumberId: string) {
    if (!canChooseNumber || (nextNumberId && !numberOptions.some(({ id }) => id === nextNumberId))) return;
    const query = `?${new URLSearchParams({ number: nextNumberId, ...(nextNumberId ? { channel: "WHATSAPP" } : {}) })}`;
    navigatePlatform(platformAppHref(`/inbox${query}`), router.push);
  }

  function chooseChannel(nextChannel: InboxChannelFilter) {
    const query = new URLSearchParams();
    query.set("channel", nextChannel);
    if (numberId && nextChannel === "WHATSAPP") query.set("number", numberId);
    navigatePlatform(platformAppHref(`${agentPortal ? "/agent/inbox" : "/inbox"}${query.size ? `?${query}` : ""}`), router.push);
  }

  if (!currentAccess && !availableChannels.length && !channelError) return <p role="status" className="p-4 text-sm text-[var(--nx-muted)]">Loading conversation access…</p>;
  if (!availableChannels.length || (channel !== "ALL" && !availableChannels.includes(channel))) return <section className="nx-surface m-4 space-y-3 p-5"><h1 className="font-semibold text-[var(--nx-text)]">Channel unavailable</h1><p role="status" className="text-sm text-[var(--nx-muted)]">{channelError || "This channel is disabled for your account. Existing conversations remain stored."}</p>{channelError && <button type="button" className="nx-workspace-button" onClick={() => setChannelAttempt(value => value + 1)}>Retry</button>}{availableChannels.length > 0 && <button type="button" className="nx-workspace-button min-h-10 px-4" onClick={() => chooseChannel("ALL")}>Open enabled channels</button>}</section>;

  return (
    <WhatsAppInbox
      key={`${numberId || "all-chats"}:${channel}:${availableChannels.join(",")}`}
      user={user}
      agentPortal={agentPortal}
      numberId={numberId || undefined}
      numberOptions={canChooseNumber ? numberOptions : []}
      onNumberChange={chooseNumber}
      channelFilter={channel}
      onChannelChange={chooseChannel}
      availableChannels={availableChannels}
      sendingChannels={sendingChannels}
      callHistoryFilters={currentAccess?.discovery?.calls === true}
    />
  );
}

// WhatsApp-styled inbox: a two-pane chat (conversation list + message thread
// with bubbles) in light and dark themes. The data layer is unchanged —
// WhatsAppInbox reuses useInbox + the existing /conversations endpoints. The
// previous feature-rich card-grid inbox remains in git history.
export default function InboxPage() {
  const pathname = usePathname() ?? "";
  const router = useRouter();
  const agentPortal = pathname.startsWith("/agent");
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: agentPortal ? ["AGENT"] : ["AGENT", "TEAM_LEAD", "BUSINESS_ADMIN"],
  });
  const Shell = agentPortal ? AgentShell : DashboardShell;
  const needsAgentInbox = !agentPortal && user?.role === "AGENT" &&
    typeof window !== "undefined" && platformWebHost(window.location.origin) === "inbox";
  useEffect(() => {
    if (needsAgentInbox) router.replace(`/agent/inbox${window.location.search}`);
  }, [needsAgentInbox, router]);

  if (loading || !user || needsAgentInbox) {
    return <PortalLoading />;
  }

  return (
    <Shell user={user} signOut={signOut} features={features}>
      <Suspense fallback={<p className="p-4 text-sm text-slate-500">Loading chats…</p>}>
        <InboxConversationView user={user} agentPortal={agentPortal} features={features} />
      </Suspense>
    </Shell>
  );
}
