"use client";

// CRM pages look the same for everyone; agents get the agent portal around them.
import type { ComponentProps } from "react";
import { AgentShell } from "../AgentShell";
import { DashboardShell } from "../DashboardShell";

export function CrmShell({ user, features, signOut, children }: Pick<ComponentProps<typeof DashboardShell>, "user" | "features" | "signOut" | "children">) {
  return user.role === "AGENT"
    ? <AgentShell user={user} features={features} signOut={signOut}>{children}</AgentShell>
    : <DashboardShell user={user} features={features} signOut={signOut}>{children}</DashboardShell>;
}
