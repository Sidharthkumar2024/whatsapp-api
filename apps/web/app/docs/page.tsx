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
import { publicPageMetadata } from "../../src/lib/publicSeo";

export const metadata = publicPageMetadata("/docs", "Nexa Flow Setup & Developer Documentation", "Learn how to connect WhatsApp, set up your business account, use scoped APIs and signed webhooks, and prepare customer automation in Nexa Flow by Nexadly.");

const workflowGuides = [
  { title: "Connected channels & Inbox", text: "Choose the intended channel, receiving number and team access, then verify a controlled incoming message and reply.", href: "/learn/guide/connected-channels" },
  { title: "Shopify events & catalog import", text: "Check store readiness, explicitly set up supported webhooks and import variants into a selected catalog. Message workflows are activated separately.", href: "/learn/guide/shopify-commerce" },
  { title: "Instagram & Facebook Comment to DM", text: "Choose posts, keyword or AI intent matching and an optional same-account WhatsApp continuation. Review sandbox limits and provider results.", href: "/learn/guide/comment-to-dm" },
];

const quickstart = [
  {
    title: "Create your business account",
    description:
      "Sign up directly or let a permitted partner provision the organization and its first Business Admin.",
    href: customerPortalHref("/signup"),
    label: "Create account",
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
      "Create an API key for your account in Developer. In Webhooks, get a signing secret for outbound events and review delivery logs.",
    href: customerPortalHref("/developer"),
    label: "Developer portal",
    icon: ShieldCheck,
  },
];

const apiExample = `curl --request GET \\
  --url "$NEXAFLOW_API_BASE/api/public/v1/status" \\
  --header "Authorization: Bearer $NEXAFLOW_API_KEY" \\
  --header "Accept: application/json"`;

const webhookExample = `curl --request POST \\
  --url "$NEXAFLOW_API_BASE/api/public/v1/flows/webhook" \\
  --header "Authorization: Bearer $NEXAFLOW_API_KEY" \\
  --header "Content-Type: application/json" \\
  --data '{
    "eventId": "booking-101",
    "contactId": "ckv89xei00001siv2n7bfqwgg",
    "triggerName": "new_booking",
    "vars": { "bookingReference": "101" }
  }'`;

const webhookResults = [
  ["202", "Event accepted and queued. The response contains data.runId and data.duplicate is false."],
  ["200", "The event was already accepted. The response returns the original data.runId and data.duplicate is true."],
  ["400", "The request fields are invalid or the stored context exceeds 16 KiB, including event metadata."],
  ["401", "The API key is missing, invalid, or expired."],
  ["403", "The account is inactive."],
  ["404", "The contact or an active matching flow could not be found in this account."],
  ["409", "The event ID already belongs to another contact for this target, or several active flows share the webhook name."],
  ["429", "A rate limit was reached. Wait the seconds shown in Retry-After or RateLimit-Reset and reuse the same event ID."],
] as const;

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
            From a new account to the first WhatsApp conversation.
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

      <section aria-labelledby="workflow-guides" className="border-t border-[#e4e4eb] bg-[#f7f7fa] px-4 py-14 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-6xl">
          <h2 id="workflow-guides" className="text-3xl font-semibold text-[#17171f]">Set up a real customer workflow.</h2>
          <p className="mt-3 max-w-3xl text-sm leading-7 text-[#63636f]">These guides describe the available controls and the provider checks that follow. A configured connection or local preview does not confirm live delivery.</p>
          <div className="mt-6 grid gap-4 lg:grid-cols-3">{workflowGuides.map(guide => <article key={guide.href} className="flex flex-col rounded-2xl border border-[#e4e4eb] bg-white p-5">
            <h3 className="font-semibold text-[#17171f]">{guide.title}</h3><p className="mt-2 flex-1 text-sm leading-6 text-[#63636f]">{guide.text}</p><Link href={guide.href} className="mt-4 inline-flex min-h-11 items-center gap-2 self-start rounded-lg text-sm font-semibold text-[#166534] focus-visible:outline-2 focus-visible:outline-offset-2">Read the guide<ArrowRight size={15} aria-hidden="true" /></Link>
          </article>)}</div>
          <Link href="/learn" className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-semibold text-[#166534] focus-visible:outline-2 focus-visible:outline-offset-2">Browse all Nexa Flow guides<ArrowRight size={15} aria-hidden="true" /></Link>
        </div>
      </section>

      <section id="api" className="border-y border-[#292934] bg-[#12121a] px-4 py-20 text-white sm:px-6 lg:px-8">
        <div className="mx-auto grid max-w-6xl gap-10 lg:grid-cols-[0.85fr_1.15fr] lg:items-center">
          <div>
            <span className="nx-mono inline-flex items-center gap-2 text-[9px] font-semibold text-[#9b94ff]">
              <KeyRound className="h-4 w-4" /> API quickstart
            </span>
            <h2 className="nx-display mt-4 text-3xl text-white">Authenticate with your API key.</h2>
            <p className="mt-4 text-sm leading-7 text-[#aaaab6]">
              Create a key in <Link href={customerPortalHref("/developer")} className="font-semibold text-[#c7c2ff] underline">Developer</Link>.
              Copy it when it is shown and store it as <code>NEXAFLOW_API_KEY</code> in your integration&apos;s secret store.
              Use the base URL from Developer&apos;s Quick test as <code>NEXAFLOW_API_BASE</code>.
            </p>
            <ul className="mt-6 space-y-3 text-sm text-[#d6d6de]">
              {["Contacts, conversations and leads", "OpenAPI JSON and per-key request logs in Developer", "Authorization bearer or X-NexaFlow-API-Key"].map((item) => (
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

      <section id="incoming-webhook" className="scroll-mt-20 bg-white px-4 py-16 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-6xl">
          <h2 className="nx-display text-3xl text-[#17171f]">Start a flow from an incoming webhook</h2>
          <p className="mt-3 max-w-3xl text-sm leading-7 text-[#63636f]">
            Use a JSON POST from Zapier, Make, n8n, or your backend to queue a flow for an existing contact in your account.
          </p>
          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <div className="min-w-0">
              <ol className="list-decimal space-y-3 pl-5 text-sm leading-6 text-[#63636f]">
                <li>In <Link href={customerPortalHref("/flows")} className="font-semibold text-[#5147c3] underline">Flows</Link>, choose <strong>Incoming webhook</strong>, save a unique webhook name such as <code>new_booking</code>, and activate the flow.</li>
                <li>Use an existing contact&apos;s <code>id</code> from <code>GET /api/public/v1/contacts</code>. Use the exact webhook name or replace <code>triggerName</code> with an active <code>flowId</code>.</li>
                <li>Use a stable <code>eventId</code> from the source system. On retries, keep the event ID, target, and contact ID the same. The original variables are kept while the run exists.</li>
              </ol>
              <p className="mt-4 text-sm leading-6 text-[#63636f]">
                The event ID is scoped to the account and target. Keep the same targeting method on retries. A queued run is picked up by the flow worker.
              </p>
            </div>
            <div className="min-w-0 space-y-3">
              <pre className="nx-scroll overflow-x-auto rounded-[18px] bg-[#191922] p-5 text-xs leading-7 text-[#d7d4ff]">
                <code>{webhookExample}</code>
              </pre>
              <div className="text-xs text-[#63636f]">
                <p className="font-semibold">First accepted response</p>
                <pre className="nx-scroll mt-2 overflow-x-auto rounded-lg bg-[#f7f7fa] p-3 leading-6 text-[#17171f]">
                  <code>{`{
  "success": true,
  "data": {
    "runId": "webhook_7cc6d5ce0033669db097e969546e26b8ee8b5d3f170b32e9c46a93b762ef91e3",
    "duplicate": false
  }
}`}</code>
                </pre>
              </div>
            </div>
          </div>
          <dl className="mt-6 divide-y divide-[#e4e4eb] rounded-[18px] border border-[#e4e4eb] text-sm">
            {webhookResults.map(([status, description]) => (
              <div key={status} className="grid grid-cols-[5.5rem_1fr] gap-3 px-4 py-3">
                <dt className="font-mono font-semibold text-[#5147c3]">{status}</dt>
                <dd className="text-[#63636f]">{description}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section className="bg-[#f7f7fa] px-4 py-20 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-6xl rounded-[22px] border border-[#e4e4eb] bg-white p-7 md:p-9">
          <h2 className="nx-display text-3xl text-[#17171f]">Choose the right portal.</h2>
          <div className="mt-6 grid gap-3 md:grid-cols-3">
            {[
              ["Customer portal", "Inbox, campaigns, templates, automation and settings", customerPortalHref("/login")],
              ["Partner portal", "Customers, wallet, branding, domains and team access", partnerPortalHref("/login")],
              ["Agent portal", "Assigned inbox, tasks, leads and schedule", customerPortalHref("/login")],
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
