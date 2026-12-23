# Native visual chatbot API

Native graphs use the existing saved chatbot, publication versions, variables,
branches, run history and loop limits. Instagram, Facebook Messenger and Website
chat route through explicitly enabled account bindings. Existing WhatsApp graphs
and separately configured native AI agents retain their own controls.

## Create and bind

For a new native-only graph, set **`whatsappEnabled: false`** in the normal
`POST /api/v1/flows` body. Existing graphs default to true. Publish and activate
the graph, then explicitly enable its receiving-account binding:

```json
{
  "whatsappEnabled": false,
  "bindings": [
    { "channel": "WEBCHAT", "accountId": "<workspace ID>", "enabled": true, "priority": 100 }
  ]
}
```

Authenticated endpoints under `/api/v1/flows` use `FLOW_PUBLISH` and the
workspace's flow entitlement:

- `GET /channel-options`: connected account IDs, labels and availability.
- `GET /channel-capabilities`: supported nodes, triggers and transport limits.
- `GET /:id/channel-bindings`: saved native bindings and `whatsappEnabled`.
- `PUT /:id/channel-bindings`: replaces this flow's bindings; optional independent
  `whatsappEnabled` changes its WhatsApp participation explicitly.

Instagram uses its connected account ID, Messenger its connected Page ID and
Website the authenticated workspace ID. New bindings default to disabled.
Activation validates account ownership, current credentials and the active
published graph. Disconnected saved bindings may be disabled or removed.
Publication, rollback and direct updates revalidate enabled native bindings.

Multiple native flows may bind an account. Matching uses ascending priority,
then stable flow ID. Supported inbound triggers are keyword, first message,
outside business hours, message received and unmatched message. Manual-trigger
flows may be explicit comment-continuation or linked-flow targets.

## Runtime contract

The capability endpoint is authoritative. The native set includes text, image,
text reply choices, typed questions, wait/delay/timeout, conditions, variables,
compatible contact/lead/team actions, bounded webhooks, linked bots and AI-agent
nodes. Text is limited to 1000 characters; reply choices use up to three titles
of 20 characters. Image captions use a separate text step. WhatsApp template,
form, phone/consent, catalog and payment nodes cannot activate on native accounts.

Social choices use Meta's text quick-reply payloads. Website messages expose
`{type:"quick_replies",choices:[{id,title}]}` through stored `nativePayload`,
poll and stream. The widget submits title text, `replyId` and a stable UUID
`clientMessageId`. Choices must belong to the current prompt, conversation and
receiving account. Typed answers reuse existing question validators and can
write a custom contact field.

One durable inbound claim selects an active wait, verified comment continuation,
matching bound graph or native AI fallback, in that order. A consumed event
cannot produce both graph and fallback output. The run pins a published version;
later publication does not change a waiting customer's branches. A unique
run/node/visit receipt precedes each model, send, webhook or action. Confirmed
results can restore state without repeating the effect; uncertain effects stop
for human review.

New input replaces a delayed native turn. Queued valid replies take precedence
over their prompt timeout. Guards recheck exact account/fingerprint, binding
revision, tenant/partner/channel/product access, contact identity, current
inbound, human activity and pause. Human transfer pauses the conversation and
ends its native run. Native AI nodes retain spend/chat caps and restricted tools.

## Comments and operations

Rules use `continuationType` NONE, AI_AGENT or VISUAL_FLOW with an optional
`continuationTargetId`. The target must be active and explicitly bound to the
actual receiving account. Only provider-confirmed private-reply recipient and
message IDs arm continuation. A subsequent signed DM claims it once; the private
reply itself opens no normal messaging session. Public comment IDs never become
Messenger PSIDs. Ambiguity, expiry or changed ownership stops for human review.
See [the comment backend guide](COMMENT_CHATBOT_CONTINUATION.md).

`processNativeAiReply(tenantId,jobId)` remains the shared queued entry point.
Graph delays/timeouts use the existing flow scanner with atomic claims. Workers
retry unavailable startup dependencies. Crashed/unconfirmed work is never
automatically resent, and pending operator messages receive a failed review
warning. Visitors receive confirmed Website output only. Stale reconciliation
matches run/source-message/turn, preserving a newer resumed turn.

Apply generated migration `20261202220000_native_visual_chatbots` after the
native-AI migration in the selected track. Existing contacts, messages, flow
versions and financial records remain; existing graphs keep WhatsApp enabled.
Rollback disables native bindings/continuations and stops their workers while
retaining additive schema/history. Inspect uncertain provider outcomes before
manually restarting a flow.

Application acceptance and live-provider acceptance are separate. See the
[local verification record](NATIVE_BACKEND_VERIFICATION.md) and official
[Instagram quick replies](https://developers.facebook.com/documentation/business-messaging/instagram-messaging/features/quick-replies),
[Messenger quick replies](https://developers.facebook.com/documentation/business-messaging/messenger-platform/send-messages/quick-replies)
and [private replies](https://developers.facebook.com/documentation/business-messaging/instagram-messaging/features/private-replies).
