"use client";

import type { ReactNode } from "react";
import { useAuth } from "../hooks/useAuth";
import { AppShell } from "./AppShell";
import { WorkspaceIdentity, workspaceIdentity } from "./WorkspaceIdentity";
import { PageLoadingIndicator } from "./PageLoadingIndicator";

// The root layout survives same-origin navigation. Each page still applies
// its own role and access checks while the shared navigation remains mounted.
export default function WorkspaceFrame({ children }: { children: ReactNode }) {
  const { user, loading, features, products, signOut } = useAuth({ required: true });
  if (loading || !user) return <PageLoadingIndicator />;
  if (user.role !== "BUSINESS_ADMIN" && user.role !== "TEAM_LEAD") return <>{children}</>;
  const identity = workspaceIdentity(user);
  return (
    <AppShell key={identity} user={user} features={features} products={products} signOut={signOut}>
      <WorkspaceIdentity.Provider value={identity}>{children}</WorkspaceIdentity.Provider>
    </AppShell>
  );
}
