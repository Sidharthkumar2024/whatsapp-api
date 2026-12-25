import type { Metadata } from "next";
import Link from "next/link";
import { PublicBrandLockup } from "../src/components/marketing/PublicBrandLockup";

export const metadata: Metadata = { title: "Page not found", robots: { index: false } };

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-8 bg-[var(--nx-canvas)] px-6 py-16 text-center text-[var(--nx-text)]">
      <PublicBrandLockup themed />
      <div className="max-w-md">
        <p className="text-sm font-semibold text-[var(--ag-green-strong)]">404</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">We can&apos;t find that page</h1>
        <p className="mt-3 text-base leading-7 text-[var(--nx-muted)]">The link may be old or mistyped. Your account and messages are not affected.</p>
      </div>
      <div className="flex flex-wrap justify-center gap-3">
        <Link href="/dashboard" className="nx-workspace-button nx-workspace-button-primary max-sm:min-h-11">Open my workspace</Link>
        <Link href="/" className="nx-workspace-button max-sm:min-h-11">Go to home page</Link>
        <Link href="/contact-us" className="nx-workspace-button max-sm:min-h-11">Get help</Link>
      </div>
    </main>
  );
}
