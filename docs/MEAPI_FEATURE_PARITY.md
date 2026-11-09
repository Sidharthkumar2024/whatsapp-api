# MeAPI feature comparison and NexaFlow completion checklist

Reviewed 9 November 2026. **Present** means there is a source path to exercise. **Partial** means the source covers some of the reference behavior. Provider acceptance is a separate check. The configured blueprint PDF was unavailable at its local path, so the scope here uses the repository's [blueprint audit](./BLUEPRINT_PHASE_AUDIT.md) and MeAPI's published feature guides.

## Core and portals

| Reference capability | NexaFlow surface and status | Remaining acceptance or implementation |
| --- | --- | --- |
| Business login, team login, and account management | Present. Auth API, business dashboard, team and agent routes. | Exercise invited and disabled users, sign-out, two-factor login and role changes across web and mobile. |
| Official Meta onboarding and direct billing | Present for a verified primary number. `/whatsapp-settings` handles signup, registration, payment status and the WhatsApp Manager link. | Complete Meta app review and a live signed-webhook and billing pilot. Add and verify coexistence and multiple Embedded Signup numbers separately. |
| Separate inbox per number and combined inbox | Partial. `/inbox`, `/agent/inbox`, WABA number records and number filters exist. Signed inbound messages and direct text/template logging match the actual WhatsApp number. | Exercise live sender, status, media and routing. Extend number-specific logging checks to campaigns, drips, follow-ups and missed-call sends. |
| Agent roles, team assignment, permissions and performance | Present. Team settings, inbox, tasks, leads and reports. Inbox reads, conversation actions, realtime and message previews respect assignment. Agents can update only tasks still assigned to them. | Exercise reassignment in two simultaneous browser sessions and verify native push with real devices. |
| Saved replies, chat status, satisfaction and support | Present. Inbox macros and statuses, CSAT/NPS, help center and support surfaces. | Exercise customer survey delivery, escalation and ticket replies end to end. |
| Contacts, tags, custom fields, import/export and segmentation | Present. `/contacts`, contact groups and contact segments. Incoming STOP saves opt-out before automation can reply. | Verify duplicate import, opt-out across remaining outbound workflows, export access and segment membership. |
| Sales pipeline and deal automation | Present. `/leads`, agent leads, stages, follow-up scheduler and a lead stage change trigger. A local API update started one flow; saving the same stage did not repeat it. | Exercise the same operation from both portal surfaces and test simultaneous updates in a browser. |
| Meta template management and starter library | Present. `/templates` and template create, sync and approval status. | Compare localized starter library coverage and run Meta approval, rejection and resync. |
| Broadcasts, schedules, recurring broadcasts and A/B tests | Partial. Campaign schedule, audience, retry and A/B lifecycle exist. | Add or verify operator-configured recurring broadcasts. Exercise concurrency, holdout groups, delivery and reporting. |
| Reports and exports | Present. `/reports/*`, analytics and scheduled report jobs. | Check date filters, tenant boundaries, attribution and provider delivery events against known fixture totals. |
| Partner accounts, customer provisioning, plan and wallet views | Present. Dashboard date ranges, customer provisioning, plan changes, suspension, reactivation and partner roles passed authenticated local checks. Customer responses exclude credential fields. | Exercise demo conversion and settlement with test providers. |
| White-label brand, domain and reseller payments | Partial. Branding, custom domains, roles and partner finance code exist. | Verify DNS and TLS, mail sender, customer billing and a partner-owned Meta app flow if included in the release. |
| Subscription, recharge and invoices | Present. Customer and partner billing surfaces. | Verify signed payment events, reconciliation, cancellation and refunds using provider test accounts. |
| Developer API and signed webhooks | Present. `/developer`, `/webhooks` and scoped public API. | Compare inbound trigger setup, event history and SDK coverage. Check retries and idempotency with a controlled receiver. |
| Chat widget, click-to-chat and QR codes | Present in source. | Verify tenant configuration and public embed across supported browsers and mobile sizes. |

References [MeAPI features](https://meapi.in/features/), [Panel tour and guides](https://meapi.in/learn/getting-started/), [Partner program](https://meapi.in/partners/), [Developer API](https://meapi.in/docs/).

## Meta onboarding, billing and role boundaries

The signed-in MeAPI owner workspace showed WhatsApp Numbers, Agents & roles, Subscription, per-number payment health, and a Move / Disconnect tab. On Add number, selecting the new-number option put the page into its Facebook popup waiting state. The owner screen offered a separate WhatsApp Business app option and an advanced access-token option. The MeAPI partner and platform operator comparisons below use published guides.

| Role | Workflow and reason | NexaFlow release status |
| --- | --- | --- |
| Platform Super Admin | Own Tech Provider onboarding, App Review, app ID, signup configuration, encrypted app secret, signed webhook, diagnostics, feature flags and escalation. This is the control plane across customers. | The WhatsApp API menu leads to the guarded Platform Settings page. The page can validate app identity and configuration. Prove permissions, live signup and webhook delivery with a pilot. Apply platform finance permissions to every wallet operation. |
| Customer Business Admin | Connect a number through Facebook, register it if required, open WhatsApp Manager to pay Meta, check number health and manage the workspace, campaigns, templates, automations and staff. | The verified primary-number path is implemented. Add and test independent account and number connections before enabling multi-number onboarding. |
| Team Admin and Agent | Give each person a sign-in, a role, an allowed set of numbers and an inbox scope. Replies use the number on that conversation. MeAPI's chat-only role defaults to own and unassigned chats within eligible numbers. | NexaFlow agents are assigned-only in the main inbox. Add allowed-number access across list, detail, assignment, search, AI, notifications and realtime. Align search, contact conversation details and AI routes with the assignment boundary. |
| Partner or reseller | Create customer workspaces, sell and collect the software plan, manage branding and handle support. Customer administrators authorize their own Meta assets and pay their Meta bills. | Customer provisioning, role isolation and suspension passed local tests. Make partner software funds changes depend on a verified payment or authorized finance action. Close unrestricted wallet adjustments, configuration, transfers and charge-handle exposure before financial acceptance. |

[MeAPI panel tour](https://meapi.in/learn/getting-started/panel-tour/) · [MeAPI roles and permissions](https://meapi.in/learn/inbox/roles-and-permissions/) · [MeAPI per-number access](https://meapi.in/learn/tutorials/one-number-agent/) · [MeAPI partner customer onboarding](https://meapi.in/learn/partners/adding-your-first-customer/)

**Billing contract.** The platform applies as a Meta Tech Provider. After approval, the customer selects their own business and WhatsApp assets in Meta's popup and adds their own payment method in WhatsApp Manager. Meta bills WhatsApp usage. NexaFlow or the reseller charges for the software plan separately through its payment provider. There is no shared credit line in this onboarding path. NexaFlow currently bypasses its message wallet only for the exact verified primary sender.

[Meta Tech Provider onboarding](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-customers-as-a-tech-provider/) · [Meta partner roles and credit lines](https://whatsappbusiness.com/partners/become-a-partner/) · [MeAPI billing split](https://meapi.in/learn/account/subscription/)

| Number choice | Correct handoff | NexaFlow release status |
| --- | --- | --- |
| Connect a new business-owned number | Open Meta Embedded Signup from the button, choose the customer's business, and complete Meta's number verification. After returning, check registration, subscribed webhook and Meta payment eligibility. | Standard popup integration and post-connection steps exist for one verified primary number. Live approval, OTP, registration, inbound delivery and billing are pending. |
| Keep a number on the WhatsApp Business app | Launch Meta's Coexistence setup, confirm on the phone with Meta's QR flow and capture the customer's history-sharing choice. Treat sync and re-connect as separate states. | The current standard signup rejects the Coexistence completion event. Add dedicated configuration, event handling, optional history and app-message sync, then pilot with an eligible number. |
| Move a number from an API provider | Check ownership and whether Meta can share the existing WhatsApp Account with the new app. Verify the new provider, billing context and inbound/outbound delivery before removing old access. Vendor inbox history, campaigns and automation stay in the old product. | Current storage and inbound routing bind a phone ID to one tenant and the direct sender uses one account. Add explicit Messaging Account routing and a guided cutover. Meta's current model does not support the old flow that transfers a number to another WhatsApp Account. |
| Get a number | A customer may obtain an eligible number from a carrier or number provider and verify it through the standard Meta setup. Meta may also offer an eligible customer its own 555 number inside Embedded Signup. A software plan's number slot counts connected numbers. | The existing virtual-number feature records numbers. Live inventory, carrier checkout and activation are pending. Show Meta's offered number only when the popup provides it. |

[MeAPI connect guide](https://meapi.in/docs/guides/connect-number/) · [MeAPI Coexistence guide](https://meapi.in/learn/connect/coexistence/) · [MeAPI number move guide](https://meapi.in/learn/connect/disconnect-or-move/) · [Meta Embedded Signup](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/overview/) · [Meta migration guidance](https://developers.facebook.com/documentation/business-messaging/whatsapp/solution-providers/support/migrating-phone-numbers-among-solution-partners-via-embedded-signup/) · [Meta number eligibility](https://developers.facebook.com/documentation/business-messaging/whatsapp/business-phone-numbers/phone-numbers/)

Meta's current account model separates the WhatsApp Account that holds the number from the Messaging Account that holds billing and templates. Meta requires the exact Messaging Account on sends when the token has access to more than one. Track this explicitly before supporting provider sharing or more than one customer billing context. The current NexaFlow popup uses the standard v4 response. A v5 upgrade also needs the new account ID arrays, role checks and matching webhook and sender context. Standard signup, Coexistence and provider cutover each need independent acceptance. [Meta account model](https://developers.facebook.com/documentation/business-messaging/whatsapp/account-model-evolution/) · [Messaging Account routing](https://developers.facebook.com/documentation/business-messaging/whatsapp/account-model-evolution/messaging/) · [Embedded Signup v5](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/version-5/)

Release order for onboarding: close the finance and agent access gaps, verify an approved Meta app with HTTPS and signed webhooks, then pilot the standard path with a customer-owned payment method. Record Meta's delivery and billing result and confirm no NexaFlow message-wallet debit for that verified sender. Validate Coexistence, provider cutover and number acquisition separately.

## Automations

| Reference capability | NexaFlow surface and status | Remaining acceptance or implementation |
| --- | --- | --- |
| Visual flow editor and starter templates | Present. `/flows`, editor, template installer, runtime and analytics. | Verify draft-to-active behavior, flow version comparison and rollback. |
| Test flows with a sample message | The simulator previews supported steps and pauses at live dependencies. It leaves execution history for live runs. | Add multi-turn simulated replies, mocked external responses and broader step previews as needed. |
| Incoming message, keyword, ad referral, first message, outside business hours, unmatched message, tag, deal created, deal stage changed, manual | Present as flow triggers. Inbound precedence is keyword, ad referral, first message, outside business hours, general message, unmatched message, then AI. First message is evaluated per contact and receiving number across closed and open threads. Outside hours uses the workspace schedule when the API accepts the message. | Add holiday overrides and confirm remaining delayed flow behavior with the worker running. Exercise a real click-to-WhatsApp referral. |
| Form submitted | The visual flow can start from a captured WhatsApp form submission. The saved answers are available as flow variables. | Verify a signed Meta delivery on a real test number and a configured form. |
| WhatsApp opt-in restored | Contacts Re-opt-in requires operator confirmation of customer consent and the current opt-out record. A successful transition starts the flow once. | Add initial opt-in sources with explicit consent capture and exercise live messaging after consent is restored. |
| Order created and order status changed | A saved NexaFlow order with a linked contact can start a flow. Operators can link a contact from the Orders form. Status changes provide the prior and saved status. | Verify store-generated orders when the commerce connectors are ready. Add a separate provider-confirmed payment event. |
| No reply, scheduled dates, provider-confirmed payment and incoming webhook | Partial. Several underlying event sources and workers exist. The visual flow trigger catalog does not expose each of these events. | Add the missing triggers, including retry and deduplication checks for external events. |
| Text, template, media, list, buttons, CTA, product, payment, form, delay, condition, switch, filter and handoff steps | Present in the node registry. Some require external services. | Compare and implement missing media, data, branching and control steps. Validate each with representative inputs and provider tests where applicable. |
| Welcome and away messages, drips, reminders and business hours | Partial. Conversation automation rules, business-hours configuration, drip and appointment workers exist. | Compare the reference's built-in per-number controls, holiday handling and reminder failure visibility. |
| AI reply, classification, summaries and knowledge | Present in source. AI nodes, agents and knowledge tools exist. | Verify configured provider, source-backed answers, escalation, consent and usage limits. |
| WhatsApp Flows and native forms | Present. Create, publish, send and capture results. | Verify Meta approval, correct contact and number, and delivery and answer capture. |

Reference [MeAPI automation guide](https://meapi.in/learn/automation/).

## Mobile and commerce sequence

| Workstream | Existing implementation | Remaining work |
| --- | --- | --- |
| Android and iOS native apps | `apps/mobile` contains a shared Expo app with login, inbox, conversation actions, offline text outbox, assigned tasks and device push wiring. | Add the remaining mobile workflows. Verify real devices, notification permissions, APNs and Firebase delivery, deep links, app backgrounding, signing and APK/AAB or iOS distribution. |
| Mobile reference | MeAPI documents an Android APK and an iPhone Home Screen web install. | NexaFlow's requested native iOS release needs its own signed build and device acceptance. |
| Commerce and chat payments | `/commerce`, order and catalog surfaces, payment links and commerce event code exist. Local PostgreSQL checks covered order tenant boundaries and concurrent status changes. | Verify product availability, opt-in, duplicate order events and paid-provider delivery. |
| Existing Shopify and WooCommerce connectors | Store connection and webhook adapters exist. Shopify events can apply contact tags and start automations. | Verify store binding and event deduplication per order, add fulfillment/status mapping, delay and cancel abandoned-checkout reminders, and verify actual order sync. |
| Shopify Admin app | Separate release milestone. | Build managed install and embedded authentication, secure store-to-tenant linking, minimum scopes, real GraphQL order reads, event subscriptions, uninstall and privacy requests. Test on an authorized development store before distribution. |
| Zoho, Google Sheets, and automation tools | Existing connectors and webhook entry points. Zoho enforces approved regional origins, does not follow redirects and resolves the correct access token for CRM sync. | Verify OAuth refresh with a real Zoho test account, sync pagination, supported mappings, retries and record-level errors. |

References [MeAPI mobile](https://meapi.in/app/), [MeAPI integrations](https://meapi.in/learn/integrations/), [Shopify app authentication](https://shopify.dev/docs/apps/build/authentication-authorization/cli-app-authentication), [Shopify webhooks](https://shopify.dev/docs/apps/build/webhooks).

Release order is core and portal workflows, automation acceptance, Android and iOS device acceptance, then the Shopify Admin app. Live launch also needs GitHub publishing, CI, HTTPS staging, approved Meta configuration and a completed customer billing pilot.

## Local verification for the inbox and mobile checkpoint

- API production compilation, 269 Vitest suites with 2,258 tests, and Next.js production build with 186 generated pages passed. The standalone web smoke returned HTTP 200 for the home page, both flow screens, the partner dashboard and the flow JavaScript assets.
- With local PostgreSQL and Redis, signed webhook requests exercised inbound number isolation, invalid-signature rejection, automation precedence and concurrent replay. Direct-send persistence checks covered the actual sender, concurrent logging, number rotation and a foreign tenant contact.
- Twelve concurrent signed STOP replay cases each kept one inbound message and one closed thread. Opt-out was saved once, and no inbox rule or visual flow ran for those messages.
- Authenticated local API and browser checks covered the flow preview, partner date ranges and error recovery, lead stage deduplication and task access after reassignment. Commerce checks covered scoped orders and status updates.
- Mobile TypeScript, targeted lint, 26 Jest tests and JavaScript exports for Android, iOS and web passed. Browser checks used test API responses for task error/retry, status changes and role gating. Native signing, physical devices, Apple/Google distribution and provider push were outside this run.

## Local verification for the automation and partner checkpoint

- API production compilation, 271 Vitest suites with 2,281 tests and the Next.js production build with 186 pages passed. The standalone smoke covered Orders, Flows, the flow editor, Contacts and Partner Customers.
- Signed local WhatsApp deliveries covered trigger precedence, open, closed and disabled schedules, concurrent first messages, independent receiving numbers, opt-out, replay, and first media. The isolated fixture recorded zero outbound messages.
- Authenticated local HTTP tests with PostgreSQL and Redis covered concurrent consent confirmation, a stale confirmation after a newer STOP, linked and anonymous orders, tenant boundaries, and concurrent order status changes. The browser test confirmed contact selection and the linked order payload using test responses.
- Partner provisioning passed with isolated PostgreSQL and Redis. The new customer could sign in to its workspace. Other partners and staff could not manage it. Concurrent duplicate invitations and plan changes left one customer and one active subscription. Suspension revoked cached workspace access and reactivation restored it.
- A local Chrome check exercised partner sign-in, customer creation, the displayed customer login link, the new customer's dashboard, and the staff access screen.
