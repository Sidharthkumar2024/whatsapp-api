"use client";

import Link from "next/link";
import { ArrowUpRight, MessageSquare, ShoppingCart, Workflow } from "lucide-react";
import type { CommerceStarter } from "@nexaflow/shared";
import { CommerceStarterPack } from "../../dashboard/integrations/CommerceStarterPack";

const button = "nx-workspace-button min-h-11 px-4";

export function ShopifyAutomationShortcuts({ starterKinds, canAutomate, canCommerce }: {
  starterKinds: CommerceStarter["kind"][];
  canAutomate: boolean;
  canCommerce: boolean;
}) {
  return (
    <section aria-labelledby="shopify-automation-heading" className="space-y-4">
      <div>
        <h2 id="shopify-automation-heading" className="text-lg font-semibold text-[var(--nx-text)]">Build your customer journey</h2>
        <p className="mt-1 max-w-3xl text-sm text-[var(--nx-muted)]">Review the message, template, audience and consent before activating an automation. Webhook setup alone does not send a message.</p>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <article className="nx-surface flex min-w-0 flex-col p-4 sm:p-5">
          <Workflow size={20} aria-hidden="true" className="text-[var(--ag-green-strong)]" />
          <h3 className="mt-3 font-semibold text-[var(--nx-text)]">Order updates</h3>
          <p className="mt-2 text-sm leading-6 text-[var(--nx-muted)]">Use order created, paid, fulfilled or payment-failed events in the existing chatbot builder. Imported starters stay as drafts.</p>
          <div className="mt-auto flex flex-wrap gap-2 pt-4">
            {starterKinds.length > 0 && <CommerceStarterPack provider="shopify" providerName="Shopify" kinds={starterKinds} />}
            {canAutomate ? <Link href="/chatbot" className={button}>Open chatbots <ArrowUpRight size={14} aria-hidden="true" /></Link> : <p className="text-sm text-[var(--nx-muted)]">Chatbot access is unavailable for this account.</p>}
          </div>
        </article>
        <article className="nx-surface flex min-w-0 flex-col p-4 sm:p-5">
          <ShoppingCart size={20} aria-hidden="true" className="text-[var(--ag-green-strong)]" />
          <h3 className="mt-3 font-semibold text-[var(--nx-text)]">Recover an abandoned checkout</h3>
          <p className="mt-2 text-sm leading-6 text-[var(--nx-muted)]">Choose an approved marketing template and a positive delay. Shopify must confirm the checkout is still open, with a matching opted-in phone, before a reminder sends.</p>
          <div className="mt-auto pt-4">
            {canAutomate ? <Link href="/auto-reminders?recipe=abandoned-cart" className={button}>Set up checkout reminders <ArrowUpRight size={14} aria-hidden="true" /></Link> : <p className="text-sm text-[var(--nx-muted)]">Automation access is unavailable for this account.</p>}
          </div>
        </article>
        <article className="nx-surface flex min-w-0 flex-col p-4 sm:p-5">
          <MessageSquare size={20} aria-hidden="true" className="text-[var(--ag-green-strong)]" />
          <h3 className="mt-3 font-semibold text-[var(--nx-text)]">Continue in your workspace</h3>
          <p className="mt-2 text-sm leading-6 text-[var(--nx-muted)]">Review saved commerce orders and manage replies in the existing Inbox. Store events are not a measure of delivered WhatsApp messages.</p>
          <div className="mt-auto flex flex-wrap gap-2 pt-4">
            {canCommerce && <Link href="/commerce/orders" className={button}>Commerce orders <ArrowUpRight size={14} aria-hidden="true" /></Link>}
            <Link href="/dashboard/inbox" className={button}>Open Inbox <ArrowUpRight size={14} aria-hidden="true" /></Link>
          </div>
        </article>
      </div>
      <p className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] px-4 py-3 text-sm leading-6 text-[var(--nx-muted)]">Shopify COD-to-prepaid conversion, product upsells and order-triggered review sequences are not available from this hub. Existing workflows remain available in their own modules.</p>
    </section>
  );
}
