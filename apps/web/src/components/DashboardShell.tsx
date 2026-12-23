"use client";

import type { ReactNode } from "react";
import type { AuthUserPublic } from "@nexaflow/shared";
import { AppShell } from "./AppShell";
import { PartnerShell } from "./PartnerShell";

export function DashboardShell({
  user,
  features,
  products,
  signOut,
  children,
}: {
  user: AuthUserPublic;
  /** Per-tenant feature flags. Missing key or undefined means feature is on. */
  features?: Record<string, boolean> | null;
  /** Per-customer product access. Missing key or undefined means product is on. */
  products?: Record<string, boolean> | null;
  signOut: () => void;
  children: ReactNode;
}) {
  // A partner keeps one menu on every page, including billing, wallet and support.
  if (user.role === "WHITE_LABEL_ADMIN") {
    return <PartnerShell user={user} signOut={signOut}>{children}</PartnerShell>;
  }
  return (
    <AppShell user={user} features={features} products={products} signOut={signOut}>
      {children}
    </AppShell>
  );
}
