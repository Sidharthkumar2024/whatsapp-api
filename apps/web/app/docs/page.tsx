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

export const metadata = publicPageMetadata("/docs", "Nexadly Setup & Developer Documentation", "Set up WhatsApp, SMS, email, Instagram chatbots and YouTube workflows, with scoped public APIs and signed webhooks in Nexadly.");

const workflowGuides = [
  { title: "Connect WhatsApp Business from Home", text: "Choose Connect now, authorize your own Meta business and number, then finish registration, direct Meta billing and a controlled Inbox check.", href: "/learn/guide/meta-whatsapp-connect" },
  { title: "SMS marketing", text: "Save an enabled customer gateway, reuse text templates, schedule a recipient or segment and interpret unconfirmed gateway results.", href: "/learn/guide/sms-marketing" },
  { title: "Email campaigns & designer", text: "Compose plain text or visual blocks, save reusable templates and campaign snapshots, then explicitly send or schedule with email-only unsubscribe.", href: "/learn/guide/email-marketing" },
  { title: "Instagram DM chatbots", text: "Create an inactive visual draft or bind a published AI agent. Review every saved reply channel and the receiving account’s messaging window.", href: "/learn/guide/instagram-dm-chatbots" },
  { title: "Social Publishing", text: "Choose destination-specific text, photo, video and Reel formats. A saved draft, a schedule and a live provider result are separate.", href: "/learn/guide/social-publishing" },
  { title: "YouTube videos & Shorts", text: "Authorize an owned channel and prepare an MP4 in the video composer. YouTube decides Shorts eligibility; publishing does not enable reply bots.", href: "/learn/guide/youtube-publishing" },
  { title: "YouTube comment chatbot", text: "Review operator activation, exact-channel consent and approved keyword public replies. Preview matching without posting.", href: "/learn/guide/youtube-comment-replies" },
  { title: "YouTube live-chat chatbot", text: "Prepare one owned active broadcast, approved keyword replies, explicit consent and enablement. No stream creation or automatic broadcast switching.", href: "/learn/guide/youtube-live-chat" },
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
      "On Home, click Connect now, authorize the intended WABA and number, then complete registration and customer Meta billing in WhatsApp Settings. Platform secrets remain server-side.",
    href: customerPortalHref("/dashboard"),
    label: "Open Home",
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
            Set up messaging, campaigns and channel automation.
          </h1>
          <p className="mt-5 max-w-3xl text-lg leading-8 text-[#63636f]">
            Find the right workflow for WhatsApp, SMS, email, Instagram and YouTube,
            then review account access, provider setup and actual delivery separately.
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

      <section id="channel-workflows" aria-labelledby="workflow-guides" className="border-t border-[#e4e4eb] bg-[#f7f7fa] px-4 py-14 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-6xl">
          <h2 id="workflow-guides" className="text-3xl font-semibold text-[#17171f]">Set up a real customer workflow.</h2>
          <p className="mt-3 max-w-3xl text-sm leading-7 text-[#63636f]">These guides describe the available controls and the provider checks that follow. A configured connection or local preview does not confirm live delivery.</p>
          <div className="mt-6 grid gap-4 lg:grid-cols-3">{workflowGuides.map(guide => <article key={guide.href} className="flex flex-col rounded-2xl border border-[#e4e4eb] bg-white p-5">
            <h3 className="font-semibold text-[#17171f]">{guide.title}</h3><p className="mt-2 flex-1 text-sm leading-6 text-[#63636f]">{guide.text}</p><Link href={guide.href} className="mt-4 inline-flex min-h-11 items-center gap-2 self-start rounded-lg text-sm font-semibold text-[#166534] focus-visible:outline-2 focus-visible:outline-offset-2">Read the guide<ArrowRight size={15} aria-hidden="true" /></Link>
          </article>)}</div>
          <Link href="/learn" className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-semibold text-[#166534] focus-visible:outline-2 focus-visible:outline-offset-2">Browse all Nexadly guides<ArrowRight size={15} aria-hidden="true" /></Link>
        </div>
      </section>

      <section id="meta-connections" aria-labelledby="meta-connections-heading" className="scroll-mt-20 border-t border-[#e4e4eb] bg-white px-4 py-14 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-6xl">
          <h2 id="meta-connections-heading" className="text-3xl font-semibold text-[#17171f]">Connect the right Meta account.</h2>
          <div className="mt-5 grid gap-4 lg:grid-cols-2">
            <article className="min-w-0 rounded-2xl border border-[#e4e4eb] p-5">
              <h3 className="font-semibold text-[#17171f]">WhatsApp: start on Home</h3>
              <p className="mt-2 text-sm leading-7 text-[#63636f]">In <strong>Connect WhatsApp Business</strong>, choose <strong>Connect now</strong> and authorize the intended Meta business, WABA and phone. Preparing setup or waiting for Meta is not a connected number. Cancellation and errors remain separate from a successful server save.</p>
              <p className="mt-3 text-sm leading-7 text-[#63636f]">After saving, review <strong>WhatsApp Settings → primary connection</strong>. Complete any phone registration/PIN and the customer&apos;s own payment method in WhatsApp Manager. Meta charges the customer directly; Nexadly does not attach a shared credit line. Nexadly software billing is separate. A connection save does not register the phone, add a card or prove live delivery.</p>
              <p className="mt-3 text-sm leading-7 text-[#63636f]">Existing WhatsApp Business app numbers, provider moves and manual recovery retain their separate settings instructions. Check phone health, webhook setup and a controlled incoming message/reply before activating a customer workflow.</p>
              <Link href="/learn/guide/meta-whatsapp-connect" className="mt-3 inline-flex min-h-11 items-center text-sm font-semibold text-[#166534] underline">Read the Home connection guide</Link>
            </article>
            <article className="min-w-0 rounded-2xl border border-[#e4e4eb] p-5">
              <h3 className="font-semibold text-[#17171f]">Publishing and messaging have separate setup</h3>
              <p className="mt-2 text-sm leading-7 text-[#63636f]">Facebook/Instagram <strong>Connect now</strong> in Social Publishing or Connected channels opens Meta authorization, then asks you to explicitly select a Facebook Page or Page-linked professional Instagram account. No account is saved before that selection. Advanced manual setup remains available for authorized operators; a manually saved account is not a live permission check.</p>
              <p className="mt-3 text-sm leading-7 text-[#63636f]">Publishing does not configure Instagram DM or Messenger account credentials, messaging permissions, signed webhook subscriptions or chatbot bindings. Complete the relevant channel setup and controlled messaging test separately. Instagram DM chatbots and Comment to DM also have different triggers.</p>
              <p className="mt-3 text-sm leading-7 text-[#63636f]">Saved platform credentials, business verification, app publication, permission approval and actual customer delivery are separate outcomes. A working setup page does not establish Meta approval or access for external customers.</p>
              <Link href="/learn/guide/social-publishing" className="mt-3 inline-flex min-h-11 items-center text-sm font-semibold text-[#166534] underline">Review publishing setup</Link>
            </article>
          </div>
        </div>
      </section>

      <section id="youtube-authorization" aria-labelledby="youtube-authorization-heading" className="scroll-mt-20 border-t border-[#e4e4eb] bg-[#f7f7fa] px-4 py-14 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-6xl">
          <h2 id="youtube-authorization-heading" className="text-3xl font-semibold text-[#17171f]">YouTube: configure, authorize, then verify each workflow.</h2>
          <p className="mt-3 max-w-4xl text-sm leading-7 text-[#63636f]">The platform operator configures a separate server-only YouTube OAuth client for API and worker, enables YouTube Data API and registers <code className="break-all">/api/v1/social/youtube/oauth/callback</code> on the configured API origin. This does not replace the separate Google account sign-in client. Credentials never belong in a public widget or a workspace API-key example.</p>
          <ul className="mt-4 list-disc space-y-2 pl-5 text-sm leading-7 text-[#63636f]">
            <li><strong>Videos &amp; Shorts:</strong> authorize the owned channel for upload/read access, then explicitly save, schedule or publish an MP4. The app limit is 16 MB; YouTube determines Shorts classification.</li>
            <li><strong>Public comment replies:</strong> separately authorize the exact channel for <code>youtube.force-ssl</code>, review approved keyword replies and public consent, then explicitly enable the account. Preview sends nothing.</li>
            <li><strong>Live-chat chatbot:</strong> separately authorize and enable one owned active broadcast with approved public keyword replies. It does not create or start a stream, generate AI replies or enable another broadcast automatically.</li>
          </ul>
          <p className="mt-4 max-w-4xl text-sm leading-7 text-[#63636f]">Comment/live installation flags are off by default and must be enabled by the operator; that does not replace customer consent or saved rule enablement. When Google OAuth is <strong>External Testing</strong>, only allowed test users can authorize these scopes and test authorizations/refresh tokens expire after seven days. Reconnect when required. Google verification, platform configuration and an actual upload or public reply are separate checks. <a href="https://support.google.com/cloud/answer/15549945" className="font-semibold text-[#166534] underline">Review Google&apos;s testing rules</a>.</p>
          <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2">{workflowGuides.filter(guide => guide.href.includes("/youtube-")).map(guide => <Link key={guide.href} href={guide.href} className="inline-flex min-h-11 items-center text-sm font-semibold text-[#166534] underline">{guide.title}</Link>)}</div>
        </div>
      </section>

      <section id="automation-api-scope" aria-labelledby="automation-api-scope-heading" className="scroll-mt-20 border-t border-[#e4e4eb] bg-white px-4 py-14 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-6xl">
          <h2 id="automation-api-scope-heading" className="text-3xl font-semibold text-[#17171f]">Choose the right API and setup workflow.</h2>
          <div className="mt-5 grid gap-4 lg:grid-cols-2">
            <article className="min-w-0 rounded-2xl border border-[#e4e4eb] p-5"><h3 className="font-semibold text-[#17171f]">Workspace API keys: public integration endpoints</h3><p className="mt-2 text-sm leading-7 text-[#63636f]">Use <code className="break-all">/api/public/v1</code> with a workspace API key for the documented contacts, leads, conversations, WhatsApp messages and automation endpoints. The incoming flow webhook below accepts an existing contact and stable event ID. It does not configure a new Instagram bot, schedule an email campaign or post a YouTube reply.</p><Link href={customerPortalHref("/api-docs")} className="mt-3 inline-flex min-h-11 items-center text-sm font-semibold text-[#166534] underline">Review documented public API operations</Link></article>
            <article className="min-w-0 rounded-2xl border border-[#e4e4eb] p-5"><h3 className="font-semibold text-[#17171f]">Signed-in dashboard workflows</h3><p className="mt-2 text-sm leading-7 text-[#63636f]">SMS, email campaigns, Instagram account bindings and YouTube publishing or replies use the signed-in dashboard and its role, product and provider checks. Internal <code className="break-all">/api/v1</code> routes are not workspace-key public APIs. Follow the guides above; do not put dashboard tokens into a public widget.</p><p className="mt-3 text-sm leading-7 text-[#63636f]">YouTube publishing and both reply workspaces share Social Publishing access. Comment and live-chat automation are off by default and need separate operator activation, exact-channel OAuth consent and explicit customer enablement. No AI connection or account sign-in enables them automatically.</p></article>
          </div>
          <p className="mt-5 text-sm leading-7 text-[#63636f]">Use placeholders and a server-side secret store for API examples. A key scoped to one WhatsApp number cannot call workspace automation endpoints. Public API keys do not grant provider OAuth access or expand a teammate’s permissions.</p>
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

      <section id="api-reference" className="mx-auto max-w-6xl px-5 py-14">
          <h2 className="text-3xl font-semibold text-emerald-950">API reference</h2>
          <p className="my-4">Use the prefix <code>/api/public/v1</code> with your API host. Send the bearer key from your server. Expand a route to inspect its request.</p>
          {[
            ["GET","/status","Check the connection before sending anything.",""],
            ["GET","/numbers","List numbers available to this key.",""],
            ["GET","/contacts","Browse your contacts by page.","?page=1&limit=10"],
            ["GET","/messages/:id","Use the local messageId returned by a text send to check PENDING, SENT, DELIVERED, READ or FAILED. A 404 can also mean the key cannot access this number.",""],
            ["GET","/conversations/:id/messages","Replace :id with an accessible conversation ID. Results are newest first.","?page=1&limit=10"],
            ["POST","/messages/text","Send a free-form reply during an open WhatsApp service window.",'{"phoneNumber":"<recipient>","text":"Your order is ready."}'],
            ["POST","/messages/template","Use an approved template and match its language and body parameters.",'{"phoneNumber":"<recipient>","templateName":"order_update","languageCode":"en","bodyParams":["NX-104"]}'],
            ["POST","/flows/webhook","Run an active incoming webhook with a workspace key. Keep the same event ID across retries.",'{"contactId":"<contact-id>","triggerName":"new_booking","eventId":"booking-101"}'],
          ].map(([method,path,note,example])=><details key={path} className="border-b border-emerald-100 py-4">
            <summary className="cursor-pointer break-words font-mono text-sm font-semibold text-emerald-800">{method} {path}</summary>
            <p className="my-3">{note}</p>{example && <pre className="overflow-x-auto rounded-xl bg-emerald-950 p-4 text-white">{example}</pre>}
          </details>)}
          <p className="mt-5 text-sm">A successful send request may still be awaiting delivery. Check the thread for delivery status. For a closed reply window (409), use an eligible approved template. Respect opt-outs (403). Check the key scope before retrying.</p>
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
                <li>In <Link href={customerPortalHref("/chatbot")} className="font-semibold text-[#5147c3] underline">Chatbots</Link>, open the visual editor, choose <strong>Incoming webhook</strong> and save a unique webhook name such as <code>new_booking</code>. Test the draft, then separately publish and activate the reviewed flow.</li>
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
