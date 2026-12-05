# MeAPI Inbox and WhatsApp Ads — source gaps and implementation contract

Read-only design review, 4 December 2026. The reference controls below were
observed by the root reviewer in the authenticated MeAPI workspace. No reference
Save, provider connection, message, advertising or billing mutation was made.
The source-gap table records the initial review baseline. Inbox discovery is
being implemented separately; acceptance evidence belongs in its own report.
The Ads design below remains unimplemented and does not claim provider results.

## Existing source and actual gaps

| Reference control | Current Nexa Flow | Source |
| --- | --- | --- |
| Inbox Unread | Present and applied by the API before pagination. Number/channel, assignment, named-assignee and Open/Pending/Done remain separate filters. | `conversations.routes.ts:117`, `:325`; `WhatsAppInbox.tsx:629`, `:1605` |
| Name/number search | Present only over the 50 conversations loaded by the current request. It also searches the latest message text. Older matches are not searched server-side. | `WhatsAppInbox.tsx:629`, `:754` |
| Calls / Missed calls | Call sessions already relate to their exact conversation/number. No Inbox activity filter is exposed. Keep call-history feature/permission restrictions; do not expose SDP, claim tokens or caller data. | `schema.prisma:2103`, `:7314`; `whatsappCalling.service.ts:35`, `:62` |
| From ads | Conversation stores CTWA click ID, ad ID/type/URL/headline after signed inbound processing. No Inbox filter exists. | `schema.prisma:2153`; `whatsapp.routes.ts:503`; `whatsappInboundConversation.service.ts:79` |
| Bot | Pause state and visual-flow runs exist; native AI bindings/jobs exist separately. The reference dropdown exposes Any status, Running, Enabled, Paused, Paused by agent reply, Paused manually, Paused until resumed, Handed to team and Waiting reminder. Their underlying membership semantics were not verified. The first Nexa Flow slice explicitly filters unpaused RUNNING/WAITING visual-flow chats; it does not claim those other states or AI-only bot activity. | `schema.prisma:2135`, `:3783`, `:4275`; `WhatsAppInbox.tsx:842` |
| Select chats / Pause all / Resume all | Bulk bot-state controls were observed later in the reference. They are outside the first discovery slice. Any later implementation needs a selected, permitted conversation set, explicit confirmation and partial-failure results; a list filter must not implicitly mutate chats. | Reference UI observation; existing single-chat pause route |
| Quick replies | Already supported, number-scoped, searchable, with slash shortcuts, insertion/review and explicit sends. Reuse rather than duplicate. | `WhatsAppInbox.tsx:1081`, `:1126`, `:1520`; `canned-replies` routes |
| Ads: How it works / Setup / Ad results / Lead follow-up | No equivalent four-tab customer workflow exists. Current Meta Ads page is a larger Marketing API/reporting integration. | `app/meta-ads/page.tsx:205` |
| Setup number, optional business/ad names, 300-character message, suggestions, optional save, copy, Meta Ads Manager and phone test | `buildWaLink` safely creates a prefilled WhatsApp link, but there is no saved per-number ad handoff setup or specific chatbot selection. | `chatWidget.service.ts:51` |
| None / existing bot / new draft bot | Visual editor, publishing and `ad_referral` trigger exist. There is no saved per-number ad-setup-to-flow binding. Current referral dispatch can start matching general ad-referral flows; keyword rules retain priority. | `flowTrigger.service.ts:137`, `:182`; `app/flows/[id]/edit/page.tsx:43` |
| Ad results: Dates, Ad / Facebook-Instagram / Day grouping, CSV | Partial: `/meta-ads/ctwa-report` groups conversation-first attribution by ad over `sinceDays`, using conversation creation time, with conversations/unique contacts/engaged/first-last times. No arbitrary Dates, selected number, grouping, CSV or durable repeated referral occurrence exists. | `meta-ads.routes.ts:525`, `:539`, `:584`; `app/meta-ads/page.tsx:1668` |
| Per-number follow-up, default off, minute/hour sequence and late templates | Generic reminders and template drips exist. They are not an ad-lead sequence. Drips have integer-hour delays and use the primary sender; generic no-reply reminders begin after last outbound and are template-based. Blind reuse would lose exact number, 15-minute delay, fixed acquisition anchor and stop semantics. | `dripSequence.service.ts:40`, `:257`, `:501`; `reminder.service.ts:302`, `:464` |
| Stop on customer reply/tap/STOP/trial/purchase/human reply; Cold list and trial tracking | Partial reusable primitives: opt-out, reply timestamps, message attribution, flow replies, order/payment events, general reminders and manual follow-up tasks. No durable ad-specific enrollment/step state, complete stop policy, trial-link event or Cold list is present. | `whatsapp.routes.ts:760`; `ReminderEvent`, `FollowUpTask`, `FlowRun` schema models |
| Notifications / email / daily digest | General in-app notification fan-out and scheduled analytics email exist. They do not yet provide ad-lead event/digest content and enrollment-aware deduplication. | `notification.service.ts:44`, `:66`; `analyticsReportSchedule.service.ts:25`; `schema.prisma:4580` |

## Billing and external-action boundary

The new customer workflow prepares a WhatsApp handoff and follows leads after
they actually arrive. Meta owns ad creation, review, budget and the customer's
payment method. Open Ads Manager is navigation, not proof of a published ad.
Opening a phone test must not silently send a message.

Do not route these controls through the existing
`createClickToWhatsAppDraft`: it performs real Marketing API POSTs creating a
paused campaign/ad set and accepts a daily budget (`metaAds.service.ts:1172`,
`:1188`). Keep that separately permissioned legacy operation intact. A handoff
setup does not require a connected Marketing API account and must not expose
an ad-spend wallet, claim ad-account spend metrics or charge a Nexa Flow ad fee.
Existing verified-primary direct Meta message billing is unchanged.

## Smallest implementation sequence

1. **Inbox discovery**: add bounded server search and supported activity
   predicates to the existing conversation list, intersected with its current
   tenant/number/channel/assignment/snooze permissions before cursor/page
   pagination. Debounce the input; discard delayed responses when the query or
   account changes. Keep quick replies and normal filters intact. No provider
   request is needed. Calls use stored call summaries and existing calling
   capability guards. From ads uses stored referral identity. Bot must have an
   explicit, truthful Nexa Flow definition; finished historical runs are not
   automatically active bots.
2. **WhatsApp Ads handoff and honest results**: create the four-tab customer
   surface using Nexa Flow components. Save only on explicit request. Reuse
   owned connected-number options, safe link construction, existing draft flow
   creation and clipboard feedback. Add exact date/number/ad/day report queries
   and same-filter CSV. Historical first-attribution data stays labelled as
   such. Platform grouping requires recorded provenance or an Unknown bucket;
   ad ID/type alone does not establish Facebook versus Instagram.
3. **Ad-lead sequence**: add default-off persisted policy and durable enrollments
   and delivery claims. Reuse sender selection, direct Meta billing, template
   verification, message records, signed status updates, quiet-hour calculations
   and queue infrastructure. Reuse service functions, not a second provider
   adapter or rewritten automation engine. Scope the scheduler to the original
   receiving number and exact acquired lead. Generic drips/reminders remain
   unchanged.
4. **Signals and operations**: add verified trial-link/explicit conversion
   signals, Cold/recovered state, role-scoped notification fan-out and an
   idempotent daily digest. Until signals exist, trial/purchase outcomes must be
   Unknown rather than inferred from a link opening or arbitrary contact tag.

## Minimal persistence where required

Proposed contracts, not existing Prisma models:

- **Per-number ad setup/policy**: tenant, verified sender identity and connection
  generation, optional business/ad display labels, prefilled text (max300),
  optional existing published flow, revision and typed versioned follow-up
  policy. Follow-up defaults off. New bot means an inactive editor draft;
  selecting/creating it never publishes or sends. Normal setup save does not
  turn automation on implicitly.
- **Ad lead enrollment**: tenant, original receiving number, conversation,
  contact, source inbound/provider event identity, saved policy revision,
  acquisition instant, next due time, state/stop reason and signal anchors.
  Dedupe at the signed inbound message/referral occurrence, not only by contact
  or the conversation's first ad. Historical attribution must not enroll leads
  retroactively on feature activation.
- **Step delivery/outbox**: unique enrollment+step occurrence, immutable intended
  content/template and due instant, claim status/time, sender identity,
  provider message ID and confirmed/failed/skipped/unknown result. Interrupted or
  unconfirmed writes remain reviewable; never blindly resend them.
- **Referral/signal events** are needed for repeated ad touches and precise
  trial/conversion metrics. Existing `Conversation` first-referral fields can
  support a labelled first-touch report without schema expansion in the first
  slice. They cannot support a truthful event-counted acquisition funnel alone.

A trial redirect uses an opaque, scoped expiring token and a stored verified
HTTPS destination. It must not become an open redirect or expose contact,
phone, conversation or provider tokens in the URL. A browser link visit is a
click signal; an actual trial-start event needs an explicit trusted source.

## Scheduler correctness contract

- Delays are relative to the saved acquisition occurrence (15m/3h/20h/26h/69h
  defaults from the observed reference), not reset by the automation's own
  outbound timestamps. Persist UTC and use the configured workspace/number
  quiet-hours zone; the observed 09:00–21:00 India schedule is a configurable
  default rather than a hard-coded global rule.
- Treat times as due intentions. Recheck the exact conversation's latest
  signed inbound timestamp at execution. Use free-form only when currently
  eligible; for the two late steps use a currently approved, compatible template
  or explicitly skip with a reason. Never label an unsent step Sent.
- At claim and immediately before provider write, verify current workspace and
  parent status, feature/plan access, original authorized actor, number and
  credential generation, recipient ownership/consent/opt-out, policy enabled
  state and all saved stop conditions. A revocation between scheduling and send
  prevents the write. Preserve the exact receiving number; never silently
  substitute the primary number.
- Customer reply/button, explicit STOP, configured verified trial/purchase,
  human Inbox reply and manual stop can win before the claim. A claimed write
  may finish; record this accurately. Stop hooks are idempotent and affect only
  the matching number/conversation/enrollment. Define competition with an
  existing visual bot so two automations cannot both respond to the same turn.
- Save/update uses a revision check; worker claims and stop transitions use
  atomic database predicates. Queue rediscovery must not create duplicate
  deliveries. A late job outside its allowed lateness is skipped/deferred under
  the explicit policy. After the final due step, an unreplied, unconverted lead
  can become Cold; late verified engagement can recover it without resending.

## Proposed APIs and acceptance

Extend the existing conversation GET with bounded search/activity parameters.
For the later surface, use separately scoped setup GET/PUT (revision), local
results GET/CSV, enrollment GET/detail/stop and verified signal endpoints.
No endpoint should infer spend access from chat-read permission. Match selected
number and Agent assignment in both displayed counts and exported records;
honor the existing export flag.

First-slice acceptance: an older-than-first-page name/number result, combined
activity/unread/number/assignee filters, cross-tenant and reassigned Agent
denial, calling flag-off behavior, actual MISSED versus rejected/failed calls,
saved ad/post attribution, documented Bot semantics/pause and stale-search
response rejection, keyboard/mobile/light/dark controls. Later acceptance adds
explicit setup save/reload/failed-save retention, no provider write from handoff
actions, exact report/CSV consistency, duplicate referral/claim races, all stop
signals, quiet hours/DST, closed windows, late template failure, wrong-number
prevention, unknown write recovery and notification/digest deduplication.

No Ads product code or schema was changed by this design review. Root owns
schema, the combined build and final release acceptance; provider outcomes stay
a separate connected-account check.
