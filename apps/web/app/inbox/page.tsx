"use client";

import { usePathname } from "next/navigation";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { AgentShell } from "../../src/components/AgentShell";
import { WhatsAppInbox } from "../../src/components/WhatsAppInbox";

// WhatsApp-styled inbox: a two-pane chat (conversation list + message thread
// with bubbles) in light and dark themes. The data layer is unchanged —
// WhatsAppInbox reuses useInbox + the existing /conversations endpoints. The
// previous feature-rich card-grid inbox remains in git history.
export default function InboxPage() {
  const pathname = usePathname() ?? "";
  const agentPortal = pathname.startsWith("/agent");
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: agentPortal ? ["AGENT"] : ["AGENT", "TEAM_LEAD", "BUSINESS_ADMIN"],
  });
  const Shell = agentPortal ? AgentShell : DashboardShell;

  if (loading || !user) {
    return <div className="p-10 text-sm text-slate-500">Loading…</div>;
  }

  return (
    <Shell user={user} signOut={signOut} features={features}>
      <WhatsAppInbox user={user} agentPortal={agentPortal} />
    </Shell>
  );
}
