"use client";

import Link from "next/link";
import type { CommerceStarter, CommerceStarterProvider } from "@nexaflow/shared";
import { CommerceStarterPack } from "./CommerceStarterPack";

const variants: { provider: CommerceStarterProvider; title: string; description: string; href: string }[] = [
  { provider: "chairmanage_salon", title: "Chair Manage Salon", description: "Service enquiries, booking requests, appointment notices and paid-receipt drafts.", href: "https://chairmanage.com/salon" },
  { provider: "chairmanage_restaurant", title: "Chair Manage Restaurant & Café", description: "Menu and order enquiries, reservation requests and paid-bill receipt drafts.", href: "https://chairmanage.com/restaurant" },
];

export function ChairManagePacks({ kinds }: { kinds: CommerceStarter["kind"][] }) {
  return <section aria-labelledby="chairmanage-heading" className="mb-6 space-y-3">
    <div><h2 id="chairmanage-heading" className="text-lg font-semibold text-[var(--nx-text)]">Chair Manage</h2>
      <p className="mt-1 text-sm text-[var(--nx-muted)]">Connect the right business workspace, then choose the drafts you need.</p></div>
    <div className="grid items-start gap-4 lg:grid-cols-2">{variants.map(variant => <article key={variant.provider} className="nx-surface min-w-0 rounded-2xl border border-[var(--nx-border)] p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold text-[var(--nx-text)]">{variant.title}</h3>
        <span className="rounded-full border border-[var(--nx-border)] px-2.5 py-1 text-xs font-medium text-[var(--nx-text)]">Setup required</span></div>
      <p className="mt-2 text-sm text-[var(--nx-muted)]">{variant.description}</p>
      <div className="mt-3 flex flex-wrap gap-2"><CommerceStarterPack provider={variant.provider} providerName={variant.title} kinds={kinds} />
        <a href={variant.href} target="_blank" rel="noopener noreferrer" className="nx-workspace-button min-h-10">Open Chair Manage</a></div>
      <details className="mt-3 border-t border-[var(--nx-border)] pt-1"><summary className="flex min-h-11 cursor-pointer items-center font-medium text-[var(--nx-text)]">Connection and activation steps</summary>
        <ol className="list-decimal space-y-2 pl-5 text-sm text-[var(--nx-muted)]">
          <li>In <Link href="/developer" className="text-[var(--nx-text)] underline underline-offset-2">Developer</Link>, create an API key for the verified primary WhatsApp number. Copy the key once and its number ID.</li>
          <li>In the correct Chair Manage business and outlet, open Apps → Nexadly official connection. Paste the key and number ID, then Save and Check. A successful check confirms number access.</li>
          <li>Import your starter drafts here. Review and submit templates to Meta. Map the approved template IDs in Chair Manage before enabling its supported alert or receipt worker.</li>
          <li>Record each recipient’s WhatsApp consent in both systems. Configure the signed callback subscription when delivery reports or retention replies are needed.</li>
        </ol>
        <p className="mt-3 text-sm text-[var(--nx-muted)]">Templates and forms remain drafts; chatbots stay off. Requests do not create bookings, reserve tables or confirm payments. Meta decides template approval and form publishing.</p>
        <Link href="/api-docs" className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-[var(--nx-text)] underline underline-offset-2">API and webhook reference</Link>
      </details>
    </article>)}</div>
    <p className="text-sm text-[var(--nx-muted)]">AI voice calling: Coming soon. It is separate from human WhatsApp Calling and is not activated by installing a starter pack.</p>
  </section>;
}
