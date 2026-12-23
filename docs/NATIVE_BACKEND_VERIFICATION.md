# Native automation backend — local acceptance, 2 December 2026

This completes the native automation backend slice requested after the channel
AI-binding review: Instagram, Facebook Messenger and Website visual flows,
verified comment-to-chatbot continuation and their worker/transport controls.
It does not assert full product or WhatsOmni screen parity. Existing WhatsApp
flows and billing retain their separate behavior. ADR-097 records the design.

## Runtime and API

- Explicit per-account flow bindings default to disabled. Safe channel options,
  capability manifests and binding GET/PUT endpoints live under
  `/api/v1/flows`. `whatsappEnabled` defaults to true for compatibility and can
  be explicitly false for a native-only graph.
- The existing versioned graph engine runs native text, image, quick replies,
  questions, reply waits, delays, branches, variables, compatible CRM actions,
  webhooks, restricted AI-agent steps and human transfer. Unsupported WhatsApp
  template/form/catalog/payment/phone-specific steps are rejected on native
  graphs. The capability endpoint is the exact supported-node contract.
- A durable inbound claim chooses a waiting native flow, a verified comment
  continuation, a matching explicitly bound flow, or the saved AI fallback.
  Account ownership, credentials, permissions, active publication, message
  recency, social session, pause and human takeover are checked again before
  side effects. One inbound cannot run both a graph and fallback reply.
- Waiting runs keep their starting published version. Native run/turn claims
  serialize concurrent execution; per-step receipts prevent blind repeats of
  sends, model calls, webhooks and CRM writes. Unknown results stop for human
  review. A newer visitor turn invalidates stale delayed output.
- Website quick replies use stored prompt IDs and stable client-message IDs.
  Only confirmed outbound messages reach visitors. The widget offers an
  explicit retry after a failed request, preserves the same request identity,
  and does not re-enable an obsolete prompt. Redis failures are bounded and
  polling remains available.

Comment moderation and continuation have separate per-action receipts.
Instagram Hide and Facebook Hide/Like are supported; unsupported Instagram
Like writes are rejected. A confirmed private reply records the provider's
actual recipient/message IDs. It does not create a normal DM session. Only a
subsequent genuine signed DM may consume the exact saved target once. See
[comment policy and API](COMMENT_CHATBOT_CONTINUATION.md).

## Evidence

The actual localhost API acceptance uses normal customer authentication and the
isolated PostgreSQL/Redis preview. It publishes a native-only Website graph,
saves and reloads its binding, ingests an actual widget message, invokes the
durable processor concurrently, reads the confirmed button prompt through the
public polling API, publishes a second graph version, and answers the original
prompt. The run completes using version one with exactly two confirmed replies.
Duplicate requests produce one inbound/job, and a foreign binding is rejected.
The runner removes only its uniquely marked fixture and leaves sample native
bindings off. Its default mode exercises the processor directly; its optional
`NEXAFLOW_NATIVE_BACKEND_SCHEDULER=1` mode uses the real recurring BullMQ native
scanner with no direct processor calls.

- [Repeatable guarded acceptance runner](../scripts/verify-native-backend.mjs)
- [HTTP acceptance result](../outputs/native-backend-acceptance.json)
- [Actual recurring-scanner acceptance](../outputs/native-backend-scheduler-acceptance.json)
- [Native visual-flow API](NATIVE_VISUAL_CHATBOTS.md)
- [Native worker operations](NATIVE_BACKEND_OPERATIONS.md)
- [Real Redis worker registration](../outputs/native-worker-registration.json)

All three real BullMQ consumers and recurring schedulers registered against the
isolated Redis service. Their queues stayed paused during this registration
check, no job/provider work was dispatched, and the previous queue state was
restored. This proves startup registration; it does not assert scheduler-driven
delivery or that production workers are running.

The separate unpaused scheduler acceptance then started only the native reply
worker, let its recurring scanner process both Website inbound jobs, and passed
the same quick-reply/version-pinning story. It records
`schedulerDispatchVerified: true`. The worker was stopped and its original queue
state restored afterward. No real Meta or model was called in either mode.

Final read-only localhost checks returned 200 for the web login page and API
health. Without a session, native flow options, AI binding options and Super
Admin queue diagnostics each returned 401.

The additive `20261202220000_native_visual_chatbots` migration was applied to
the existing isolated database with its three tenants, five contacts and nine
messages preserved. Both additive tracks match. A fresh canonical release
migration chain also passed with zero schema drift; its temporary database was
removed. New native bindings and comment-continuation settings start disabled.

Native transports and comment processors use the existing shared
`META_GRAPH_BASE` configuration rather than duplicating the expired v20
default. The repository's v25 default remains supported in Meta's
[Graph API version table](https://developers.facebook.com/docs/graph-api/changelog/versions);
an explicit environment override is preserved. This configuration correction
does not establish that an account has the required permissions or a working
provider connection.

The complete API/shared-helper suite passed 4,622 tests across 486 files, with
134 opt-in tests skipped in that run. Guarded database runs passed
47 cases: 24 native-flow, nine comment and 14 native-AI cases. These exercise uniqueness and tenant boundaries,
concurrent claims, version pinning, step replay, unknown outcomes, prepared
outbound failures, stale-turn cleanup, private-reply identity and consume-once
continuation. Linked-child cases also cover missing/disabled targets, pinned
resume, latest-child recovery, link-depth exhaustion and unconfirmed child
completion. Social and AI provider boundaries are test doubles, not real
deliveries. Six browser cases cover the real generated widget script and AI/
visual-flow uncertainty warnings in light and dark themes. The production web
build and API typecheck passed.

## Release boundary

This preview has no connected Instagram/Messenger token, Meta application
credentials or configured text-AI provider key. No real Meta/model write or
production deployment was performed. Before enabling those accounts, verify
the release's configured Graph API version and endpoint compatibility,
permissions, signed webhook callbacks, actual delivery and the matching worker
process. Website deterministic flow acceptance does not require a model key.

Apply migrations before starting the matching API and worker revision. To
roll back behavior, disable the new bindings/continuations and stop their
execution; retain the additive tables and history. No financial records,
existing contacts or WhatsApp consent are rewritten.
