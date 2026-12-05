# Nexa Flow product scope — 4 December 2026

## Current local acceptance — 5 December 2026

Final shared Calling-guide build: **`i525bEoExkYPu9elVf4Hd`**. Exact build/source hashes are recorded in the
[pre-deployment completion report](PRE_DEPLOY_COMPLETION_2026-12-05.md) and
[accepted verification receipt](../outputs/pre-deploy-completion-2026-12-05/accepted-verification.json).
The accepted checks below are separate results, not totals to add to older
or overlapping candidate runs.

| Check | Accepted local result |
|---|---|
| API, Node 24 | **5,695 passed, 0 failed, 238 guarded skips; 5,933 total**. Skips are explicit guarded coverage, not passed cases. |
| Real PostgreSQL marketing | **30/30 passed**. The production migration path was rehearsed on a fresh disposable local database with zero schema drift; the database was cleaned up. No production database was migrated. |
| Browser | **266/266 passed**, zero skips, flaky cases, retries or runner errors. |
| Normal local login | **64 observed states**, no document overflow, client errors or non-authentication writes. |
| Separate actual Website Chat worker check | **Two BullMQ jobs and two replies**, including published-version pinning; controlled records were cleaned up and the prior queue/scheduler state restored. |
| Android | **179 tests passed**; preview **0.2.6 / code 7** APK accepted. This does not establish physical-device or native iPhone acceptance. |

Native Twilio setup/transport and scheduling validation, Email sender readiness,
real Meta account daily metrics, shared API/worker OAuth/flags/media configuration,
and seven Learn/developer channel guides are complete for this local scope.
No external provider action, production release, commit or push was performed.

Current sample prerequisites remain explicit: SMS is disabled without
credentials; Email reports `TRANSPORT_NOT_CONFIGURED`; Instagram has zero
connections; YouTube setup returns 404 for missing product provisioning. A
private test mobile number and mailbox were supplied, but no Instagram/YouTube
target or physical device was supplied. These local results do not prove carrier
or mailbox delivery, provider OAuth/DM/reply acceptance, deployment or the
broader historical blueprint/reference backlog.

Earlier dated evidence below is retained with its original candidate and
scope; this section supersedes its old pending status for the work above.

## Name and positioning

Public product: **Nexa Flow by Nexadly**. Operator: **Nexadly Technologies Private
Limited**. The product description is **AI-powered customer automation platform**,
with WhatsApp as its core. This describes the expanded scope without adopting a
new product or company name. Partner workspaces retain their own saved branding.

## Portals and product areas

| Surface | Scope |
| --- | --- |
| Customer workspace | WhatsApp onboarding, Inbox, contacts, templates, campaigns, CRM, AI agents, visual workflows, forms, connected social channels, Comment to DM, Social Publishing, Email/SMS marketing, commerce, integrations, reports and software billing. Availability follows the workspace's plan, connections, enabled modules and member permissions. |
| Agent workspace | Assigned Inbox, tasks and leads, with the same number, chat and custom-role boundaries as the API. |
| Super Admin | Customers and partners, onboarding configuration, plans, support, platform health, audit and staff controls. |
| Partner / white label | Customer provisioning, plan and partner finance workflows, team, branding, domains, sender settings and branded portal preparation. |
| Mobile | Inbox access and the documented Android/iOS delivery scope. Native distribution, background calling and real-device acceptance have their own release evidence. |

The direct Meta connection model is unchanged: customers manage their WhatsApp
usage payment method at Meta. Software subscriptions and partner finances are
separate. Adding Ads setup does not create a platform credit line or publish a
paid advertisement.

## Historical candidate evidence and work in progress

Earlier local candidate: **`8ZLjXkunC9AjAt0vg1rEI`**. Fresh SMS/Email marketing,
dedicated Instagram visual/AI DM chatbots and YouTube Videos/Shorts publishing,
public keyword comments and live keyword chat workflows passed **167/167 browser
cases**, with zero skips/flakes/failures/retries/runner errors. Separate API
checks passed 166/166; real disposable PostgreSQL checks passed 8/8. Normal
password login covered 40 actual views without document overflow/client errors
or non-auth writes. Protected preview data is unchanged. See
[fresh marketing/chatbot acceptance](FRESH_MARKETING_CHATBOTS_2026-12-05.md).
Live provider activation, production deployment and native Safari acceptance
remain separate; actual account/product setup is unavailable and effect flags
stay off. Prior overlapping counts below are not added.

Previous local candidate: **`V45vYeEdlrxecGBMoPC1m`**. The additional Catalog,
Orders, Stores and SMS screenshot slice passed **64/64 related browser cases**
with no skips/flakes/failures/runner errors. Normal customer login covered 28
actual desktop/mobile light/dark views without document overflow/client errors
or non-auth mutation attempts. Build/TypeScript and scoped lint passed. Existing
APIs, roles, published prices and provider prerequisites are retained. The prior
Comment to DM/Channels/Social/Meta/AI batch has its own 119-case build evidence.

See [Commerce/SMS UI acceptance](COMMERCE_SMS_UI_ALIGNMENT_2026-12-05.md),
[prior screenshot UI acceptance](SCREENSHOT_UI_ALIGNMENT_2026-12-04.md) and
[current verification](CURRENT_LOCAL_VERIFICATION_2026-12-04.md) for final build,
synthetic vs actual captures, native Safari timeout and backend gaps. Earlier
119/107/111/743 batches and the older table below retain separate historical scope;
no combined total or all-provider claim is implied. Meta/OTP remains deferred.

| Area | Verified evidence in this pass | Remaining work or limitation |
| --- | --- | --- |
| Portal screen coverage | Normal local password login and 136 role/page combinations; no client exceptions in the recorded sweep. | Page loading alone does not establish every button's outcome or provider parity. See the actual screen sweep. |
| Expanded browser acceptance | Final 658/658 passed with zero skipped, flaky, failed cases or runner errors, superseding intermediate 649/657 and 657/658 runs. The text-corrected production-mode local build passed; all four current portal landings reloaded successfully. | Most checks use controlled API fixtures; totals do not establish live-provider acceptance. [Durable evidence](../outputs/localhost-acceptance-2026-12-04/verification.json). |
| Temporary sign-in errors | Focused checks, independent review and 12 browser recovery cases passed, preserving credentials/drafts while protected content stays locked. Account-transition regressions passed in the final full run. | Confirmed denial still clears access; deployed-origin/provider acceptance remains separate. |
| Navigation and Drip contacts | A real broken URL was corrected to existing Contacts search. Twelve navigation/pin cases passed, including the corrected soft-navigation path; missing curated setup links retain role filtering. | Page shortcuts follow current access and do not grant API permissions. |
| Login/signup animation | Original branded panel, focus pause, keyboard, reduced-motion and hidden-tab behavior passed all five browser cases. Legible paused desktop captures are in local acceptance. | No authentication/provider capability is established by the illustration. |
| Inbox search and activity filters | 73 API checks, six real PostgreSQL predicate checks and all eight final discovery browser cases passed, including account changes. Actual local search/clear and saved Bot/ad empty states were also exercised. | The complete MeAPI Bot-status menu is not equivalent. |
| WhatsApp Ads preparation/results | Saved setup, explicit Meta handoff and first-touch results/CSV are implemented. Eleven canonical isolated-database checks and 11 browser cases passed. Actual sample-account options/results loaded with no available number and zero saved results. | Follow-up runtime remains design-only/off. No connected-account delivery or paid-ad launch is claimed. |
| Needs attention / pinned navigation | 13 summary API checks, six summary browser cases and 12 navigation/pin cases passed. Actual Customer view shows four unread chats and explicit no-subscription/setup states; Agent gets unread only. Real pin/reload/unpin also passed. | Pins are browser-local page shortcuts, not conversation pinning. |
| Agent My Queue | Shared theme tokens corrected row hover/focus. All three final appearance browser cases and 24 repeated cases passed, including light/dark contrast and keyboard checks; actual-hover screenshots are retained. | The contrast test correctly composites transparent ancestors; final local evidence is separate from remote-provider acceptance. |

## Channel automation added in the later local batch

Telegram now has verified-bot connection code, secret-authenticated durable
webhooks, private plain-text Inbox replies, scheduled sends, explicit bot-bound
AI/visual flows, STOP handling and uncertain-send handoff. YouTube has
separately authorized public keyword replies with duplicate prevention, exact
reply receipts, bounded polling and handoff. Both modules remain explicitly
off until their plan, operator, connection and provider prerequisites are met.
The actual sample has no Social Scheduling catalog entry or connected accounts;
that denial remains visible instead of being bypassed. Telegram media/groups,
LinkedIn automated member DMs and unavailable comment grants are not supplied
by these changes. Publishing schedules and automatic replies remain separate.

Super Admin shared routers and Tenant response projections now have focused
role/credential-redaction evidence. Control affordances follow the existing
API policy, including Owner-only billing subscription effects. Failed reads
keep writes locked; retry, pending drafts, actor changes and filter races have
targeted browser coverage. Actual payouts, secret reveals, invitations,
provider operations and billing changes were not run against sample accounts.

## Feature-selected software pricing

The requested direction is to select eligible features and capacity and see the
corresponding software price. The existing public plan catalog and one-time
add-on catalog do not yet provide a recurring modular quote. ProductAddOn already
provides an administrator-managed module price foundation; the new quote must
reuse suitable published catalog terms rather than inventing another price list.
The new path needs server-calculated totals,
dependency and capacity checks, versioned quotes and immutable checkout terms.
Partner-owned pricing and activation must remain separate from direct customer
checkout. The current published plan prices and existing subscriptions are not
changed by this requirement. No module price is assumed here. Meta WhatsApp
usage stays outside the software quote.

## Fresh reference controls requiring explicit tracking

MeAPI's Needs attention screen describes unread chats, failed campaign messages,
plan expiry and numbers requiring action. Its sidebar pin buttons pin **pages**.
Its Inbox shows unread-chat and assignment totals, colored avatars, and a
service-window badge. Avatar color alone does not establish sentiment or
connection health.

The inspected Bot dropdown distinguishes running, enabled, paused, agent-reply
pause, manual pause, pause until resumed, team handoff and a waiting reminder.
Bulk pause/resume and selection controls are also visible. These labels are
reference observations, not proof that each is already implemented locally.

## Release status

No production deployment, live message delivery, real ad spend, provider payment
or account-verification submission is established by this pass. Provider-backed
claims need the connected account and an observed receipt or result. Remaining
code work must stay visible alongside those external acceptance requirements.

## Related records

- [Actual local screen sweep](ACTUAL_SCREEN_SWEEP_2026-12-04.md)
- [Latest combined local verification](CURRENT_LOCAL_VERIFICATION_2026-12-04.md)
- [Final actual Super Admin controls](SUPER_ADMIN_ACTUAL_ACCEPTANCE_2026-12-04.md)
- [Current localhost acceptance](LOCALHOST_ACCEPTANCE_2026-12-04.md)
- [Screen and route inventory](SCREEN_ROUTE_INVENTORY_2026-12-04.md)
- [Auth feature preview](AUTH_FEATURE_PREVIEW_2026-12-04.md)
- [WhatsApp Ads comparison and design](MEAPI_WHATSAPP_ADS_GAP_DESIGN_2026-12-04.md)
- [MeAPI feature comparison](MEAPI_FEATURE_PARITY.md)
- [Earlier reference implementation evidence](REFERENCE_COMPLETION_2026-12-03.md)
