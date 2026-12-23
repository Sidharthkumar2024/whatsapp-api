# WhatsApp Ads handoff acceptance — 4 December 2026

## Implemented slice

`/whatsapp-ads` provides a guide, saved ad setup and attribution results. The separate lead follow-up component is unavailable until its dedicated durable backend is integrated. This page prepares a customer-controlled handoff to Meta Ads Manager. Saving does not create a paid campaign, set a budget, charge a message wallet or publish a chatbot. Customers pay Meta directly.

Setup offers the currently visible WhatsApp numbers, an ad name, optional business name, a prefilled message of up to 300 characters, three original editable message suggestions and an optional existing published WhatsApp chatbot. A new chatbot link opens the existing inactive-draft editor. The selected chatbot is saved as metadata; saving never changes its triggers, bindings, publication or global routing. The page states this limitation. Copying text, opening a correctly encoded `wa.me` test link and opening Meta Ads Manager are explicit user actions. Masked phone roles receive no telephone test link.

Save and reload use dedicated `WhatsAppAdSetup` rows. Create requests carry a stable client request key and content hash; edits use an expected revision. An identical retry returns the original result, while a different intent or competing edit returns a conflict and keeps the browser draft. Saving rechecks current role, tenant and partner status, Ads access, number ownership, actual sender-credential generation and any selected chatbot. Deleted or disconnected choices remain visible in saved history with an availability warning. Audit writes share the metadata transaction and exclude the prefilled message and credentials.

Options, lists, details, save results and reports recheck the effective role and scope after asynchronous lookups. A changed number allowance, assignment scope, permission, masking/export setting or relevant feature flag fails closed; the earlier wider result is not returned.

## Results definitions

Results query actual stored WhatsApp conversation attribution, with exact inclusive-from and exclusive-to instants, a visible-number filter and Ad, Day or Platform grouping. Date grouping follows the selected valid IANA time zone. The date belongs to conversation creation. Existing storage is a conversation's first attribution snapshot; this is not a count of every later ad referral or click.

- **Business replied** means a recorded outbound timestamp exists, including human and bot replies.
- **Latest customer response** means the latest saved inbound timestamp is after the latest outbound timestamp. It is not a count of every customer reply.
- **Won-deal contacts** means a visible associated contact currently has a scoped `CLOSED_WON` CRM deal. It requires current CRM/contact access and does not establish ad causation.
- **Platform** is Unknown because the saved attribution does not establish the Facebook or Instagram placement. The source URL is not treated as proof.
- **Cost** is blank because stored ad spend is unavailable.

The snapshot limit is 10,000 visible conversations. Larger reports fail with an instruction to narrow the dates or number; partial totals are never returned. CSV applies the same number, assignment, chat-read and export restrictions, matching the applied report filters. Spreadsheet formula prefixes are neutralized. The legacy `/meta-ads/ctwa-report` route reuses this scoped service while retaining its existing response shape and `engaged` meaning.

## Local verification

- Access helper: 35 focused tests passed, including fresh revocation, canonical scope comparison, masking and safe sender options.
- Report and existing/batch sender services: 36 tests passed.
- Web helpers: 7 tests passed; web TypeScript and scoped lint passed.
- Isolated PostgreSQL plus local HTTP: 11 tests passed on the final source, including rollback on audit failure, mid-request access narrowing and the existing chatbot-permission boundary.
- Browser: all 11 WhatsApp Ads scenarios passed in the final local production-build run of 658/658, with zero skipped, flaky or failed cases and zero runner errors. The account-switch case holds the replacement identity/options and completes a late old-account save, then verifies a blank replacement setup with its own sender and no old setup requests or new-account writes. Twelve auth-recovery cases and stronger gated bot-account regressions also passed. [Durable final evidence](../outputs/localhost-acceptance-2026-12-04/verification.json).
- The root reviewer separately opened actual normal-login setup, results and follow-up states: the sample has no available connected number, zero saved-attribution conversations and an explicitly unavailable follow-up runtime. These honest states are not proof of live Meta delivery or paid-ad launch. [Local report](LOCALHOST_ACCEPTANCE_2026-12-04.md).

The final PostgreSQL acceptance used the dedicated database `nexaflow_wa_ads_20261204_b12fbeb178`, with all 93 migrations from `packages/db/prisma/production-migrations` applied to an empty database. All 11 tests passed; post-test Tenant, Contact, Message and WhatsAppAdSetup counts were zero. The exact dedicated database was then dropped, its absence verified, and its private environment/schema directory removed. The test guard accepts only loopback `nexaflow_wa_ads_*` database names; an invalid-name probe confirmed rejection before any query. Preview and shared calling databases are excluded.

The PostgreSQL acceptance creates and cleans only its own two fixture tenants. It uses the real Prisma database and router/service code with fixture authentication and feature/channel guards. External provider requests are blocked. This establishes local persistence, HTTP validation and scope behavior; it does not establish live Meta publishing, spend, delivery or complete competitor feature parity.
