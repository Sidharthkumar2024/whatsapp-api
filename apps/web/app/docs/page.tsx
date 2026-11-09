import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  KeyRound,
  MessageSquare,
  PlugZap,
  ShieldCheck,
} from "lucide-react";
import { MarketingPageShell } from "../../src/components/marketing/MarketingShell";
import { PRODUCT_NAME } from "../../src/lib/brand";
import { customerPortalHref, partnerPortalHref } from "../../src/lib/portalLinks";

const quickstart = [
  {
    title: "Create the business workspace",
    description:
      "Sign up directly or let a permitted partner provision the organization and its first Business Admin.",
    href: customerPortalHref("/signup"),
    label: "Create workspace",
    icon: BookOpen,
  },
  {
    title: "Connect Meta WhatsApp",
    description:
      "Use Embedded Signup to connect the WABA and phone number. Platform Meta credentials remain SuperAdmin-only.",
    href: customerPortalHref("/whatsapp-settings"),
    label: "Open channel setup",
    icon: PlugZap,
  },
  {
    title: "Prepare messaging",
    description:
      "Import opted-in contacts, sync templates from Meta, then send a test reply from the shared inbox.",
    href: customerPortalHref("/onboarding"),
    label: "Open setup wizard",
    icon: MessageSquare,
  },
  {
    title: "Secure the integration",
    description:
      "Create a scoped API key, verify webhook signatures, rotate secrets, and review delivery logs before production.",
    href: customerPortalHref("/developer"),
    label: "Developer workspace",
    icon: ShieldCheck,
  },
];

const apiExample = `curl --request GET \\
  --url https://your-portal.example/api/v1/contacts \\
  --header "Authorization: Bearer YOUR_SCOPED_API_KEY" \\
  --header "Accept: application/json"`;

export default function DocumentationPage() {
  return (
    <MarketingPageShell>
      <section className="relative overflow-hidden border-b border-[#e4e4eb] bg-[#f7f7fa] px-4 py-20 sm:px-6 lg:px-8">
        <div className="nx-grid-bg pointer-events-none absolute inset-0" />
        <div className="relative mx-auto max-w-6xl">
          <span className="nx-mono inline-flex items-center gap-2 rounded-full border border-[#d8d5ff] bg-white px-3 py-2 text-[9px] font-semibold text-[#5449c9]">
            <BookOpen className="h-3.5 w-3.5" /> {PRODUCT_NAME} documentation
          </span>
          <h1 className="nx-display mt-6 max-w-4xl text-5xl leading-[1.02] text-[#17171f] md:text-6xl">
            From a new workspace to the first WhatsApp conversation.
          </h1>
          <p className="mt-5 max-w-3xl text-lg leading-8 text-[#63636f]">
            A practical quickstart for customer onboarding, Meta connection,
            team setup, API access, and production safety.
          </p>
        </div>
      </section>

      <section className="bg-white px-4 py-20 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-6xl">
          <div className="grid gap-4 md:grid-cols-2">
            {quickstart.map((step, index) => (
              <article key={step.title} className="rounded-[18px] border border-[#e4e4eb] bg-white p-6 shadow-[0_1px_2px_rgba(18,18,26,.03)]">
                <div className="flex items-center justify-between">
                  <span className="grid h-11 w-11 place-items-center rounded-xl bg-[#eeedff] text-[#5147c3]">
                    <step.icon className="h-5 w-5" />
                  </span>
                  <span className="nx-mono text-[9px] font-semibold text-[#9696a3]">Step {index + 1}</span>
                </div>
                <h2 className="mt-5 text-lg font-bold text-[#17171f]">{step.title}</h2>
                <p className="mt-2 text-sm leading-6 text-[#6c6c78]">{step.description}</p>
                <Link href={step.href} className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-[#5147c3]">
                  {step.label} <ArrowRight className="h-4 w-4" />
                </Link>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section id="api" className="border-y border-[#292934] bg-[#12121a] px-4 py-20 text-white sm:px-6 lg:px-8">
        <div className="mx-auto grid max-w-6xl gap-10 lg:grid-cols-[0.85fr_1.15fr] lg:items-center">
          <div>
            <span className="nx-mono inline-flex items-center gap-2 text-[9px] font-semibold text-[#9b94ff]">
              <KeyRound className="h-4 w-4" /> API quickstart
            </span>
            <h2 className="nx-display mt-4 text-3xl text-white">Use scoped keys, never shared passwords.</h2>
            <p className="mt-4 text-sm leading-7 text-[#aaaab6]">
              API keys are tenant-scoped, reveal once, rotatable and auditable.
              The authenticated Developer page also provides the current OpenAPI
              3.0 contract and webhook delivery logs.
            </p>
            <ul className="mt-6 space-y-3 text-sm text-[#d6d6de]">
              {["Contacts, campaigns, conversations and leads", "Signed webhook delivery with retries", "Rate limits and mutation audit trails"].map((item) => (
                <li key={item} className="flex items-center gap-3">
                  <CheckCircle2 className="h-4 w-4 text-[#55d6a3]" /> {item}
                </li>
              ))}
            </ul>
          </div>
          <pre className="nx-scroll overflow-x-auto rounded-[18px] border border-white/10 bg-[#191922] p-5 text-xs leading-7 text-[#d7d4ff] shadow-2xl">
            <code>{apiExample}</code>
          </pre>
        </div>
      </section>

      <section className="bg-[#f7f7fa] px-4 py-20 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-6xl rounded-[22px] border border-[#e4e4eb] bg-white p-7 md:p-9">
          <h2 className="nx-display text-3xl text-[#17171f]">Choose the right portal.</h2>
          <div className="mt-6 grid gap-3 md:grid-cols-3">
            {[
              ["Customer workspace", "Inbox, campaigns, templates, automation and settings", customerPortalHref("/login")],
              ["Partner workspace", "Customers, wallet, branding, domains and team access", partnerPortalHref("/login")],
              ["Agent workspace", "Assigned inbox, tasks, leads and schedule", customerPortalHref("/login")],
            ].map(([title, description, href]) => (
              <Link key={title} href={href} className="rounded-xl border border-[#e4e4eb] bg-[#fbfbfd] p-4 hover:border-[#bdb9f2] hover:bg-white">
                <div className="font-bold text-[#17171f]">{title}</div>
                <div className="mt-2 text-xs leading-5 text-[#6c6c78]">{description}</div>
              </Link>
            ))}
          </div>
        </div>
      </section>
    </MarketingPageShell>
  );
}
