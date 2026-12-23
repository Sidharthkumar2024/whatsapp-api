# Email and SMS reference controls — 3 December 2026

This acceptance covers the confirmed Email block modules and the requested SMS
template/scheduling workflow. Nexa Flow components, colors, pricing, existing
audiences and WhatsApp billing/consent remain intact. It does not establish full
reference parity for unrelated portals, inbound transports or live providers.

## Email editor and templates

| Control | Recorded outcome |
| --- | --- |
| New email template / Edit | Open an accessible dialog; name, subject and existing plain message remain supported. |
| Template format / Campaign format | Choose Plain text or Visual blocks. Returning to plain text asks before removing the visual draft and retains its text fallback. |
| Add Title Header / Body Text | Add editable ordered text modules. All recipient text and merge values are escaped by the same server renderer. |
| Add Image Card / Upload image | Upload JPG/PNG/WebP through existing storage and the marketing permission. Preserve an owned relative LOCAL path or a public HTTPS provider URL. |
| Image URL | Accept a safe public HTTPS image or a strict uploaded workspace path. API save, preview and campaign creation reject a foreign relative tenant prefix. |
| Add CTA Button / Horizontal Divider | Add a bounded label and HTTPS target, or a divider. Raw arbitrary HTML, scripts and credential-bearing links are rejected. |
| Move up / Move down / Delete | Reorder or remove the selected module. Deleting an uploading image releases busy state and a late result cannot recreate it. |
| first_name / email | Insert supported recipient tags into text, heading, button label or image description. Preview uses sample recipient values. |
| Preview email / Close preview | Open a sandboxed iframe with fixed generated HTML and CSP; close returns to the editable draft. It sends no email. |
| Save template / Cancel | Save and reopen the same typed document, or dismiss it. Failed saves retain entered values; saving waits for image upload. |
| Use in campaign | Ask before replacing an existing draft. A late template load checks the latest draft, preserving text entered while loading. |
| Delete template | Confirm deletion; a campaign already using its content keeps its independent snapshot. |

LOCAL images were verified through actual authenticated raw-byte upload, disk
readback, template save/reload and preview. Local preview expands the owned path
against the trusted API origin. Actual email rendering requires a configured
HTTPS API origin for LOCAL assets; its external public reachability is a
deployment check. Local preview does not establish externally deliverable media.
S3/R2/Cloudinary continue through the existing storage path.

## Durable Email campaigns

| Control / state | Recorded outcome |
| --- | --- |
| Segment / Subject / Message | Reuse existing scoped segments and plain or visual content. No new audience system is introduced. |
| Send campaign | Queue a persisted snapshot; do not report delivery from the submission request. Repeated identical requests reuse the client identity. |
| Delivery time / Schedule campaign | Store a future instant from the browser's local time. The worker cannot claim it early. |
| Save campaign draft / Start saved draft | Persist an inactive immutable snapshot; explicit start activates it once. Saving a draft performs no provider write. |
| Campaign history / Refresh / Details | Show saved intent and per-recipient queued, processing, accepted, failed, skipped, unknown and cancelled outcomes. |
| Cancel remaining emails | Stop pending recipients under the same campaign lock used by claims. A previously claimed send may finish and remains visible. |
| Unknown outcome | Retain the claim for provider review; never automatically repeat the SMTP/provider write. Post-send database failures also remain diagnostic. |

The worker checks the original operator's current `TEAM_MANAGE` and
`CAMPAIGN_SEND`, active workspace/partner, campaign entitlement, exact captured
contact/address and opt-out immediately before transport write. Campaign
content/audience stays pinned. Addresses are normalized and deduplicated.
SMTP requires that recipient in its accepted result; Resend requires a message
acknowledgement. Marketing does not fall back to another transport after an
uncertain partner SMTP write. Acceptance is distinct from inbox delivery.

The old broadcast API queues this same outbox and returns queued counts with
zero sent at submission. The previous transient send loop is no longer the
production route. Shared authentication and notification email behavior keeps
its previous defaults.

## Email-only unsubscribe

Each marketing message contains a purpose-bound signed link and supported
List-Unsubscribe headers. GET displays confirmation without mutation; POST is
idempotent and supports the one-click body. The token binds tenant, original
contact, email digest and expiry. Changed addresses and tampered links fail.
Opt-out applies to equivalent case-insensitive addresses in that workspace and
suppresses duplicate/new contacts while that consent record is retained.
WhatsApp `optedOut` is never changed by this endpoint. Legacy shared opt-out is
still excluded from marketing audiences.

## SMS controls and dispatch

| Control | Recorded outcome |
| --- | --- |
| New SMS template / Edit / Save / Delete | Scoped reusable text CRUD with confirmation and retained values after a failed save. Saving never sends. |
| Use in test / Use in broadcast | Insert into the selected draft; ask before replacing text. Insertion and parent draft fields are locked during an active send. |
| Schedule audience / Saved template / Recipient / Local time | Choose one phone or an existing segment; snapshot eligible recipients and persist a future schedule using a stable request key. |
| Schedule SMS / Refresh schedules | Record queued work and show actual persisted state. Refreshing send history preserves unsaved gateway configuration and other drafts. |
| Cancel scheduled SMS | Cancel only an unclaimed owned row. A competing worker claim causes conflict, without a false cancelled state. |
| Gateway rejection | A negative acknowledgement, including HTTP200 with a negative result, is FAILED and retains the draft. |
| Unconfirmed/crashed send | UNKNOWN with provider-check guidance; the outbox never blindly retries it. |

Immediate, broadcast and scheduled SMS use current actor permissions, active
tenant/partner, campaign entitlement, exact recipient/opt-out and saved gateway
configuration checks at the final boundary after DNS validation. A durable
claim precedes the HTTP write. Credentials use the existing encrypted token
envelope; legacy plaintext migrates on config save, saved envelopes are not
double-encrypted and unreadable credentials fail before a request.

The existing GENERIC/TWILIO/MSG91 settings retain the configured
JSON-compatible gateway contract. The preset name is not advertised as a native
Twilio/MSG91 adapter. Accepted gateway requests are distinct from phone delivery.

## Local evidence and external acceptance

- Sixty-six focused renderer, template API, transport, worker, gateway and HTTP
  safety regressions passed, including final guards before socket/body bytes and unchanged
  private-address/redirect protection.
- The isolated PostgreSQL/HTTP suite passed 26 cases, including actual LOCAL
  media upload; fixture ownership, durable duplicate/claim/cancel races;
  unsubscribe versus WhatsApp consent; current actor/contact/partner/entitlement
  changes; unknown outcomes and post-acceptance persistence failures.
- Twelve Chromium cases passed on the current local candidate: plain library
  compatibility, visual modules/preview/reload/reuse, SMS templates/schedule/cancel,
  and five independently authored draft/upload/send race cases. Light/dark mobile
  checks include visible portal appearance, no horizontal page overflow and
  text/error contrast of at least 4.5:1 for the inspected controls.
- Root separately ran both real BullMQ repeat scanners against a fresh isolated
  database and reserved Redis database. Missing-provider jobs failed definitely,
  persisted the result and were not reclaimed on another real queue job. No
  provider request was made. See `outputs/marketing-worker-acceptance.json`.

Real sender/gateway accounts, SMTP/SMS acceptance, public media reachability,
provider delivery/bounce/open/read receipts, inbound SMS/email Inbox transport
and production deployment remain separate checks. Fixture acceptance must not
be described as live delivery or complete parity for every portal.
