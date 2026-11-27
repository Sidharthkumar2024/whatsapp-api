# Channel plans and quota comparison — 27 Nov 2026

This compares the current isolated Nexa Flow source with the WhatsOmni
customer demo. Prices, configured tiers and entitlements were not changed.

## Evidence and limits

The root agent inspected the authenticated demo's
[`/billing/subscription`](https://whatsomni.ncodeslab.com/billing/subscription)
and [`/billing/upgrade`](https://whatsomni.ncodeslab.com/billing/upgrade),
including its comparison modal. These were read-only customer screens.
The Super Admin plan editor was not verified in this pass. This child had no
available IAB browser, and no native Chrome or external settings were changed.

The demo's public [homepage](https://whatsomni.ncodeslab.com/) and
[author listing](https://codecanyon.net/item/whatsomni-ai-omnichannel-messaging-crm-automation-saas-for-marketing-leads-sales-support/64974838)
advertise wider channel support. Advertising alone does not establish working
provider delivery or editable Super Admin quota controls.

The customer cards show these example channel bundles:

- Starter: WhatsApp and Telegram.
- Pro: WhatsApp, Instagram, Telegram and Email.
- Enterprise: WhatsApp, Instagram, Messenger, Telegram, SMS and Email.

The demo has inconsistencies: the INR subscription summary differs from its
USD invoice/cards, and Pro advertises ten pipelines while the comparison
shows one for every tier. Its price values and conflicting limits must not be
adopted as Nexa Flow terms. No checkout, plan update or provider send was tested.

## Current controls and gaps

| Area | Observed customer demo | Current Nexa Flow controls | Remaining product work |
|---|---|---|---|
| Channel bundles | Named channels vary by tier | Implemented Inbox channels are WhatsApp, Instagram, Facebook Messenger and Webchat. Global/account availability gates are separate from Plan. Telegram is unavailable. | A paid per-plan channel entitlement model requires explicit rules and server enforcement. Do not infer it from visible cards. |
| Connection allowance | Shared channel counts of 2 / 10 / 50 | `Plan.connectedNumberLimit` controls connected WhatsApp numbers and is checked during connection writes. | No generic connected-channel quota or Instagram/Messenger count on Plan. |
| Team and business accounts | Workspace and seat groups | `agentLimit`, contacts and partner customer-account terms exist. | No same-subscription multi-workspace quota on Plan. Partner included customer accounts are a separate commercial model. |
| Messaging and campaigns | Outbound and campaign quotas | `messageQuota` is presented as the WhatsApp safety cap; `campaignLimit` is configurable. Meta messaging charges remain separate. | Cross-channel quota units and settlement rules must be defined before adding a shared allowance. |
| Automation and AI | Flow counts, AI credits and monthly tokens | Chatbot/workflow switch and `aiCreditsPerMonth` exist. AI provider usage and spending controls remain separate. | Plan has no maximum flow count or monthly AI-token allowance. AI credits are not interchangeable with tokens. |
| CRM and live chat | Pipeline, widget and session groups | CRM, webchat and account feature access exist. | No per-plan pipeline, widget or live-chat session quota. |
| Voice | Minutes, concurrency and AI bots | Calling configuration and provider/activation controls exist. | No Plan voice allowance. A settings page does not establish full voice-AI or provider readiness. |
| Commerce | Store counts of 1 / 3 / 10 and checkout tools | Store connectors, explicit Shopify import and existing order/checkout workflows exist. | No Plan store, product or order count limit. Product import does not establish continuous stock sync. |
| Ads and API | Ads/leads and REST/webhook grouping | Ads/API plan switches, existing developer key limits and draft Ads work are separate controls. | No Plan ad-account, lead-volume or monthly API allowance. Unpublished Ads capability must not be sold as enabled. |

Source references: [Plan schema](../packages/db/prisma/schema.prisma),
[validated plan updates](../apps/api/src/routes/admin.routes.ts),
[Super Admin plan editor](../apps/web/app/billing/page.tsx),
[WhatsApp number enforcement](../apps/api/src/services/whatsappNumberEntitlement.service.ts),
[channel availability](../apps/api/src/services/channelAvailability.service.ts),
[public catalog contract](../apps/web/src/components/marketing/pricingCatalog.ts),
and [public comparison](../apps/web/src/components/marketing/PricingComparison.tsx).

## Public presentation in this slice

Pricing retains the configured catalog prices and quotas. A separate
[channel setup section](../apps/web/src/components/marketing/PublicChannelCapabilities.tsx)
explains the four implemented connectors, configuration requirements and
Telegram's unavailable state. It makes no per-tier Instagram or Telegram
promise and does not infer live global availability from static marketing.

`/plan-pricing` is the legacy planning matrix. Its own UI explicitly states
that saving the matrix does not alter published customer prices, partner fees,
wholesale charges or retail offers. Use `/billing`, Partner tiers and the
authorized White-label retail-price controls for their corresponding catalogs.

New channel quotas, package prices or provider capabilities require a separate
review of the schema, API checks, upgrades, legacy subscriptions and checkout
snapshots. No new plan or discount is inferred here. The unclear spoken
Jio/Hap/IntraCard phrase has not been assigned a product identity.
