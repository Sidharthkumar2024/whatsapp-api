"use client";

import { Suspense, useEffect } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { platformWebHost, type AuthUserPublic } from "@nexaflow/shared";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { AgentShell } from "../../src/components/AgentShell";
import { WhatsAppInbox } from "../../src/components/WhatsAppInbox";

function InboxConversationView({ user, agentPortal }: { user: AuthUserPublic; agentPortal: boolean }) {
  const params = useSearchParams();
  const numberId = user.role === "BUSINESS_ADMIN" ? params?.get("number") || undefined : undefined;
  return <WhatsAppInbox key={numberId ?? "all-chats"} user={user} agentPortal={agentPortal} numberId={numberId} />;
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
    return <div className="p-10 text-sm text-slate-500">Loading…</div>;
  }

  return (
    <Shell user={user} signOut={signOut} features={features}>
      <Suspense fallback={<p className="p-4 text-sm text-slate-500">Loading chats…</p>}>
        <InboxConversationView user={user} agentPortal={agentPortal} />
      </Suspense>
    </Shell>
  );
}
