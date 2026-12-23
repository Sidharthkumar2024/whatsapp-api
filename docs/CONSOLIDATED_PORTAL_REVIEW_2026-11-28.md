# Nexa Flow portal review

> Historical review. The 3 December follow-up below supersedes individual gap
> statements in this older candidate; it does not establish production parity.
>
> See the [current implementation and acceptance record](REFERENCE_COMPLETION_2026-12-03.md)
> for the completed controls, combined verification and remaining local features.
>
> Social Grid/Table, Preview, Clone and draft Edit/reschedule now have local
> API, database and browser acceptance: [control checklist](SOCIAL_PUBLISHING_CONTROLS.md).
> Native visual chatbot channel selection now has explicit save/reload,
> configuration conflict and session checks: [controls](NATIVE_FLOW_CHANNEL_CONTROLS.md).
> Email visual content, durable campaigns, SMS templates/schedules, Inbox
> commerce and supported channel/connector plan enforcement have separate local
> acceptance in that record. They are not inferred from visible buttons.

Reviewed the local release candidate `fadc1448` on 28 November 2026. Customer, Super Admin, Partner and Agent opened with their correct roles in the local sample environment. The table records UI and test evidence. The final section identifies the separate live acceptance checks.

## Local follow-up

- Comment to DM now opens a searchable rule list with channel and status filters, recorded counts, create/edit, enable and delete. The separate rule editor includes explicit post scope and a reply preview.
- Payment Gateways now uses readable tax, email and gateway controls under light and dark preferences. The tax card uses a one-line description. Finance save behaviour was exercised in fixtures.
- Social Publishing has post filters, counts, an upcoming schedule view and Facebook/Instagram publisher controls. Historical posts for other platforms remain visible.
- Calling has a saved-status Live Monitor and searchable Call Logs with filtered CSV. Existing provider setup is available. Voice Campaigns, live supervisor audio and live AI calling remain open.
- Website chat renders in an isolated, read-only preview. Changing the greeting preserves the portal header. Empty Inbox text follows the selected channel.

These follow-up changes were verified locally. The original comparison below records the issues as found. [Portal feature scope](PORTAL_FEATURE_SCOPE_2026-11-28.md)

## Customer

| Screen | Local evidence | Work remaining |
|---|---|---|
| Inbox | All channels, WhatsApp, Instagram, Messenger and Website chat could be selected. Assignment, search and status filters were present. Channel-off tests previously verified server-side send restrictions and retained history. | The empty Instagram and Website chat views still refer to incoming WhatsApp messages. Add catalog selection inside the composer. Telegram and two-way SMS and email require separate transports. |
| Website live chat | Widget title, greeting, colour, position, preview and embed code were visible. Changing the greeting made the header Search button disappear in the browser. | Scope preview cleanup to the widget's own elements. Recheck edits and refresh while the portal header remains usable. |
| Chats by label | Sample chats were grouped into label columns. The board explains how it relates to Sales pipeline. | Add an Open chat action and a keyboard and touch alternative to dragging a card. |
| Team tasks | The form had a title, assignee, priority and date. The list had To do, In progress and Done filters. | Align the screen title with the Team tasks navigation label. Creation and status updates were outside this read-only review. |
| Agents & roles | The member list, search, role and primary-team controls, and Teams and Workforce tabs were visible. | Verify member invitation, role changes and workforce updates with write-enabled test fixtures before release. |
| Instagram and Facebook automation | The comment form offered platform and post scope, keyword or AI intent matching, private and public replies, an optional WhatsApp link and a keyword test. | Add Comment to DM → published chatbot. Verify provider setup and delivery with authorized accounts. |
| Social publishing | The page showed account connection, post composition, draft and schedule controls. The dispatcher supports Facebook and Instagram. | Align the platform selector with supported publishers. Add channel and status filters, counts and calendar access. |
| SMS | The page offered provider settings, test send, segment broadcast and recent messages. | Verify provider delivery separately. Two-way messaging needs inbound events and an Inbox thread. |
| Email marketing | The page offered segment selection, subject and body, and Send campaign. | Add a preview, reusable templates and campaign history. Receiving email in Inbox is a separate workflow. |
| Ads Planner, Meta Ads and Google Ads | The planner offered goal, audience, budget, creative and review. Separate Meta and Google pages offered account connection and reporting. | Live publication and campaign lifecycle remain incomplete. Run provider acceptance with a test account before offering a launch action. |

## Super Admin

| Area | Local evidence | Work remaining |
|---|---|---|
| Account and channel controls | The Super Admin dashboard opened in the correct role. The candidate combines channel switches with tenant and product access and has local tests for retained history and blocked sends. | Add per-plan channel entitlements and connection limits where required. WhatsOmni also exposes a platform-level choice between embedded signup and manual provider credentials. |
| Plans and billing | Plan limits, customer billing, checkout tax and SwiftUPI paths are covered by the release checks. Pricing, wholesale and retail amounts come from their existing configured sources. | Compare and implement missing quotas for automation, commerce, voice, API usage and supported integrations. Verify an actual settled checkout separately. |
| Operations and support | Super Admin navigation exposes customers, partners, WhatsApp setup, plans and billing, and operations. Shared chatbot starter draft, edit and publish controls are restored. Customer and Super Admin support fixtures verified open-thread refresh. | Verify production role access and live support reply delivery during release acceptance. |

## Partner, Reseller and White-label

| Area | Local evidence | Work remaining |
|---|---|---|
| Partner portal and reseller billing | The Partner dashboard opened with sample client health and plans. Resellers use the platform catalog and see their wholesale charges. White-label owners can publish offers under their own brand and set retail prices. Tests covered a single credit for duplicate payment confirmation and quote review after a price change. | Verify reseller and White-label purchases in separate live accounts. Confirm a settled SwiftUPI recharge and an actual customer checkout. |
| White-label setup | The candidate gates setup on the first paid term. It checks domain ownership, DNS, TLS and route readiness before showing the branded link, and uses saved SMTP for branded mail. | Verify DNS, SSL, branded customer sign-in and SMTP delivery together on a real partner hostname. |
| ₹35,000 branded Android add-on | Local fixtures exercised payment through a durable build request and published download visibility. The separate purchase, stable signing identity and retry on the same order are implemented in the candidate. | Verify the production runner, Firebase app registration, verified payment, and download from the partner's own domain. |

## Agent

My Queue and urgent conversations opened with the Agent sample account. Local tests covered role routing and permitted conversation access. The read-only preview displayed **Availability unavailable**. Test availability updates, assignment, replies and task completion separately against a write-enabled test account.

## Integrations

The catalog showed Shopify, WooCommerce, Shiprocket, HubSpot, Zoho CRM, Google Sheets, Google Calendar, Zapier, Make, n8n and Custom Webhook. Shopify setup and catalog import have local verification. Continuous Shopify product and stock sync remains a gap. Salesforce, Zoom and Teams were absent from the local catalog. Telegram and two-way SMS and email belong to Inbox transport work.

## Android and release acceptance

- The signed Nexa Flow preview APK `0.2.5` has verified package and signer compatibility with `0.2.4`. It needs a physical-device update, Welcome swipe, first-open permission and WhatsApp background push check. Release the matching channel-control API before publishing the new APK.
- The recorded candidate checks include 168 targeted browser scenarios, 4,329 API/Web test passes, and fresh and existing database migration rehearsals. The latest Customer inspection reproduced the two UI defects above despite that targeted coverage.
- Deployment and VPS cleanup remain open for this candidate. The last release review recorded rejected SSH authentication. Obtain current disk figures and check release readiness once authenticated VPS access is available.

## Implementation order

1. Restore Website chat preview isolation and correct the Inbox empty states.
2. Align board, task, Social publishing and Email marketing controls with the rest of the portal. Connect Comment to DM to an authorized published chatbot.
3. Close Shopify sync, channel and integration gaps with explicit provider and permission checks. Connect new plan limits to their server enforcement before exposing them in pricing.
4. Verify live billing, domains, branded APK creation, Ads provider operations and Android push as independent acceptance flows.

[WhatsOmni screen and control audit](WHATSOMNI_CONTROL_AUDIT_2026-11-27.md) · [Local release verification](PORTAL_RELEASE_VERIFICATION_2026-11-27.md) · [Android build verification](MOBILE_CHANNEL_REVIEW_2026-11-27.md)
