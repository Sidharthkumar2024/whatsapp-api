# Instagram DM chatbot workspace — 5 December 2026

`/instagram/chatbots` provides a dedicated entry for conversations started in Instagram DMs. `/instagram` remains the separate Comment to DM rules workflow. Both link through the shared Automation navigation; the page does not add another flow or AI editor.

## Existing supported path, verified in source

The signed Instagram webhook ingests incoming DMs through `channelIngest.service.ts` and records a durable native reply job. `nativeFlowRouter.service.ts` routes eligible messages to existing active, published flows assigned to the receiving Instagram account. It can continue a waiting conversation or match supported message, keyword, first-message and business-hours triggers. The saved AI binding is a fallback when no visual flow owns the turn. Comment-to-DM continuation routing remains separate.

Existing runtime checks include tenant and receiving-account identity, credential fingerprints, trusted inbound timestamps, duplicate delivery prevention, the Instagram reply window, Inbox pause and human ownership. Native sends keep their existing unknown-delivery handling. The workspace does not modify these services or claim that a provider reply was tested.

The former `/instagram` DM-keyword rule editor did not route these native conversations: the signed webhook called `processInstagramEvents` for ingestion but did not dispatch its returned legacy rule matches. New rule and keyword-test triggers are now comment-only. Saved legacy DM records remain in a separate read-only review section, are excluded from enabled comment-rule metrics and retain explicit confirmed deletion. Their old saved enabled flag is not presented as live automation. No records are deleted by opening the page or applying this change.

## Workspace behavior

- Visual and AI paths use their existing feature, product and role permissions. An unavailable path does not fetch its protected data.
- Account labels and availability come from existing channel-options endpoints. “Settings available” is saved configuration, not Meta approval or live-delivery proof.
- The default “Instagram chatbots & new drafts” list shows Instagram assignments, explicitly prepared Instagram drafts and unassigned drafts with WhatsApp off. The separate “All workspace chatbots” scope includes existing WhatsApp and other-channel flows for reuse. Existing records remain untouched. Newly created Instagram drafts stay visible before account assignment; real enabled channel badges remain separate from draft intent.
- A Business Admin can explicitly create a named text-reply draft using `POST /flows`. It sends `isActive:false`, `isPublished:false` and `whatsappEnabled:false`. Publishing and assigning a channel remain separate actions. The current Team Lead base role supports permitted AI-agent bindings, not visual-flow management; custom permissions cannot expand that base role. Team Leads receive no visual-flow reads, create control or editor link here.
- Reply-channel panels reuse the existing `FlowChannelBindings` and `AiAgentChannelBindings` components, including their complete saved settings. The flow panel retains its revision check, WhatsApp selection and other enabled native channels; the AI panel retains other selected native channels.
- Switching between Visual and AI views retains mounted drafts and channel selections. Selecting another bot asks before discarding its open channel panel. Refreshing the visual listing retains the selected panel rather than remounting it.
- Native content limits come from the capability endpoint. WhatsApp templates, forms and catalogs are not offered as Instagram content.

## Verification status and limits

Root accepted shared build **`8ZLjXkunC9AjAt0vg1rEI`** with all 167 related
browser cases passing, including these 15 and the legacy/comment regressions.
Normal-login Visual/AI views passed both themes at 390/1440px without writes or
client errors. See [shared acceptance](FRESH_MARKETING_CHATBOTS_2026-12-05.md).

The new browser fixture file is `apps/web/e2e/instagram-chatbots.spec.ts`. Its 15 cases cover explicit inactive draft creation, failed-save input preservation, channel/product/permission gates, Team Lead entry points, unrelated binding preservation, no effects on opening, failed reads, late account responses and mobile/desktop themes. The existing Instagram automation suite now checks the new DM entry point and separately verifies legacy-record review, honest counts, preserved comment actions and confirmed deletion. These cases were authored for the root's shared runner; no test runner, compiler, server restart or provider operation was executed by this owner.

No new backend endpoint, schema, provider adapter or webhook operation was required. Live Instagram permission approval, webhook installation, real DMs, AI provider readiness and production behavior still require their existing authorized integration checks. The page is a discoverability and configuration change, not evidence of completed Meta onboarding or live delivery.
