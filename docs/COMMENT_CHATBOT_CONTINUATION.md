# Social comment automation and chatbot continuation

The owner requested the complete comment-automation backend after the
WhatsOmni comparison. This extension preserves static private/public replies,
public rotation, duplicate protection and once-per-person rules. Optional
moderation and native continuation are explicitly configured per rule.

## Provider requirements

Instagram allows one private reply to a comment, ordinarily within seven days
of comment creation. A follow-up conversation can continue only after the
recipient responds, using the messaging window measured from that response.
Instagram Live private replies have their own broadcast-only restriction.
This implementation does not subscribe to or automate Live comments.
[Meta Instagram private replies](https://developers.facebook.com/documentation/business-messaging/instagram-messaging/features/private-replies)

Facebook Page private replies follow the same one-message/seven-day rule; the
person must respond before the ordinary 24-hour continuation. A private reply
sent by the business does not create an inbound session.
[Meta Messenger private replies](https://developers.facebook.com/documentation/business-messaging/messenger-platform/discovery/private-replies)

The native runtime therefore waits for a genuine signed inbound message with
its provider timestamp. It never treats a public comment as a WhatsApp opt-in,
telephone number, or ordinary direct message. Confirmed provider recipient and
message IDs correlate the private reply with subsequent native messages.
Facebook inbound sender IDs are Page-scoped. Explicit reply references can
identify the particular private message being answered.
[Meta message webhooks](https://developers.facebook.com/documentation/business-messaging/messenger-platform/webhooks/webhook-events/messages)

## Supported moderation

| Integration | Hide comment | Like comment |
| --- | --- | --- |
| Instagram professional account | Supported for owned non-Live media | No documented write endpoint; not offered |
| Facebook Page | Supported for Page comments | Supported when the Page can like the comment |

Instagram hide uses the comment's `hide` parameter; comments on Live media are
excluded. The API documents no comment-like write operation for this integration.
[Meta IG Comment](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-comment)

Facebook Page comment hiding uses `is_hidden`. Comment liking uses the generic
Object Likes publishing edge with an appropriately authorized Page access
token and `pages_manage_engagement`. These are independent of messaging
permission and can fail independently.
[Meta Comment](https://developers.facebook.com/docs/graph-api/reference/comment),
[Meta Object Likes](https://developers.facebook.com/docs/graph-api/reference/object/likes/)

## Accepted continuation behavior

1. An optional rule selects an active native AI agent or a published compatible
   visual flow already enabled on the receiving account. No target is selected
   by default. Private DM mode is required; a native target and a WhatsApp
   continuation link cannot be combined.
2. Enhanced rules claim a durable queued comment run before provider writes.
   The first private reply remains the rule's configured text. Moderation and
   public notes each retain their own recorded result.
3. Only a confirmed private response with usable provider recipient/message
   IDs can arm continuation. Unknown or incomplete results remain recorded for
   review and are never automatically resent.
4. The first eligible signed reply on that same account/recipient consumes the
   continuation once. A specific reply reference resolves competing private
   messages. Ambiguous conflicting targets hand off instead of silently
   selecting a bot. The native inbound dispatcher owns the single routing
   claim, preventing an account fallback and a visual flow from both replying.
5. Target publication, connection ownership, channel availability, workspace
   and partner status, human takeover and pause are rechecked. The private
   reply itself never opens the 24-hour messaging window.

Local application/provider doubles and isolated database tests establish
application behavior only. Real Meta permissions, review/access levels,
connected-account delivery and production release remain separate acceptance.

## Configuration and recorded outcomes

The existing rule create/update API accepts `autoHide`, `autoLike`,
`continuationType` (`NONE`, `AI_AGENT`, `VISUAL_FLOW`) and
`continuationTargetId`. Defaults preserve existing static rules. Save requires
an active published target enabled on at least one connected account covered
by the rule; execution rechecks the actual receiving account. AI targets require
AI-agent management permission; visual targets require flow-publishing
permission, in addition to the rule's existing team-management permission.
Routing and moderation changes are audited.

- `GET /api/v1/instagram/rules/capabilities` reports provider operation support
  separately from channel availability.
- `GET /api/v1/instagram/rules/continuation-targets?type=AI_AGENT` or
  `type=VISUAL_FLOW` returns authorized, account-bound target choices.
- `GET /api/v1/instagram/comment-replies` includes queued processing status,
  separate private/public/hide/like outcomes and native continuation status.

Enhanced rules use the `comment-automation` outbox worker. Redis startup can
recover without discarding the database row. A claimed provider action is never
automatically repeated; interrupted runs are marked for review. Confirmed
private prompt history is added to the real native thread only after a signed
user reply, with its original send time and an explicit non-human marker.
It does not manufacture a contact or inbound service window from a comment.

## Local acceptance

On 2 December 2026, 80 checks passed across the six comment/rule/worker test
files, including nine tests against isolated PostgreSQL. The database cases
cover durable concurrent claims, exact provider recipient correlation,
signed-message consumption, private prompt history, incomplete provider
acknowledgements, changed rules/credentials, Instagram hide requests,
independent partial failures and disconnection before writes. API TypeScript
checking passed. Model and Graph boundaries are test doubles; no real social
reply or moderation was performed.

The database suite requires `NEXAFLOW_NATIVE_AI_DB_TEST=1` and rejects database
URLs outside the explicit disposable local test naming/host guard. Normal
test runs safely skip these integration fixtures.

## Comment rule editor requirements and click outcomes

The 2 December editor follow-through covers the controls confirmed in the
recorded WhatsOmni Comment to DM reference. It retains Nexa Flow components,
colors, rule listing and editor structure. It does not claim parity for every
portal or copy unsupported provider actions.

| Requirement / button | Expected result |
| --- | --- |
| Create rule / Edit | Open the existing editor with native continuation and moderation disabled by default, or retain the saved settings. |
| Native continuation | Choose a private reply only, an AI bot, or a visual chatbot. A native target requires private DM mode and its management permission. |
| Native chatbot | Load authorized, enabled, connected targets for the selected type and covered channel. Group the same target across accounts without displaying provider IDs as phone numbers. |
| Open AI bots / Open visual chatbots | Open setup in another tab so the current unsaved rule stays in its editor. |
| Reload native chatbots | Retry a failed target lookup without clearing the saved or unsaved target. |
| Remove unavailable chatbot | Explicitly remove a disconnected or unpublished saved target; lookup failure does not silently remove it. |
| Auto-hide comment | Offer the provider-supported action. Instagram copy excludes Live media. |
| Auto-like Facebook comment | Offer the action only for Facebook Page rules; Instagram Like is never presented as supported. |
| Change Facebook to Instagram / both platforms | Preserve a checked Facebook Like draft and require explicit removal or a return to Facebook before saving. |
| Reload supported actions | Recover a failed capability read. A standard reply can still save while optional controls are unavailable. |
| Continue on WhatsApp | Preserve the existing explicit link path; require choosing it or native continuation, without combining both. |
| Save rule | POST a new rule or PATCH the saved rule, retaining rotation and once-per-person settings. A failed save keeps the edited values available for retry. |
| Cancel | Return to the rule list and discard the editor; a late request from that editor cannot populate a newly opened one. |
| Saved native rule with reduced permissions | Keep the rule inspectable while disabling changes, enable/disable and deletion that require management of the original target. |
| Recent comment replies | Show queued/processing work separately from sent replies, individual confirmed/failed/unknown moderation outcomes, and continuation waiting for a genuine customer DM. |

Changing browser account rejects a save from the previous editor session and
discards late native target results. Changing type or platform invalidates the
previous lookup. Missing connections and unavailable targets have explicit
messages; neither condition is displayed as a successful chatbot delivery.

The final production web build passed, followed by 30 headless Chromium checks:
12 focused native editor cases, seven existing Instagram automation cases and
11 channel-availability regressions. These exercised native save/reload,
failed-save retry, explicit target removal, original-target permissions,
capability failure/reload, request races, both setup-link popups, moderation
support, native/WhatsApp exclusivity and independent recent outcomes. At 390px,
both portal themes had no horizontal overflow; native select/legend text and a
dark error warning met a 4.5:1 contrast check. Web TypeScript, file-scoped ESLint
and whitespace checks passed. The current local preview is
`http://127.0.0.1:3032/instagram`.

The browser checks use mocked API responses. Real connected-account permissions,
provider delivery/moderation, production release and all other portal screens
remain outside this editor acceptance.
