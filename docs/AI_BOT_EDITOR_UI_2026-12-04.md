# AI bot editor UI and reference boundaries — 4 December 2026

## Final combined acceptance

The final shared build `LhqpiDMiqxak8f6BmNrMl` passed all 119 related cases,
including this module, with no failures/skips/flakes. Earlier actual captures
below retain their recorded build and sample limitations. See
[the final screenshot report](SCREENSHOT_UI_ALIGNMENT_2026-12-04.md).


## Reference mapping

The supplied WhatsOmni images show an AI chatbot configuration form, not a
visual flow canvas. The matching Nexa Flow module is `/ai-agents`. Existing
source already stores a bot name, operator description, persona, provider/model,
temperature/token limits, RAG collection/category/tag/Top K, seven allowlisted
actions and fallback. Creation saves DRAFT; publish/default/disable/archive are
separate lifecycle actions. Native reply connections use their existing separate
bindings flow after a bot exists; WhatsApp's default bot remains separate.

The reference groups basic settings, persona, knowledge, commerce tools,
channel bindings and business-hour safeguards in a wide form. The bounded UI
change makes the actual existing capabilities discoverable through seven named
sections in a wider native dialog, with responsive descriptive columns, sticky
save controls and an Advanced model disclosure. Original confirmation-only
persona starters update only persona text. Current bot fields, save body,
lifecycle, Playground and saved channel binding behavior are preserved.

The collection endpoint already exposes `_count.entries`; the editor may show
that value as saved entries. It does not claim an embedding/chunk count or live
index readiness. The existing LOOKUP_ORDER action reads workspace/customer-
linked stored orders; its old reserved-tool help is corrected. It does not
promise a live external store query.

## Backend gaps kept explicit

| Reference concept | Current contract / boundary |
|---|---|
| Product recommendations and live stock | No corresponding AiAgent allowlisted action. A UI checkbox would not implement it. |
| Cart recovery, promotion creation, direct checkout | No corresponding bot tool or saved settings contract in this module. Existing integrations elsewhere do not automatically provide these AI actions. |
| Store target, discount cap/prefix, tracking verification mode | Not fields in current CreateAgentInput/Agent contract. No placeholder enabled controls added. |
| Per-bot business-hours gate and off-hours reply | Absent from this bot schema/API. Current workspace Business Hours page documents the outside-hours flow trigger; it is not treated as a per-bot gate. |
| SMS/Email/unofficial WhatsApp bindings | Not options in AiAgentChannelBindings. Supported native options remain account/feature/permission scoped; no extra channel is silently enabled. |
| Active on creation | Nexa Flow keeps its DRAFT creation and explicit publish/connection sequence. |

Implementing these backend concepts requires separate scope, contracts,
authorization, provider evidence and acceptance. No new API/schema/provider
capability is established by this UI change.

## Verification scope

Source changes are confined to `apps/web/app/ai-agents/page.tsx`. A new
`ai-agent-layout.spec.ts` authors four controlled cases for section hierarchy,
confirmed/cancelled prompt replacement without losing other fields, save failure
and explicit retry/reload using the existing payload, and both mobile themes.
The existing bot list/channel suites remain relevant regression coverage.
Scoped React/Next lint and diff checks pass. React checklist review covers
module-level starter data/component boundaries, existing hook/persistence
semantics and accessible section/dialog names. All four new editor cases pass on build `RjvgngieNFy_Vv_MQC1u_`; existing AI
list and channel binding cases also ran without failure in the initial related
run. The overall related run is not accepted yet because separate Comment/Meta/
Social issues require correction and rerun. No real bot, provider configuration, channel binding,
public reply or existing user draft was changed during authoring.

Rollback reverts this page. There is no migration or data rollback.

## Actual local read-only views

A separate normal-password Customer session captured Comment to DM and the
new AI editor at desktop and 390-pixel mobile widths in light and dark modes
on `RjvgngieNFy_Vv_MQC1u_` (8 combinations, plus lower-editor captures). No client
exception, actual-view document overflow, blocked outgoing write or provider
action occurred. Stored flows and AI-agent list hashes match before and after.
The actual Comment workspace has no rules, so its populated table and recorded
performance visuals are tested only with synthetic data. The AI dialog opened
and cancelled without editing or saving any field. These views do not establish
live model replies, RAG relevance, tool execution or missing reference features.

[Current actual and controlled evidence](../outputs/reference-layout-2026-12-04/verification.json)
