"use client";

// Public API reference (parity gap: developer docs). Documents the REAL
// endpoints in apps/api/src/routes/public-api.routes.ts, mounted at
// /api/public/v1 and authenticated with a tenant API key. Static reference
// content only — no backend calls beyond what DashboardShell needs.

import { useState } from "react";
import Link from "next/link";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { API_BASE } from "../../src/lib/api";

const BASE = `${API_BASE}/api/public/v1`;
const VERIFY_WEBHOOK = `import { createHmac, timingSafeEqual } from "node:crypto";

export function verifyWebhook(rawBody, signature, secret) {
  if (typeof signature !== "string" || !/^sha256=[a-f0-9]{64}$/.test(signature)) return false;
  const digest = createHmac("sha256", secret).update(rawBody).digest("hex");
  const expected = Buffer.from("sha256=" + digest, "ascii");
  return timingSafeEqual(expected, Buffer.from(signature, "ascii"));
}`;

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
    blurb: "Send template messages and start chatbot flows.",
    endpoints: [
      {
        method: "POST",
        path: "/messages/template",
        title: "Send a template message",
        desc: "Send an approved WhatsApp template to a phone number. Creates the contact if new.",
        body: [
          { name: "phoneNumber", type: "string", required: true, note: "E.164 recipient." },
          { name: "templateName", type: "string", required: true, note: "Approved template name." },
          { name: "languageCode", type: "string", note: "Default \"en\"." },
          { name: "bodyParams", type: "string[]", note: "Ordered body placeholders." },
          { name: "name", type: "string", note: "Display name if the number is new." },
        ],
        curl: `curl -X POST ${BASE}/messages/template \\\n  -H "Authorization: Bearer $NEXAFLOW_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"phoneNumber":"+919876543210","templateName":"order_update","languageCode":"en","bodyParams":["#1234","shipped"]}'`,
        response: `{ "success": true, "data": { "messageId": "…", "metaMessageId": "wamid.…", "contactId": "…", "conversationId": "…" } }`,
      },
      {
        method: "POST",
        path: "/flows/trigger",
        title: "Trigger a chatbot flow",
        desc: "Start a published flow for a contact (by id or phone). Provide one of contactId / phoneNumber.",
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
        desc: "Queue a published flow for an existing contact. The first acceptance returns 202. Retrying the same event for the same contact and target returns 200 with the original run ID.",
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
      return "bg-indigo-100 text-indigo-800";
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
        className="absolute right-2 top-2 rounded border border-slate-600 bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
      >
        {copyState === "copied" ? "Copied" : "Copy"}
      </button>
      <pre className="overflow-x-auto rounded-lg bg-slate-900 p-3 pt-9 text-[12.5px] leading-relaxed text-slate-100">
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
    return <div className="p-10 text-sm text-slate-500">Loading…</div>;
  }

  return (
    <DashboardShell user={user} signOut={signOut}>
      <header className="mb-6">
        <p className="text-sm font-semibold text-[#5147c3]">Developer</p>
        <h1 className="nx-display mt-1 text-3xl font-semibold tracking-tight text-slate-950">API reference</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-600">
          Programmatic access to contacts, leads, conversations, template
          messaging and chatbot flows. Try the read-only API key check before sending a message.
        </p>
        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold text-[#5147c3]">
          {user.role === "BUSINESS_ADMIN" && <Link href="/developer" className="hover:underline">Manage API keys and download OpenAPI</Link>}
          <Link href="/docs#api" className="hover:underline">Integration quickstart</Link>
          <Link href="/docs#incoming-webhook" className="hover:underline">Incoming webhook guide</Link>
        </div>
      </header>

      <nav aria-label="API reference sections" className="mb-6 flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-3 text-sm">
        <a href="#authentication" className="rounded-md px-2.5 py-1.5 font-medium text-[#5147c3] hover:bg-[#eeedff]">Authentication</a>
        {GROUPS.map(({ id, group }) => (
          <a key={id} href={`#${id}`} className="rounded-md px-2.5 py-1.5 font-medium text-[#5147c3] hover:bg-[#eeedff]">{group}</a>
        ))}
        <a href="#outgoing-webhooks" className="rounded-md px-2.5 py-1.5 font-medium text-[#5147c3] hover:bg-[#eeedff]">Outgoing webhooks</a>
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
                    <CodeBlock code={e.curl} />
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

      <section id="outgoing-webhooks" aria-labelledby="outgoing-webhooks-heading" className="mb-8 scroll-mt-24 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <h2 id="outgoing-webhooks-heading" className="text-lg font-semibold text-slate-950">Outgoing webhooks</h2>
        <p className="mt-2 text-sm text-slate-600">
          Subscribe a public HTTPS URL to platform events. Save the signing secret when you create the subscription and verify
          the raw request body against the <code>X-NexaFlow-Signature</code> header before parsing JSON. The payload contains
          <code className="ml-1">event</code>, <code>tenantId</code>, <code>occurredAt</code> and <code>data</code>.
        </p>
        <p className="mt-2 text-sm text-slate-600">A failed delivery may be retried. Make event handling safe to repeat.</p>
        {user.role === "BUSINESS_ADMIN" && <Link href="/webhooks" className="mt-3 inline-block text-sm font-semibold text-[#5147c3] hover:underline">Manage outgoing webhooks and delivery logs</Link>}
        <div className="mt-3">
          <CodeBlock code={VERIFY_WEBHOOK} />
        </div>
      </section>
    </DashboardShell>
  );
}
