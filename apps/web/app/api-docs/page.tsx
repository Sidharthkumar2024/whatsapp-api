"use client";

// Public API reference (parity gap: developer docs). Documents the REAL
// endpoints in apps/api/src/routes/public-api.routes.ts, mounted at
// /api/public/v1 and authenticated with a tenant API key. Static reference
// content only — no backend calls beyond what DashboardShell needs.

import { useState } from "react";
import { PortalLoading } from "../../src/components/PortalLoading";
import Link from "next/link";
import { ArrowUpRight, BookOpen, KeyRound, Webhook } from "lucide-react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { API_BASE } from "../../src/lib/api";
import { DEFAULT_API_KEY_RATE_LIMIT, PUBLIC_API_ERRORS } from "@nexaflow/shared";
import { CodeTabs } from "../../src/components/CodeTabs";

const BASE = `${API_BASE}/api/public/v1`;
// Checks X-NexaFlow-Signature-256 ("t=<seconds>,v1=<hex>"), signed over "<t>.<raw body>".
const VERIFY_WEBHOOK = `import { createHmac, timingSafeEqual } from "node:crypto";

export function verifyWebhook(rawBody, header, secret, toleranceSeconds = 300) {
  const parts = Object.fromEntries(String(header ?? "").split(",").map((p) => p.trim().split("=", 2)));
  const t = Number(parts.t);
  if (!Number.isInteger(t) || !/^[a-f0-9]{64}$/.test(parts.v1 ?? "")) return false;
  if (Math.abs(Date.now() / 1000 - t) > toleranceSeconds) return false; // too old or from the future
  const expected = createHmac("sha256", secret).update(\`\${t}.\${rawBody}\`).digest();
  return timingSafeEqual(expected, Buffer.from(parts.v1, "hex"));
}`;
const WEBHOOK_EVENTS = [
  "MESSAGE_RECEIVED", "MESSAGE_SENT", "MESSAGE_STATUS", "MESSAGE_ECHO", "CONTACT_OPTED_IN", "CONTACT_OPTED_OUT", "CONTACT_TAGGED",
  "LEAD_CREATED", "CONVERSATION_ASSIGNED", "APPOINTMENT_BOOKED", "FORM_SUBMITTED", "CAMPAIGN_COMPLETED",
  "REMINDER_SENT", "REMINDER_FAILED", "REMINDER_SKIPPED", "TOKEN_EXPIRING",
];
const REFERENCE_RESOURCES = [
  { href: "/developer", label: "Manage API keys and download OpenAPI", icon: KeyRound, ownerOnly: true },
  { href: "/docs#api", label: "Integration quickstart", icon: BookOpen },
  { href: "/docs#incoming-webhook", label: "Incoming webhook guide", icon: Webhook },
  { href: "/docs#channel-workflows", label: "Channel workflow guides", icon: BookOpen },
  { href: "/docs#meta-connections", label: "Meta connection setup", icon: BookOpen },
  { href: "/docs#youtube-authorization", label: "YouTube authorization", icon: BookOpen },
];
const SECTION_LINK = "nx-workspace-button min-h-10 min-w-0 px-3 py-2 text-center";

type Param = { name: string; type: string; required?: boolean; note: string };

interface EndpointSpec {
  method: "GET" | "POST" | "PATCH";
  path: string;
  title: string;
  desc: string;
  query?: Param[];
  body?: Param[];
  curl: string;
  response: string;
}

const GROUPS: { id: string; group: string; blurb: string; endpoints: EndpointSpec[] }[] = [
  {
    id: "status",
    group: "Status",
    blurb: "Health + key introspection.",
    endpoints: [
      {
        method: "GET",
        path: "/status",
        title: "Check API key",
        desc: "Verify a key and see which tenant it belongs to.",
        curl: `curl ${BASE}/status \\\n  -H "Authorization: Bearer $NEXAFLOW_API_KEY"`,
        response: `{
  "success": true,
  "data": { "ok": true, "tenantId": "…", "apiKeyId": "…", "apiKeyName": "…", "timestamp": "…" }
}`,
      },
    ],
  },
  {
    id: "contacts",
    group: "Contacts",
    blurb: "Create and manage the people in your CRM.",
    endpoints: [
      {
        method: "GET",
        path: "/contacts",
        title: "List contacts",
        desc: "Paginated, filterable list of contacts.",
        query: [
          { name: "page", type: "int", note: "Default 1." },
          { name: "limit", type: "int", note: "1–200, default 50." },
          { name: "search", type: "string", note: "Match name / phone / email." },
          { name: "tag", type: "string", note: "Filter by a single tag." },
          { name: "optedOut", type: "boolean", note: "Filter by opt-out state." },
        ],
        curl: `curl "${BASE}/contacts?limit=20&search=priya" \\\n  -H "Authorization: Bearer $NEXAFLOW_API_KEY"`,
        response: `{
  "success": true,
  "data": [ { "id": "…", "name": "Priya", "phoneNumber": "+91…", "tags": ["vip"] } ],
  "pagination": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
}`,
      },
      {
        method: "POST",
        path: "/contacts",
        title: "Create a contact",
        desc: "Add a new contact. Phone numbers must be E.164.",
        body: [
          { name: "phoneNumber", type: "string", required: true, note: "E.164, e.g. +919876543210." },
          { name: "name", type: "string", required: true, note: "Display name." },
          { name: "email", type: "string", note: "Optional email." },
          { name: "tags", type: "string[]", note: "Up to 20 tags." },
          { name: "customFields", type: "object", note: "Arbitrary key/value metadata." },
        ],
        curl: `curl -X POST ${BASE}/contacts \\\n  -H "Authorization: Bearer $NEXAFLOW_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"phoneNumber":"+919876543210","name":"Priya","tags":["vip"]}'`,
        response: `{ "success": true, "data": { "id": "…", "name": "Priya", "phoneNumber": "+919876543210" } }`,
      },
      {
        method: "GET",
        path: "/contacts/:id",
        title: "Get a contact",
        desc: "Fetch a single contact by id.",
        curl: `curl ${BASE}/contacts/CONTACT_ID \\\n  -H "Authorization: Bearer $NEXAFLOW_API_KEY"`,
        response: `{ "success": true, "data": { "id": "…", "name": "Priya", "lifecycleStage": "CUSTOMER" } }`,
      },
      {
        method: "PATCH",
        path: "/contacts/:id",
        title: "Update a contact",
        desc: "Update any subset of fields.",
        body: [
          { name: "name", type: "string", note: "New display name." },
          { name: "email", type: "string|null", note: "Set or clear the email." },
          { name: "tags", type: "string[]", note: "Replace the tag set." },
          { name: "optedOut", type: "boolean", note: "Opt in / out of messaging." },
          { name: "lifecycleStage", type: "enum", note: "LEAD · PROSPECT · CUSTOMER · REPEAT_CUSTOMER · VIP · CHURNED." },
        ],
        curl: `curl -X PATCH ${BASE}/contacts/CONTACT_ID \\\n  -H "Authorization: Bearer $NEXAFLOW_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"lifecycleStage":"VIP","tags":["vip","priority"]}'`,
        response: `{ "success": true, "data": { "id": "…", "lifecycleStage": "VIP" } }`,
      },
    ],
  },
  {
    id: "leads",
    group: "Leads",
    blurb: "Track sales opportunities against contacts.",
    endpoints: [
      {
        method: "GET",
        path: "/leads",
        title: "List leads",
        desc: "Paginated leads, filterable by status or contact.",
        query: [
          { name: "page", type: "int", note: "Default 1." },
          { name: "limit", type: "int", note: "1–200, default 50." },
          { name: "status", type: "enum", note: "Lead status filter." },
          { name: "contactId", type: "string", note: "Leads for one contact." },
        ],
        curl: `curl "${BASE}/leads?status=NEW" \\\n  -H "Authorization: Bearer $NEXAFLOW_API_KEY"`,
        response: `{ "success": true, "data": [ … ], "pagination": { … } }`,
      },
      {
        method: "GET",
        path: "/leads/:id",
        title: "Get a lead",
        desc: "Fetch one lead and its contact.",
        curl: `curl "${BASE}/leads/LEAD_ID" \\\n  -H "Authorization: Bearer $NEXAFLOW_API_KEY"`,
        response: `{ "success": true, "data": { "id": "…", "title": "Annual plan", "status": "NEW" } }`,
      },
      {
        method: "POST",
        path: "/leads",
        title: "Create a lead",
        desc: "Open an opportunity against an existing contact.",
        body: [
          { name: "contactId", type: "string", required: true, note: "The contact this lead belongs to." },
          { name: "title", type: "string", required: true, note: "Short opportunity title." },
          { name: "description", type: "string", note: "Optional detail." },
          { name: "value", type: "number", note: "Deal value." },
          { name: "probability", type: "number", note: "0–1 close probability." },
        ],
        curl: `curl -X POST ${BASE}/leads \\\n  -H "Authorization: Bearer $NEXAFLOW_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"contactId":"…","title":"Annual plan","value":50000,"probability":0.4}'`,
        response: `{ "success": true, "data": { "id": "…", "title": "Annual plan", "status": "NEW" } }`,
      },
      {
        method: "PATCH",
        path: "/leads/:id",
        title: "Update a lead",
        desc: "Advance status or edit deal fields.",
        body: [
          { name: "title", type: "string", note: "New title." },
          { name: "status", type: "enum", note: "Move the lead through your pipeline." },
          { name: "value", type: "number|null", note: "Update deal value." },
          { name: "probability", type: "number|null", note: "0–1." },
        ],
        curl: `curl -X PATCH ${BASE}/leads/LEAD_ID \\\n  -H "Authorization: Bearer $NEXAFLOW_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"status":"CLOSED_WON"}'`,
        response: `{ "success": true, "data": { "id": "…", "status": "CLOSED_WON" } }`,
      },
    ],
  },
  {
    id: "conversations",
    group: "Conversations",
    blurb: "Read WhatsApp conversation threads.",
    endpoints: [
      {
        method: "GET",
        path: "/conversations",
        title: "List conversations",
        desc: "Paginated conversations, optionally by contact or active state.",
        query: [
          { name: "page", type: "int", note: "Default 1." },
          { name: "limit", type: "int", note: "1–200, default 50." },
          { name: "contactId", type: "string", note: "One contact's conversations." },
          { name: "active", type: "boolean", note: "Pass true to return only active conversations." },
        ],
        curl: `curl "${BASE}/conversations?active=true" \\\n  -H "Authorization: Bearer $NEXAFLOW_API_KEY"`,
        response: `{ "success": true, "data": [ … ], "pagination": { … } }`,
      },
      {
        method: "GET",
        path: "/conversations/:id/messages",
        title: "List messages",
        desc: "Messages in a conversation, newest first.",
        curl: `curl ${BASE}/conversations/CONVERSATION_ID/messages \\\n  -H "Authorization: Bearer $NEXAFLOW_API_KEY"`,
        response: `{ "success": true, "data": [ { "direction": "INBOUND", "content": "hi" } ], "pagination": { … } }`,
      },
    ],
  },
  {
    id: "messaging-and-flows",
    group: "Messaging & Flows",
    blurb: "Send messages and start chatbot flows.",
    endpoints: [
      {
        method: "GET",
        path: "/numbers",
        title: "List your sending numbers",
        desc: "The WhatsApp numbers this key can send from. A key tied to one number lists only that number.",
        curl: `curl ${BASE}/numbers \\\n  -H "Authorization: Bearer $NEXAFLOW_API_KEY"`,
        response: `{ "success": true, "data": [ { "wabaNumberId": "…", "label": "Sales", "phoneNumber": "+91…", "isMain": true, "isDefaultForKey": true } ] }`,
      },
      {
        method: "POST",
        path: "/messages/template",
        title: "Send a template message",
        desc: "Send an approved WhatsApp template to a phone number, any time. Creates the contact if new.",
        body: [
          { name: "phoneNumber", type: "string", required: true, note: "E.164 recipient." },
          { name: "templateName", type: "string", required: true, note: "Approved template name." },
          { name: "languageCode", type: "string", note: "Default \"en\"." },
          { name: "bodyParams", type: "string[]", note: "Ordered body placeholders." },
          { name: "name", type: "string", note: "Display name if the number is new." },
          { name: "wabaNumberId", type: "string", note: "Send from this number (see /numbers). Default: the key's number, else your main number." },
        ],
        curl: `curl -X POST ${BASE}/messages/template \\\n  -H "Authorization: Bearer $NEXAFLOW_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"phoneNumber":"+919876543210","templateName":"order_update","languageCode":"en","bodyParams":["#1234","shipped"]}'`,
        response: `{ "success": true, "data": { "messageId": "…", "metaMessageId": "wamid.…", "contactId": "…", "conversationId": "…" } }`,
      },
      {
        method: "POST",
        path: "/messages/text",
        title: "Reply with text",
        desc: "Send free text to a contact whose latest message to this number is less than 24 hours old. Otherwise you get 409 WINDOW_CLOSED: send a template instead. Opted-out contacts get 403 OPTED_OUT.",
        body: [
          { name: "phoneNumber", type: "string", required: true, note: "E.164 recipient." },
          { name: "text", type: "string", required: true, note: "Up to 4,096 characters." },
          { name: "wabaNumberId", type: "string", note: "Reply from this number. Default: the key's number, else your main number." },
        ],
        curl: `curl -X POST ${BASE}/messages/text \\\n  -H "Authorization: Bearer $NEXAFLOW_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"phoneNumber":"+919876543210","text":"Your order #1234 has shipped."}'`,
        response: `{ "success": true, "data": { "messageId": "…", "metaMessageId": "wamid.…", "contactId": "…", "conversationId": "…", "wabaNumberId": null } }`,
      },
      {
        method: "POST",
        path: "/reminders/events",
        title: "Send a reminder event",
        desc: "Use a workspace API key that allows any number. Start or stop event reminders, such as an abandoned-cart nudge. Reusing an eventId returns 200 and changes nothing.",
        body: [
          { name: "phoneNumber", type: "string", required: true, note: "E.164 customer number." },
          { name: "event", type: "string", required: true, note: "Lower-case name, e.g. cart_abandoned or order_placed." },
          { name: "eventId", type: "string", note: "Your id for this event; repeats are ignored." },
          { name: "occurredAt", type: "string", note: "ISO time with offset, within the last 7 days. Default now." },
          { name: "name", type: "string", note: "Contact name if the number is new." },
          { name: "data", type: "object", note: "Up to 20 values for the template, e.g. checkout_url → {{checkout_url}}." },
        ],
        curl: `curl -X POST ${BASE}/reminders/events \\\n  -H "Authorization: Bearer $NEXAFLOW_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"phoneNumber":"+919876543210","event":"cart_abandoned","eventId":"cart-5512","data":{"checkout_url":"https://shop.example/c/5512"}}'`,
        response: `{ "success": true, "data": { "id": "…", "contactId": "…", "duplicate": false, "startsReminders": 1, "stopsReminders": 0 } }`,
      },
      {
        method: "POST",
        path: "/flows/trigger",
        title: "Trigger a chatbot flow",
        desc: "Use a workspace API key that allows any number. Start a published flow for a contact by ID or phone.",
        body: [
          { name: "flowId", type: "string", required: true, note: "The published flow to run." },
          { name: "contactId", type: "string", note: "Target contact id…" },
          { name: "phoneNumber", type: "string", note: "…or E.164 phone (contact is created if new)." },
          { name: "vars", type: "object", note: "Initial flow variables." },
        ],
        curl: `curl -X POST ${BASE}/flows/trigger \\\n  -H "Authorization: Bearer $NEXAFLOW_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"flowId":"…","phoneNumber":"+919876543210","vars":{"coupon":"SAVE10"}}'`,
        response: `{ "success": true, "data": { "runId": "…" } }`,
      },
      {
        method: "POST",
        path: "/flows/webhook",
        title: "Queue a flow from an incoming webhook",
        desc: "Use a workspace API key that allows any number. Queue a published flow for an existing contact. The first acceptance returns 202. Retrying the same event for the same contact and target returns 200 with the original run ID.",
        body: [
          { name: "eventId", type: "string", required: true, note: "Stable source event ID. Reuse it on retries." },
          { name: "contactId", type: "string", required: true, note: "Existing contact ID in your workspace." },
          { name: "triggerName", type: "string", note: "The active trigger's exact name, or use flowId." },
          { name: "flowId", type: "string", note: "Active flow ID, or use triggerName." },
          { name: "vars", type: "object", note: "Initial variables. The stored context is limited to 16 KiB." },
        ],
        curl: `curl -X POST ${BASE}/flows/webhook \\\n  -H "Authorization: Bearer $NEXAFLOW_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"eventId":"booking-101","contactId":"ckv89xei00001siv2n7bfqwgg","triggerName":"new_booking"}'`,
        response: `{ "success": true, "data": { "runId": "webhook_…", "duplicate": false } }`,
      },
    ],
  },
];

function methodColor(m: string): string {
  switch (m) {
    case "GET":
      return "bg-emerald-100 text-emerald-800";
    case "POST":
      return "bg-emerald-100 text-emerald-800";
    case "PATCH":
      return "bg-amber-100 text-amber-800";
    default:
      return "bg-slate-100 text-slate-700";
  }
}

function CodeBlock({ code }: { code: string }) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopyState("copied");
    } catch {
      setCopyState("error");
    }
  }

  return (
    <div className="relative min-w-0">
      <button
        type="button"
        onClick={() => void copy()}
        className="absolute right-2 top-2 min-h-11 rounded-lg border border-slate-500 bg-slate-800 px-3 text-xs font-semibold text-slate-100 hover:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
      >
        {copyState === "copied" ? "Copied" : "Copy"}
      </button>
      <pre className="overflow-x-auto rounded-lg bg-slate-900 p-3 pt-16 text-[12.5px] leading-relaxed text-slate-100">
        <code>{code}</code>
      </pre>
      <span role="status" className={copyState === "error" ? "mt-1 block text-xs text-slate-600" : "sr-only"}>
        {copyState === "copied" ? "Copied to clipboard." : copyState === "error" ? "Clipboard unavailable. Select the code to copy it manually." : ""}
      </span>
    </div>
  );
}

function ParamTable({ title, params }: { title: string; params: Param[] }) {
  return (
    <div className="mt-3">
      <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
        {title}
      </div>
      <div className="overflow-x-auto rounded-lg border border-slate-200">
        <table className="w-full text-left text-sm">
          <tbody className="divide-y divide-slate-100">
            {params.map((p) => (
              <tr key={p.name}>
                <td className="whitespace-nowrap px-3 py-2 font-mono text-[13px] text-slate-800">
                  {p.name}
                  {p.required && <span className="ml-1 text-red-500">*</span>}
                </td>
                <td className="whitespace-nowrap px-3 py-2 font-mono text-[12px] text-slate-500">
                  {p.type}
                </td>
                <td className="px-3 py-2 text-slate-600">{p.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function ApiDocsPage() {
  const { user, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "SUPER_ADMIN", "WHITE_LABEL_ADMIN"],
  });

  if (loading || !user) {
    return <PortalLoading />;
  }

  return (
    <DashboardShell user={user} signOut={signOut}>
      <header className="mb-6">
        <p className="text-sm font-semibold text-[var(--ag-green-strong)]">Developer</p>
        <h1 className="nx-display mt-1 text-3xl font-semibold tracking-tight text-[var(--nx-text)]">API reference</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-600">
          Programmatic access to contacts, leads, conversations, template
          messaging and chatbot flows. Try the read-only API key check before sending a message.
        </p>
        <p className="mt-3 max-w-3xl text-sm leading-6 text-[var(--nx-muted)]">This reference covers workspace-key endpoints under <code>/api/public/v1</code>. SMS and email campaigns, Instagram reply bindings and YouTube publishing or bots use signed-in dashboard workflows. Internal <code>/api/v1</code> routes are not public API-key operations; follow Channel workflow guides for setup.</p>
        <p className="mt-3 max-w-3xl text-sm leading-6 text-[var(--nx-muted)]">Home → Connect now starts customer Meta authorization; a workspace key cannot replace it. Phone registration and the customer&apos;s own Meta payment method remain separate checks. Facebook/Instagram publishing does not connect DM/Messenger bots. YouTube publishing, comments and live chat each require their documented channel consent; External Testing access is not provider verification.</p>
        <nav aria-label="API reference resources" className="mt-4 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
          {REFERENCE_RESOURCES.filter((resource) => !resource.ownerOnly || user.role === "BUSINESS_ADMIN").map(({ href, label, icon: Icon }) => (
            <Link key={href} href={href} className="flex min-h-12 min-w-0 items-center gap-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 py-2 text-sm font-semibold text-[var(--nx-text)] transition-colors hover:border-[var(--nx-border-strong)] hover:bg-[var(--nx-surface-raised)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ag-green-strong)]">
              <Icon aria-hidden="true" className="h-[18px] w-[18px] shrink-0 text-[var(--ag-green-strong)]" />
              <span className="min-w-0 flex-1">{label}</span>
              <ArrowUpRight aria-hidden="true" className="h-4 w-4 shrink-0 text-[var(--nx-muted)]" />
            </Link>
          ))}
        </nav>
      </header>

      <nav aria-label="API reference sections" className="mb-6 grid gap-2 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-3 min-[360px]:grid-cols-2 sm:flex sm:flex-wrap">
        <a href="#authentication" className={SECTION_LINK}>Authentication</a>
        {GROUPS.map(({ id, group }) => (
          <a key={id} href={`#${id}`} className={SECTION_LINK}>{group}</a>
        ))}
        <a href="#errors" className={SECTION_LINK}>Error codes</a>
        <a href="#outgoing-webhooks" className={SECTION_LINK}>Outgoing webhooks</a>
      </nav>

      {/* Getting started */}
      <section id="authentication" aria-label="Authentication" className="mb-8 grid scroll-mt-24 gap-4 lg:grid-cols-2">
        <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-900">Base URL</h2>
          <p className="mt-1 text-sm text-slate-600">Append the endpoint path to this base URL.</p>
          <div className="mt-2">
            <CodeBlock code={BASE} />
          </div>
        </div>
        <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-900">Authentication</h2>
          <p className="mt-1 text-sm text-slate-600">
            Send your key on every request, using either header:
          </p>
          <div className="mt-2">
            <CodeBlock
              code={`Authorization: Bearer <API_KEY>\n# or\nX-NexaFlow-API-Key: <API_KEY>`}
            />
          </div>
        </div>
      </section>

      {/* Conventions */}
      <section className="mb-8 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="text-sm font-semibold text-slate-900">Conventions</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-600">
          <li>
            Every response is wrapped as{" "}
            <code className="rounded bg-slate-100 px-1 font-mono text-[12px]">
              {`{ "success": true, "data": … }`}
            </code>
            . Errors return{" "}
            <code className="rounded bg-slate-100 px-1 font-mono text-[12px]">
              {`{ "success": false, "error": { "code": "…", "message": "…" } }`}
            </code>{" "}
            with an appropriate HTTP status.
          </li>
          <li>
            List endpoints accept{" "}
            <code className="rounded bg-slate-100 px-1 font-mono text-[12px]">page</code>{" "}
            and{" "}
            <code className="rounded bg-slate-100 px-1 font-mono text-[12px]">limit</code>{" "}
            (max 200) and return{" "}
            <code className="rounded bg-slate-100 px-1 font-mono text-[12px]">
              {`{ "success": true, "data": […], "pagination": { … } }`}
            </code>
            .
          </li>
          <li>All data is scoped to the key&apos;s tenant. Phone numbers are E.164.</li>
          <li>
            <b>Numbers.</b> A key can be tied to one WhatsApp number when you create it. That key only sends from that number and only
            reads its conversations; naming another number returns <code className="rounded bg-slate-100 px-1 font-mono text-[12px]">403 NUMBER_NOT_ALLOWED</code>.
            Other keys send from your main number unless the call passes <code className="rounded bg-slate-100 px-1 font-mono text-[12px]">wabaNumberId</code>.
          </li>
          <li>
            <b>Limits.</b> Each key has its own limit per minute ({DEFAULT_API_KEY_RATE_LIMIT} unless you chose another). Every response carries{" "}
            <code className="rounded bg-slate-100 px-1 font-mono text-[12px]">RateLimit-Policy</code>,{" "}
            <code className="rounded bg-slate-100 px-1 font-mono text-[12px]">RateLimit-Limit</code>,{" "}
            <code className="rounded bg-slate-100 px-1 font-mono text-[12px]">RateLimit-Remaining</code> and{" "}
            <code className="rounded bg-slate-100 px-1 font-mono text-[12px]">RateLimit-Reset</code> (seconds). Over the limit you get 429 with{" "}
            <code className="rounded bg-slate-100 px-1 font-mono text-[12px]">Retry-After</code>. Calls with a wrong key don&apos;t count against a key, but
            many of them from one address are blocked for a minute.
          </li>
        </ul>
      </section>

      {/* Endpoints */}
      {GROUPS.map((g) => (
        <section key={g.id} id={g.id} aria-labelledby={`api-${g.id}-heading`} className="mb-8 scroll-mt-24">
          <div className="mb-3">
            <h2 id={`api-${g.id}-heading`} className="text-lg font-semibold tracking-tight text-slate-900">
              {g.group}
            </h2>
            <p className="text-sm text-slate-500">{g.blurb}</p>
          </div>
          <div className="space-y-4">
            {g.endpoints.map((e) => (
              <article
                key={`${e.method} ${e.path}`}
                className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded px-2 py-0.5 text-[11px] font-bold ${methodColor(e.method)}`}
                  >
                    {e.method}
                  </span>
                  <code className="font-mono text-sm text-slate-800">{e.path}</code>
                  <span className="text-sm font-medium text-slate-500">— {e.title}</span>
                </div>
                <p className="mt-2 text-sm text-slate-600">{e.desc}</p>
                {e.query && <ParamTable title="Query parameters" params={e.query} />}
                {e.body && <ParamTable title="Body parameters" params={e.body} />}
                <div className="mt-3 grid gap-3 lg:grid-cols-2">
                  <div className="min-w-0">
                    <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Example request
                    </div>
                    <CodeTabs curl={e.curl} />
                  </div>
                  <div className="min-w-0">
                    <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Example response
                    </div>
                    <CodeBlock code={e.response} />
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>
      ))}

      <section id="errors" aria-labelledby="api-errors-heading" className="mb-8 scroll-mt-24 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
        <h2 id="api-errors-heading" className="text-sm font-semibold text-slate-900">Error codes</h2>
        <p className="mt-1 text-sm text-slate-600">Branch on <code className="rounded bg-slate-100 px-1 font-mono text-[12px]">error.code</code>; the message is for people and may change.</p>
        <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
              <tr><th scope="col" className="px-3 py-2">HTTP</th><th scope="col" className="px-3 py-2">Code</th><th scope="col" className="px-3 py-2">When</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {PUBLIC_API_ERRORS.map((e) => (
                <tr key={`${e.status}-${e.code}`}>
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-[13px] text-slate-700">{e.status}</td>
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-[13px] text-slate-900">{e.code}</td>
                  <td className="px-3 py-2 text-slate-600">{e.meaning}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section id="outgoing-webhooks" aria-labelledby="outgoing-webhooks-heading" className="mb-8 scroll-mt-24 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <h2 id="outgoing-webhooks-heading" className="text-lg font-semibold text-slate-950">Outgoing webhooks</h2>
        <p className="mt-2 text-sm text-slate-600">
          Subscribe a public HTTPS URL to platform events. Save the signing secret when you create the subscription (or make a new
          one later) and check <code>X-NexaFlow-Signature-256</code> against the raw request body before parsing JSON: it is{" "}
          <code>t=&lt;seconds&gt;,v1=&lt;hex&gt;</code>, an HMAC-SHA256 of <code>&lt;t&gt;.&lt;raw body&gt;</code>. Reject a{" "}
          <code>t</code> more than 5 minutes from now. The payload contains <code>event</code>, <code>tenantId</code>,{" "}
          <code>occurredAt</code> and <code>data</code>.
        </p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-600">
          <li><code>X-NexaFlow-Delivery</code> is the same on every retry of one delivery: use it to ignore repeats. Delivery is at least once and not in order.</li>
          <li>Answer with any 2xx within 8 seconds. Redirects count as failures. Failed deliveries are retried after 1 min, 5 min, 30 min, 2 h, 6 h and 12 h (about 21 hours).</li>
          <li>Events: {WEBHOOK_EVENTS.map((e, i) => <span key={e}>{i ? ", " : ""}<code>{e}</code></span>)}. Send test delivers a <code>TEST</code> event.</li>
          <li><code>MESSAGE_SENT</code> covers replies sent from the inbox and lead follow-ups. For chatbots, broadcasts and API sends, use <code>MESSAGE_STATUS</code>.</li>
          <li><code>APPOINTMENT_BOOKED</code> data: <code>appointmentId</code>, <code>contactId</code>, <code>serviceId</code>, <code>serviceName</code>, <code>scheduledAt</code>, <code>source</code>, and who the booking is with: <code>staffUserId</code> and <code>staffName</code> (both <code>null</code> when no one is assigned).</li>
        </ul>
        {user.role === "BUSINESS_ADMIN" && <Link href="/webhooks" className={`${SECTION_LINK} mt-3 max-w-full`}>Manage outgoing webhooks and delivery logs</Link>}
        <div className="mt-3">
          <CodeBlock code={VERIFY_WEBHOOK} />
        </div>
      </section>
    </DashboardShell>
  );
}
