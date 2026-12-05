# Native AI channel replies

The explicit AI-agent channel binding from ADR-096 supports text replies on a
connected Instagram account, Facebook Messenger Page, or this workspace's
Website chat. WhatsApp keeps its existing default-agent and visual-flow path.
These AI bindings are the fallback for the explicit native visual-flow router
added in ADR-097. Native graphs have their own account bindings and capability
validation; WhatsApp-only steps cannot execute on social channels. A confirmed
comment-private reply can arm a continuation, which waits for a genuine signed
DM before starting its saved target. See [native backend acceptance](NATIVE_BACKEND_VERIFICATION.md)
and [comment continuation](COMMENT_CHATBOT_CONTINUATION.md).

## Setup and API

Publish the agent, connect the account, then explicitly enable and save its
Reply Channels binding. New installations and existing agents have no native
binding enabled. A draft can retain disabled settings. Each connected account
has at most one agent owner; reassigning requires removing its old binding.
Disconnected saved bindings can still be disabled or removed.

The authenticated AI-agent management API exposes:

- `GET /api/v1/ai-agents/channel-options`: safe account labels and IDs,
  availability, and current bound agent ID. No credentials are returned.
- `GET /api/v1/ai-agents/:id/channel-bindings`: that agent's saved bindings.
- `PUT /api/v1/ai-agents/:id/channel-bindings`: replaces only that agent's set
  with `{ "bindings": [{ "channel": "WEBCHAT", "accountId": "<workspace ID>",
  "enabled": false }] }`. Social account IDs come from the options response.

Workspace identity comes from normal authentication. Account ownership,
connection ambiguity, active agent, tenant/partner status and channel/product
availability are rechecked server-side. Mutations use the existing AI manage
permission and audit log. The WhatsApp auto-reply master switch is independent.

## Runtime and failure behavior

Inbound persistence creates a durable outbox job in the same database
transaction, only for eligible text and an enabled binding. Signed Meta message
IDs deduplicate social events. The widget supplies a stable UUID per message;
legacy Website clients without this optional ID retain human chat ingestion.
Public requests never run the model.

The native worker scans up to 20 pending jobs every ten seconds. Redis startup
failure leaves the database outbox intact and retries scheduler registration
after 30 seconds. A durable atomic claim precedes model work. No claimed job
is automatically regenerated or resent after interruption or an uncertain
provider response. Stale RUNNING/SENDING claims become UNKNOWN after one hour,
with a failed Inbox message when preparation had completed and a human handoff.
Operators must inspect the native conversation before manually resending.

Both generation and send recheck the original account credential fingerprint,
binding revision, active agent revision, workspace/parent status, channel and
feature gates, contact ownership/opt-out, pause, latest inbound and subsequent
human reply. A later inbound or human takeover invalidates the response.
Existing AI spend and chat caps apply. Model failure, unavailable model,
escalation, cap exhaustion and unconfirmed delivery hand the chat to the team.
Only the agent's configured human-transfer tool can be offered on this path;
WhatsApp templates and phone-specific tools cannot execute.

Social sessions use the signed provider event timestamp, conservatively within
24 hours. Missing, invalid, future or delayed timestamps still reach the human
Inbox but cannot reopen an expired automatic messaging session. No human-agent
exception or ad-session extension is assumed. See [Meta's messaging limits](https://developers.facebook.com/docs/messenger-platform/send-messages/#limits/).

Website replies are public only after confirmed persistence. Pending, failed
and invalidated drafts stay in the operator Inbox. Polling uses a finalization
cursor, including for already-seen messages, so a late confirmed reply is not
lost behind read-status updates. Human chat remains available when AI is off.

## Migration and release

`20261202200000_native_ai_channel_bindings` is generated in both migration
tracks. It adds binding/job tables, foreign keys and indexes without rewriting
existing contacts, conversations, graphs or financial data. Apply the schema
migration before starting the matching API/worker revision. Keep native
bindings disabled until the connection, provider permissions, session behavior
and real delivery have been accepted for that environment.

Rollback: disable native bindings, stop the new worker, and deploy the previous
application revision. Retain the additive tables and history. No down migration
or deletion of existing data is required. Production migration application and
real provider acceptance follow the existing release process.

Local regression coverage includes binding ownership/conflicts, disabled and
disconnected accounts, signed timestamp/session boundaries, duplicate claims,
chat cap one, human takeover, restricted tools, uncertain delivery, crash
reconciliation, Redis recovery and Website visibility/cursor behavior. Local
model/provider test doubles establish application behavior; they do not prove
real Meta delivery.
