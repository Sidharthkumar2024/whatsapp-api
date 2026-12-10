"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";

export function HomeWhatsAppConnect({ scopeKey }: { scopeKey: string }) {
  return <div key={scopeKey} className="w-full space-y-2 sm:w-auto sm:max-w-md">
    <div className="flex flex-wrap gap-2">
      <Link href="/whatsapp-settings#number-setup-options" className="nx-workspace-button nx-workspace-button-primary min-h-10 px-3">
        Connect now<ArrowRight aria-hidden="true" className="size-4 shrink-0 rtl:rotate-180" />
      </Link>
      <Link href="/whatsapp-settings#advanced-whatsapp-heading" className="nx-workspace-button min-h-10 px-3">Other setup options</Link>
    </div>
    <p className="text-xs leading-5 text-[var(--nx-muted)]">Choose a new number, an existing WhatsApp Business app number, or a provider move before opening Meta sign-in.</p>
  </div>;
}
