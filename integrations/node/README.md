# Nexadly public API client for Node.js

Use Node.js 22 or newer on a server. Copy nexadly.mjs into your application. No package installation is needed. This client targets the hosted Nexadly API. The exact-template routes require the production Chair Manage contract.

## Preview a request locally

Run `node preview.mjs` or use the example below. Preview mode never opens a network connection. It shows the URL, method and JSON body that you supply. Use fictional data. Preview does not validate permissions, enforce all server-side schemas, simulate replies or prove delivery.

```js
import { createNexadly } from "./nexadly.mjs";

const demo = createNexadly();
const plan = await demo.conversations({active:false, page:1, limit:10});
console.log(plan);
```

## Read from your own workspace

Obtain a scoped key from Developer. Keep it in your server's secret manager. Never put it in a mobile build, browser code or source control.

```js
const client = createNexadly({preview:false, apiKey:process.env.NEXADLY_API_KEY});
const health = await client.status();
const page = await client.contacts({limit:10, page:1});
```

### Method reference

| Purpose | Methods |
| --- | --- |
| Key and numbers | status(), numbers() |
| Contacts | contacts(query), contact(id), createContact(body), updateContact(id, body) |
| Sales | leads(query), lead(id), createLead(body), updateLead(id, body) |
| Inbox | conversations(query), messages(conversationId, query) |
| WhatsApp | sendText(body), sendTemplate(body), templateProof(templateId, query), sendExactTemplate(body) |
| Automation | reminderEvent(body), triggerFlow(body), flowWebhook(body) |

Use the current workspace's Developer → OpenAPI JSON for field requirements and examples. Results include the original data and pagination fields. Contact and lead writes can start automations. Sending and automation consume live permissions and may incur provider charges. Live writes require both preview set to false and allowWrites set to true. Use the most restricted key that works. Respect contact consent, the reply window and template approval.

A NexadlyError exposes status, code and retryAfter. Timeouts, broken responses and network errors can have an unknown delivery outcome. Check the workspace before retrying. Keep the same event ID for an idempotent retry. The default timeout is 15 seconds. This library does not retry, follow redirects or store credentials on disk.

Run `node --test nexadly.test.mjs` for local checks. Tests use simulated responses and no external services.
