import Link from "next/link";
import { ArrowRight, KeyRound, MessageSquare, PlugZap, UserPlus } from "lucide-react";
import type { ReactNode } from "react";
import { MarketingPageShell } from "../../src/components/marketing/MarketingShell";
import { CodeTabs } from "../../src/components/CodeTabs";
import { customerPortalHref, partnerPortalHref } from "../../src/lib/portalLinks";
import { publicPageMetadata } from "../../src/lib/publicSeo";

export const metadata = publicPageMetadata("/docs", "Nexadly Setup & Developer Documentation", "Set up WhatsApp, SMS, email, Instagram chatbots and YouTube workflows, with scoped public APIs and signed webhooks in Nexadly.");

const workflowGuides = [
  { title: "WhatsApp", text: "Connect your number, add Meta billing and check the Inbox.", href: "/learn/guide/meta-whatsapp-connect" },
  { title: "Connected channels", text: "Choose who answers each channel and send a test message.", href: "/learn/guide/connected-channels" },
  { title: "Instagram chatbots", text: "Answer direct messages with a saved flow or an AI agent.", href: "/learn/guide/instagram-dm-chatbots" },
  { title: "Comment to DM", text: "Reply in private when someone comments on a post.", href: "/learn/guide/comment-to-dm" },
  { title: "Social posts", text: "Write once, then publish or schedule to each account.", href: "/learn/guide/social-publishing" },
  { title: "Shopify", text: "Bring in products and send updates from store events.", href: "/learn/guide/shopify-commerce" },
  { title: "SMS", text: "Connect a gateway, save templates and schedule a send.", href: "/learn/guide/sms-marketing" },
  { title: "Email", text: "Design an email, then send or schedule it with an unsubscribe link.", href: "/learn/guide/email-marketing" },
  { title: "YouTube videos", text: "Upload or schedule videos and Shorts to your channel.", href: "/learn/guide/youtube-publishing" },
  { title: "YouTube comments", text: "Post approved replies to comments that match a keyword.", href: "/learn/guide/youtube-comment-replies" },
  { title: "YouTube live chat", text: "Answer viewers during one of your live broadcasts.", href: "/learn/guide/youtube-live-chat" },
];

const quickstart = [
  { title: "Create your account", text: "Sign up, or ask your partner to create your business and its first admin.", href: customerPortalHref("/signup"), label: "Create account", icon: UserPlus },
  { title: "Connect WhatsApp", text: "On Home, choose Connect now and pick your Meta business and number.", href: customerPortalHref("/dashboard"), label: "Open Home", icon: PlugZap },
  { title: "Send a test", text: "Import opted-in contacts, sync your templates and reply to a test message.", href: customerPortalHref("/onboarding"), label: "Open setup", icon: MessageSquare },
  { title: "Create an API key", text: "Make one key for each integration, and get a signing secret for webhooks.", href: customerPortalHref("/developer"), label: "Open Developer", icon: KeyRound },
];

const sections = [
  ["quickstart", "Quick start"],
  ["api", "Your first API call"],
  ["api-reference", "Endpoints"],
  ["incoming-webhook", "Incoming webhook"],
  ["automation-api-scope", "What the API covers"],
  ["meta-connections", "Meta accounts"],
  ["youtube-authorization", "YouTube"],
  ["channel-workflows", "Guides by channel"],
  ["portals", "Sign in"],
] as const;

const endpoints = [
  ["GET", "/status", "Check your key. It sends nothing.", ""],
  ["GET", "/numbers", "List the numbers this key can use.", ""],
  ["GET", "/contacts", "Read your contacts, page by page.", "?page=1&limit=10"],
  ["GET", "/messages/:id", "Check a sent message by its messageId: PENDING, SENT, DELIVERED, READ or FAILED. A 404 can also mean this key cannot use that number.", ""],
  ["GET", "/conversations/:id/messages", "Read a conversation, newest message first.", "?page=1&limit=10"],
  ["POST", "/messages/text", "Reply within 24 hours of the customer's last message.", `{
  "phoneNumber": "<recipient>",
  "text": "Your order is ready."
}`],
  ["POST", "/messages/template", "Send an approved template, even after 24 hours. Match its language and values.", `{
  "phoneNumber": "<recipient>",
  "templateName": "order_update",
  "languageCode": "en",
  "bodyParams": ["NX-104"]
}`],
  ["POST", "/flows/webhook", "Start a published chatbot flow. Keep the same event ID when you retry.", `{
  "contactId": "<contact-id>",
  "triggerName": "new_booking",
  "eventId": "booking-101"
}`],
] as const;

const portals = [
  ["Customer portal", "Inbox, campaigns, templates, chatbots and settings", customerPortalHref("/login")],
  ["Partner portal", "Customers, pricing, branding, domains and team", partnerPortalHref("/login")],
  ["Agent portal", "Assigned chats, tasks, leads and schedule", customerPortalHref("/login")],
] as const;

const apiExample = `curl "https://api.nexadly.com/api/public/v1/status" \\
  -H "Authorization: Bearer $NEXAFLOW_API_KEY"`;

const webhookExample = `curl --request POST \\
  --url "https://api.nexadly.com/api/public/v1/flows/webhook" \\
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

const card = "min-w-0 rounded-2xl border border-[#e2e7dd] bg-white p-5";
const textLink = "inline-flex min-h-11 items-center gap-2 self-start rounded-lg text-sm font-semibold text-[#166534] underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2";

function Section({ id, title, intro, children }: { id: string; title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="scroll-mt-24 border-t border-[#e2e7dd] py-12 first:border-t-0 first:pt-0">
      <h2 id={`${id}-heading`} className="text-2xl font-semibold tracking-tight text-[#17211a] sm:text-[1.75rem]">{title}</h2>
      {intro && <p className="mt-2 max-w-2xl text-[0.95rem] leading-7 text-[#55615a]">{intro}</p>}
      <div className="mt-6">{children}</div>
    </section>
  );
}

function Code({ label, children }: { label: string; children: string }) {
  return (
    <div className="flex h-full min-w-0 flex-col overflow-hidden rounded-lg bg-slate-900">
      <p className="border-b border-slate-700 px-3 py-2.5 text-xs font-semibold text-slate-300">{label}</p>
      <pre tabIndex={0} aria-label={label} className="nx-scroll flex-1 overflow-x-auto p-3 text-[12.5px] leading-relaxed text-slate-100"><code>{children}</code></pre>
    </div>
  );
}

function Contents() {
  return <ul className="space-y-0.5">{sections.map(([id, label]) => <li key={id}><a href={`#${id}`} className="flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-[#46524b] hover:bg-[#eef4ea] hover:text-[#17211a] focus-visible:outline-2 lg:min-h-9">{label}</a></li>)}</ul>;
}

export default function DocumentationPage() {
  return (
    <MarketingPageShell>
      <section className="px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-6xl">
          <h1 className="nx-display max-w-3xl text-4xl leading-[1.08] md:text-5xl">Developer docs</h1>
          <p className="mt-4 max-w-2xl text-lg leading-8 text-white/75">Connect WhatsApp, send messages from your own software and start chatbot flows with a webhook.</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <a href="#api" className="inline-flex min-h-11 items-center rounded-xl bg-[#4ade80] px-5 text-sm font-semibold text-[#0a0a0b] hover:bg-[#86efac] focus-visible:outline-2 focus-visible:outline-offset-2">Make your first call</a>
            <Link href={customerPortalHref("/api-docs")} className="inline-flex min-h-11 items-center rounded-xl border border-white/25 px-5 text-sm font-semibold text-white hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2">Full API reference</Link>
          </div>
        </div>
      </section>

      <div className="bg-white px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-6xl gap-12 py-10 lg:grid lg:grid-cols-[13rem_minmax(0,1fr)] lg:py-14">
          <nav aria-label="On this page" className="mb-8 lg:mb-0">
            <details className="rounded-xl border border-[#e2e7dd] lg:hidden">
              <summary className="flex min-h-12 cursor-pointer items-center px-4 text-sm font-semibold text-[#17211a]">On this page</summary>
              <div className="px-1 pb-2"><Contents /></div>
            </details>
            <div className="hidden lg:sticky lg:top-24 lg:block"><Contents /></div>
          </nav>

          <div className="min-w-0">
            <Section id="quickstart" title="Quick start" intro="Four steps from a new account to your first integration.">
              <ol className="grid gap-4 sm:grid-cols-2">
                {quickstart.map((step, index) => (
                  <li key={step.title} className={`${card} flex flex-col`}>
                    <div className="flex items-center gap-3">
                      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#e4f3e4] text-[#166534]"><step.icon className="size-5" aria-hidden="true" /></span>
                      <h3 className="font-semibold text-[#17211a]">{index + 1}. {step.title}</h3>
                    </div>
                    <p className="mt-3 flex-1 text-sm leading-6 text-[#55615a]">{step.text}</p>
                    <Link href={step.href} className={`${textLink} mt-2`}>{step.label} <ArrowRight className="size-4" aria-hidden="true" /></Link>
                  </li>
                ))}
              </ol>
            </Section>

            <Section id="api" title="Your first API call" intro={<>Create a key in <Link href={customerPortalHref("/developer")} className="font-semibold text-[#166534] underline">Developer</Link>, copy it once and keep it on your server as <code>NEXAFLOW_API_KEY</code>. This call checks the key and sends nothing.</>}>
              <CodeTabs curl={apiExample} />
              <p className="mt-4 text-sm leading-6 text-[#55615a]">Send the key as <code>Authorization: Bearer</code> or <code>X-NexaFlow-API-Key</code>. Never put it in a website or an app.</p>
            </Section>

            <Section id="api-reference" title="Endpoints" intro={<>Every path starts with <code className="break-all">https://api.nexadly.com/api/public/v1</code>. Open one to see its request.</>}>
              <div className="divide-y divide-[#e2e7dd] overflow-hidden rounded-2xl border border-[#e2e7dd]">
                {endpoints.map(([method, path, note, example]) => (
                  <details key={path}>
                    <summary className="flex min-h-12 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 hover:bg-[#f5f8f2] focus-visible:outline-2 focus-visible:-outline-offset-2">
                      <span className={`w-12 rounded-md py-0.5 text-center text-[0.7rem] font-bold ${method === "GET" ? "bg-[#e4f3e4] text-[#166534]" : "bg-[#e3eefb] text-[#1d4f91]"}`}>{method}</span>
                      <code className="break-all text-sm font-semibold text-[#17211a]">{path}</code>
                    </summary>
                    <div className="space-y-3 px-4 pb-4">
                      <p className="text-sm leading-6 text-[#55615a]">{note}</p>
                      {example && <Code label={method === "GET" ? "Query" : "JSON body"}>{example}</Code>}
                    </div>
                  </details>
                ))}
              </div>
              <p className="mt-4 text-sm leading-6 text-[#55615a]">A send can succeed before the message is delivered, so check its status. A 409 means the 24-hour reply window is closed: use a template. A 403 can mean the contact opted out or the key cannot use that number.</p>
            </Section>

            <Section id="incoming-webhook" title="Start a flow from an incoming webhook" intro="Send a JSON POST from Zapier, Make, n8n or your own server to start a flow for a contact you already have.">
              <ol className="list-decimal space-y-3 pl-5 text-sm leading-6 text-[#55615a]">
                <li>In <Link href={customerPortalHref("/chatbot")} className="font-semibold text-[#166534] underline">Chatbots</Link>, open the visual editor, choose <strong>Incoming webhook</strong> and save a name such as <code>new_booking</code>. Test it, then publish and activate the flow.</li>
                <li>Take the contact&apos;s <code>id</code> from <code>GET /api/public/v1/contacts</code>. Send the webhook name as <code>triggerName</code>, or an active <code>flowId</code>.</li>
                <li>Send a steady <code>eventId</code> from your system. When you retry, keep the event ID, flow and contact the same.</li>
              </ol>
              <div className="mt-6 grid gap-4 xl:grid-cols-2">
                <Code label="Request">{webhookExample}</Code>
                <Code label="First response (202)">{`{
  "success": true,
  "data": {
    "runId": "webhook_7cc6d5ce…",
    "duplicate": false
  }
}`}</Code>
              </div>
              <dl className="mt-6 divide-y divide-[#e2e7dd] rounded-2xl border border-[#e2e7dd] text-sm">
                {webhookResults.map(([status, description]) => (
                  <div key={status} className="grid grid-cols-[3.5rem_1fr] gap-3 px-4 py-3">
                    <dt className="font-mono font-semibold text-[#166534]">{status}</dt>
                    <dd className="leading-6 text-[#55615a]">{description}</dd>
                  </div>
                ))}
              </dl>
            </Section>

            <Section id="automation-api-scope" title="Choose the right API and setup workflow.">
              <div className="grid gap-4 sm:grid-cols-2">
                <article className={card}>
                  <h3 className="font-semibold text-[#17211a]">With an API key</h3>
                  <p className="mt-2 text-sm leading-6 text-[#55615a]">Use <code className="break-all">/api/public/v1</code> for contacts, leads, conversations, WhatsApp messages and flows. A key scoped to one WhatsApp number cannot call workspace automation endpoints.</p>
                </article>
                <article className={card}>
                  <h3 className="font-semibold text-[#17211a]">In the dashboard</h3>
                  <p className="mt-2 text-sm leading-6 text-[#55615a]">SMS, email campaigns, Instagram and YouTube need a signed-in person. Internal <code className="break-all">/api/v1</code> routes are not workspace-key public APIs. YouTube comment and live-chat replies are off by default.</p>
                </article>
              </div>
            </Section>

            <Section id="meta-connections" title="Meta accounts" intro="WhatsApp, posts and direct messages each have their own Connect now button.">
              <div className="grid gap-4 sm:grid-cols-2">
                <article className={`${card} flex flex-col`}>
                  <h3 className="font-semibold text-[#17211a]">WhatsApp</h3>
                  <p className="mt-2 flex-1 text-sm leading-6 text-[#55615a]">On Home, choose <strong>Connect now</strong> and pick your business and number. Nexadly registers the number with Meta after you connect, and asks for your two-step PIN only if Meta needs it. Add your own payment method in WhatsApp Manager: Meta charges you directly for messages.</p>
                  <Link href="/learn/guide/meta-whatsapp-connect" className={`${textLink} mt-2`}>WhatsApp connection guide</Link>
                </article>
                <article className={`${card} flex flex-col`}>
                  <h3 className="font-semibold text-[#17211a]">Instagram and Facebook</h3>
                  <p className="mt-2 flex-1 text-sm leading-6 text-[#55615a]">Choose <strong>Connect now</strong>, sign in to Meta and select your Page or professional Instagram account. Connecting for posts does not connect messages: use the Instagram or Messenger card in Connected channels, then send yourself a test message.</p>
                  <Link href="/learn/guide/social-publishing" className={`${textLink} mt-2`}>Publishing guide</Link>
                </article>
              </div>
            </Section>

            <Section id="youtube-authorization" title="YouTube" intro="Videos, comment replies and live chat each ask for their own permission.">
              <ul className="list-disc space-y-3 pl-5 text-sm leading-6 text-[#55615a]">
                <li><strong>Videos and Shorts:</strong> sign in to your channel, then save, schedule or publish an MP4 of up to 16 MB. YouTube decides what counts as a Short.</li>
                <li><strong>Comment replies:</strong> give permission for the channel, approve your keyword replies and switch them on. Preview sends nothing.</li>
                <li><strong>Live chat:</strong> switch on keyword replies for one broadcast you own. Nexadly does not create or start the stream.</li>
                <li><strong>Google&apos;s test mode:</strong> while Google sign-in is in <strong>External Testing</strong>, only listed test users can connect, and they must reconnect every seven days. <a href="https://support.google.com/cloud/answer/15549945" className="font-semibold text-[#166534] underline">Google&apos;s testing rules</a></li>
              </ul>
            </Section>

            <Section id="channel-workflows" title="Guides by channel">
              <div className="grid gap-4 sm:grid-cols-2">
                {workflowGuides.map((guide) => (
                  <article key={guide.href} className={`${card} flex flex-col`}>
                    <h3 className="font-semibold text-[#17211a]">{guide.title}</h3>
                    <p className="mt-2 flex-1 text-sm leading-6 text-[#55615a]">{guide.text}</p>
                    <Link href={guide.href} aria-label={`Read the guide: ${guide.title}`} className={`${textLink} mt-2`}>Read the guide <ArrowRight className="size-4" aria-hidden="true" /></Link>
                  </article>
                ))}
                <article className={`${card} flex flex-col bg-[#f5f8f2]`}>
                  <h3 className="font-semibold text-[#17211a]">Everything else</h3>
                  <p className="mt-2 flex-1 text-sm leading-6 text-[#55615a]">Short films and written steps for every part of Nexadly.</p>
                  <Link href="/learn" className={`${textLink} mt-2`}>Open Learn Hub <ArrowRight className="size-4" aria-hidden="true" /></Link>
                </article>
              </div>
            </Section>

            <Section id="portals" title="Sign in">
              <div className="grid gap-4 sm:grid-cols-3">
                {portals.map(([title, description, href]) => (
                  <Link key={title} href={href} className={`${card} hover:border-[#9fbf9c] focus-visible:outline-2`}>
                    <span className="font-semibold text-[#17211a]">{title}</span>
                    <span className="mt-1.5 block text-sm leading-6 text-[#55615a]">{description}</span>
                  </Link>
                ))}
              </div>
            </Section>
          </div>
        </div>
      </div>
    </MarketingPageShell>
  );
}
