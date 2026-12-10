# Nexadly own-test assets and safe route recipe — 11 December 2026

This report separates source/offline validation from root's subsequent live draft creation. The child author made no live database writes or provider requests. Root's hardened maintenance operation created the nine drafts below; no Meta publication, chatbot activation or message delivery is accepted here.

## Current saved-state evidence

Root's [creation receipt](../outputs/nexadly-test-assets-2026-12-11/live-creation-receipt.json) records four DRAFT forms, four EDIT quick replies scoped to the sole saved test number, and one inactive, unpublished, WhatsApp-off visual flow. The [corrected saved-state readback](../outputs/nexadly-test-assets-2026-12-11/live-readback-receipt.json) confirms nine creation audits, the four form JSON previews, menu PAUSED, three button branches COMPLETED and a typed branch COMPLETED. Loading the actual approved own test thread satisfied the saved sender and recipient conditions. This is persisted-backend and simulator evidence, not a real Meta send.

The [independent audit](../outputs/nexadly-test-assets-2026-12-11/independent-audit.json) checked those artifacts against the exact embedded bundle and reviewed both scripts without making another live connection. It records their SHA256 hashes. Root's [maintenance script](../outputs/nexadly-test-assets-2026-12-11/create-drafts-maintenance.mjs) validates exact deployed service hashes, owner email/role/status and tenant, the sole active primary test sender, features, payloads and zero prior assets, then uses an advisory-locked transaction and transaction-backed CREATE audits. The flow stays disabled throughout. No publish, send, OAuth or session-minting call appears in the operation.

The preserved [first readback](../outputs/nexadly-test-assets-2026-12-11/first-readback-invalid-simulator-input.json) is **invalid historical evidence**: it incorrectly used `id` instead of `buttonId` for simulator replies and labeled the receipt PASS despite FAILED branches. Root corrected the verifier to use `buttonId` and explicitly require COMPLETED for all branches. Only the corrected readback linked above is accepted.

| Evidence | Accepted result | Boundary |
| --- | --- | --- |
| Child offline forms/flow/replies | 5 files, 153 tests passed; all 25 library starters validated | Prisma/provider effects mocked |
| Root live draft creation/readback | 4 forms + 4 EDIT replies + 1 disabled flow; 9 audits | No provider publication or delivery |
| Child welcome-template validation | 1 file, 33 tests passed | Payload prepared only; not saved or submitted by child |
| Instagram visual-builder UI regression | 15 cases passed, no skipped/flaky/errors, 19.3 seconds | Shared Next dev server; synthetic APIs, no live delivery |

## Exact scope

The approved workspace is `nexadly@gmail.com`, tenant `cmwaat0xk000136xqycw9sh27`, owner `cmwaat0xq000336xqiu47t2ur`. The only approved sender is test number `+15556344618`, Graph phone ID `1523821314146220`, WABA `1669898434829857`, saved WabaNumber ID `cmxhuxgko000i14pbzvyg55zt`. The approved own recipient is `+917510020067`.

[Draft payloads](../outputs/nexadly-test-assets-2026-12-11/drafts.json) contain four software-service forms, four editable quick replies and one visual menu. The flow has two mandatory `all` conditions: receiving `whatsappNumber` equals the test sender, and `contactPhone` equals the approved own recipient. No native-channel bindings are included. Other numbers, missing saved sender identities and other recipients fail these conditions.

The form names are Nexadly demo enquiry, Nexadly software quote, Nexadly support request and Nexadly callback request. They collect only relevant business requirements. None asks for passwords, OTPs, card details or API tokens. A callback or demo request does not claim a confirmed booking; a quote request does not invent a price.

## Create through the authenticated routes

Use the normal currently authenticated owner session and existing API client. Do not create or activate records by writing database fields directly. Recheck the current active owner, active workspace/parent and the exact saved primary-number identity before effects; do not substitute a different primary number if readiness fails.

| Action | Existing route | Validators, scope and audit |
| --- | --- | --- |
| List/reuse forms | `GET /api/v1/whatsapp-forms` | Auth, tenant scope and `TEAM_MANAGE` |
| Create a form draft | `POST /api/v1/whatsapp-forms` with one `forms[]` object | Route schema; `createForm` normalizes screens and validates contact mappings; `auditForm(CREATE, WhatsAppForm)` |
| Preview saved form JSON | `GET /api/v1/whatsapp-forms/:id/flow-json` | Tenant-owned form; pure `buildFlowJson`, no provider request |
| Preview unsaved form content | `POST /api/v1/whatsapp-forms/:id/flow-json` with draft content | Same ownership; renders without saving or publishing |
| List available sender scopes | `GET /api/v1/canned-replies/number-options` | Allowed saved WabaNumber IDs for the actor |
| List/reuse quick replies | `GET /api/v1/canned-replies` | Tenant, assignment and custom-role number scope |
| Create editable quick reply | `POST /api/v1/canned-replies` with one `quickReplies[]` object | `CONVERSATION_REPLY`; `stepsSchema`; `assertNumbers`; `withLegacy`; `auditChange(CREATE, CannedReply)` |
| List/reuse visual flows | `GET /api/v1/flows` | Auth, tenant scope, `requireFeature("flows")`, `FLOW_PUBLISH` |
| Create the visual draft | `POST /api/v1/flows` with `visualFlow` | `createFlowSchema`, `validateIncomingTrigger`, `validateFlowDefinition`; transaction creates inactive record; CREATE `ChatbotFlow` audit |
| Read flow and revision | `GET /api/v1/flows/:id` | Same guards and tenant ownership; use returned `editRevision` |
| Simulator | `POST /api/v1/flows/:id/test-run` | Same guards; pure `simulateFlow`; no FlowRun or provider send |
| Publish runtime version | `POST /api/v1/flows/:id/publish` with `{expectedRevision, note}` | Locked revision, release validation, bound-channel validation and `publishFlow`; UPDATE `ChatbotFlow` audit |
| Explicitly enable the guarded WhatsApp flow | `PATCH /api/v1/flows/:id` with `{isActive:true,whatsappEnabled:true,expectedRevision}` | `updateFlowDirectly`, saved definition/trigger validation, version tracking and UPDATE audit |

All three create endpoints lack an idempotency-key contract. Before creation, match exact form names, quick-reply shortcuts and flow name. Reuse only an exact matching asset in this tenant. A name collision with different content needs review. After an unconfirmed HTTP response, read the list/detail before retrying; do not blindly create duplicates. These existing route audits occur after the mutation and `logAudit` without a transaction is best effort, so a successful response does not independently prove the audit persisted. An audited maintenance operation can use `logAudit(input, tx)`, which rethrows audit failure and rolls back alongside draft creation.

The optional [normal-session client fallback](../outputs/nexadly-test-assets-2026-12-11/create-drafts.mjs) accepts `NEXADLY_DRAFT_API_ORIGIN` and an already valid `NEXADLY_DRAFT_SESSION_TOKEN` through environment variables. It never mints a session. Without `--apply` it only checks scope and lists planned drafts; with `--apply` it permits POST only to the three draft-create routes. It was syntax checked, not run against a server. Root used the separately reviewed maintenance operation described above; do not rerun either create operation against the now-populated workspace merely to repeat the test.

The four reply shortcuts are `/nexadly_demo`, `/nexadly_quote`, `/nexadly_support` and `/nexadly_callback`. Every payload uses `mode:"EDIT"` and only the saved test WabaNumber ID. A Graph phone ID is not a valid substitute for that scope. Creating these records does not send them.

## Staged flow recipe

1. Load lists and check existing exact assets. Create `visualFlow` unchanged: `isActive:false`, `isPublished:false`, **`whatsappEnabled:false`**.
2. Read back the saved definition. Assert exact keyword `nexadly test`, `keywordMatch:"exact"`, the two `all` conditions, and absence of native bindings. Read the saved revision.
3. Call `test-run` with `{triggerText:"nexadly test"}`. Expect `PAUSED`, menu buttons `demo`, `support`, `callback`.
4. Call `test-run` separately for each `{replies:[{kind:"button",nodeId:"menu",buttonId:"demo"}]}` (also `support`, `callback`), and one `{kind:"text",nodeId:"menu",text:"I need help"}`. Expect the matching message and `COMPLETED`. This previews graph branches; it does not prove inbound routing or Meta delivery.
5. Recheck the current saved sender, recipient conditions and revision, then publish with `{expectedRevision:<fresh editRevision>,note:"Own Nexadly test-number menu"}`.
6. **First publication automatically sets `isActive:true`. It preserves `whatsappEnabled:false`.** Read it back and keep WhatsApp off while checking guards. Re-read the revision before the explicit enable PATCH.
7. Enable only the exact guarded flow with a fresh revision. Test only from the approved own recipient to the approved test sender. Root must verify the stored conversation has the exact tenant, contact and saved WabaNumber ID. No general keyword activation and no native binding should be added.
8. If runtime delivery is uncertain, inspect the stored message/run; do not replay an effect blindly. Disable this test flow with a fresh revision when the supervised test ends.

`findFlowForInbound` considers active WhatsApp-enabled keyword flows, then loads conditions from the selected conversation/contact before returning a flow. `loadConditionFields` scopes its conversation read to tenant, contact, conversation ID and WHATSAPP. It rejects a saved number from another tenant and does not replace a foreign saved-number identity with the tenant primary. This was tested with database mocks; deployed code parity still needs root's read-only verification.

## Forms publication and selected-thread sending

Form drafts are tenant-owned assets without their own number binding. `getFlowsConfig` uses the tenant's primary WABA credentials. Therefore publication is permitted here only while root's current primary guard still matches the approved test WABA and number. Do not publish against a later production primary without separate authorization.

`POST /api/v1/whatsapp-forms/:id/publish` calls `setFormStatus` and Meta create/assets/publish. This is a real provider effect, separate from local draft creation. No configured Meta account gives **Published locally**, not a sendable Meta form. Actual send requires confirmed `metaFlowId` and `PUBLISHED`. A publication-unconfirmed result retains the Meta ID and locks its schema for inspection; it must not be recreated blindly.

Prefer `GET /api/v1/conversations/:ownedTestThread/published-forms`, then `POST /api/v1/conversations/:ownedTestThread/send-form` with `{formId}`. The conversations router's `id` parameter guard enforces tenant, actor assignment and number scope. `sendFormMessage` pins the saved conversation number and recipient, checks opt-out and service window, and uses that number's credentials. Avoid `/whatsapp-forms/:id/send` with only a phone/contact lookup for exact-sender testing, because that route can choose an existing contact thread or primary fallback.

Meta supports draft mode at the provider layer, but this app's form routes currently expose published-form sending only. The test WABA's publication eligibility is not established by the library or JSON preview. Meta's [Flows changelog](https://developers.facebook.com/documentation/business-messaging/whatsapp/flows/changelog/) describes business-verification and quality requirements for publication/sending. Use the actual Meta result; do not bypass verification. App-linked Meta forms intentionally remain locked and must be copied for editing, even though Meta now supports editing some newly published flows.

## Quick replies and template distinction

Saved quick replies are editable free-form or rich messages, not approved Meta templates. No `template` step type or built-in quick-reply starter library currently exists. An empty list with no saved quick replies is expected. Approved templates remain in the separate Templates/Inbox template picker. Copying an approved template's body into an editable quick reply does not bypass the WhatsApp service window. Sending remains a separate explicit Inbox action with the selected thread's current sender/window checks.

## Prepared welcome template — draft only

[Welcome template payload](../outputs/nexadly-test-assets-2026-12-11/welcome-template-draft.json) is a truthful software/demo **MARKETING** template named `nexadly_welcome_demo_en`, `templateType:"CUSTOM"`, `language:"en_US"`. The text header is Welcome to Nexadly; the body has one name variable `{{1}}`, a non-sensitive review example and a STOP opt-out instruction. Two static quick replies are Request demo and Talk to team. They do not claim a booked demo, automatic callback or automatic lead creation.

Creation uses **`POST /api/v1/templates`**, not a submit endpoint. Its existing guard is `requireAuth`, tenant scope and `TEMPLATE_SUBMIT` (`template:submit`). The route applies `createSchema`, `normalizeHeaderType`, `assertTemplateContentPolicy`, `validateTemplateButtons`, `normalizeTemplateType`, and a serializable `createLanguageDraft` check for an existing tenant/name/language combination. It stores `status:DRAFT`, `variants:[]`, no Meta ID, and writes a CREATE `WhatsAppTemplate` audit. Header/body/footer limits are 60/1024/60 characters; the name uses lowercase letters/digits/underscores. The supplied sample is `samples:{body:["Asha"]}`; header samples are unnecessary because the header has no variable.

There is no exported general template-draft creation service; the route contains persistence. If normal-session UI/API access remains unavailable, a root-authored audited maintenance draft operation must preserve those same schema/policy/duplicate checks, the existing exact owner/workspace guard and transaction-backed audit. It must not invoke `/api/v1/templates/:id/submit`, media upload, Meta fetch, approve/sync, or any send path. A draft is tenant-owned and has no number-binding field. Any eventual submission or send therefore requires a separate fresh primary-number/WABA check and actual Meta approval; this document authorizes no additional sender.

Child ran `npm run test --workspace=@nexaflow/api -- src/services/whatsappTemplate.service.test.ts`: **33 tests passed**. The new case validates this exact payload with the real content/button validators and pure Meta payload builder, including its name example and static quick replies. Building that JSON locally does not submit it. This child prepared the payload only and did not create a tenth live asset.

## Instagram visual builder

The existing path `/instagram/chatbots` already creates inactive, WhatsApp-off visual drafts and opens the shared `/flows/:id/edit` drag/drop editor. `FlowChannelBindings` assigns an available owned Instagram account explicitly after publication. The minimal UI change labels this existing row action **Open visual builder** and explains the shared editor. No new engine, extra channel entitlement, automatic publication or account assignment was added. WhatsApp-only forms/templates/catalog steps remain unavailable on Instagram.

## Offline evidence and remaining acceptance

Command run from the worktree:

```sh
npm run test --workspace=@nexaflow/api -- src/services/flow/engine.test.ts src/services/flow/conditionGroups.test.ts src/services/whatsappForm.service.test.ts src/services/quickReply.service.test.ts apps/web/src/lib/formStarters.test.ts
```

Result: **5 files, 153 tests passed**. Coverage includes all 25 starters using real server form validation/JSON generation; all four Nexadly form drafts; all four scoped editable quick replies; real flow schema and simulator branches; exact sender/contact conditions; foreign saved-number ownership, absent number and wrong recipient refusal. Prisma, provider sends and publication are mocked; this unit run created no live record. Root's later persisted-draft evidence is separate above.

The Instagram e2e regression adds shared-editor href/label assertions while retaining existing no-write, role, draft-preservation, account-change and channel-binding checks. Its [durable browser receipt](../outputs/nexadly-test-assets-2026-12-11/instagram-browser-receipt.json) records **15 passed**, no skipped/flaky/errors, on `http://127.0.0.1:4317` with one worker and all API responses mocked. The run includes light/dark mobile layouts, failed-load recovery and refusal of late former-account results. This was the shared Next development server, not a production build. Source lint and hashes are recorded in the neighboring output receipt. No physical Android push result or real Meta/Instagram delivery is implied by these checks.

## Later root template draft creation

Root created the Nexadly welcome Marketing template through a separately reviewed, guarded draft-only maintenance transaction using the deployed template validators and role checks. It was read back as DRAFT with no Meta template identity, with a transactional CREATE audit. See outputs/nexadly-test-assets-2026-12-11/live-template-creation-receipt.json. This makes ten own-workspace saved assets, with no Meta publication, activation or send.
