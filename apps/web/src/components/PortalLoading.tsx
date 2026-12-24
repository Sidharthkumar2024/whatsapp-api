"use client";

import { usePathname } from "next/navigation";
import { useContext } from "react";
import { lastPortalTheme, usePortalAppearance } from "./PortalAppearance";
import { WorkspaceIdentity } from "./WorkspaceIdentity";
import { PageLoadingIndicator } from "./PageLoadingIndicator";

const bar = "rounded-lg bg-[var(--nx-border)] motion-safe:animate-pulse";
const card = "rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)]";

/**
 * Shown while a portal page checks the session. It keeps the portal's outline
 * and theme on screen, so changing tabs never flashes an empty page.
 */
export function PortalLoading({ label = "Loading…" }: { label?: string }) {
  const { dark } = usePortalAppearance();
  const framed = useContext(WorkspaceIdentity) !== null;
  const inbox = (usePathname() ?? "").endsWith("/inbox");
  const content = (
    <div aria-hidden="true" className={framed ? "" : "p-4 sm:p-6"}>
      {inbox ? (
        <div className="grid gap-3 md:grid-cols-[20rem_1fr]">
          <div className="space-y-2">{[0, 1, 2, 3, 4, 5].map((item) => <div key={item} className={`h-16 ${card}`} />)}</div>
          <div className={`hidden min-h-[60vh] md:block ${card}`} />
        </div>
      ) : (
        <div className="space-y-5">
          <div className={`h-7 w-48 ${bar}`} />
          <div className="grid gap-3 sm:grid-cols-3">{[0, 1, 2].map((item) => <div key={item} className={`h-24 ${card}`} />)}</div>
          <div className={`h-72 ${card}`} />
        </div>
      )}
    </div>
  );
  // The shared menu is already on screen: fill only the page area.
  if (framed) return <div data-page-loading aria-busy="true"><span className="sr-only"><PageLoadingIndicator /></span>{content}</div>;
  return (
    <div
      data-portal-loading
      data-portal-appearance={lastPortalTheme() ?? (dark ? "dark" : "light")}
      aria-busy="true"
      className="nx-console flex min-h-dvh bg-[var(--nx-canvas)] text-[var(--nx-text)]"
    >
      <div aria-hidden="true" className="hidden w-64 shrink-0 space-y-3 border-r border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 lg:block">
        <div className={`mb-6 h-8 w-36 ${bar}`} />
        {[0, 1, 2, 3, 4, 5, 6].map((item) => <div key={item} className={`h-8 ${bar} opacity-60`} />)}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex h-16 items-center gap-3 border-b border-[var(--nx-border)] bg-[var(--nx-surface)] px-4 text-sm text-[var(--nx-muted)] sm:px-6">
          <PageLoadingIndicator />
          <span>{label}</span>
        </div>
        {content}
      </div>
    </div>
  );
}
