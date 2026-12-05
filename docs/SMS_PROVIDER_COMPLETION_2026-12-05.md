# SMS provider setup — 5 December 2026

`/sms` now separates **Twilio native** (`TWILIO_NATIVE`) from the existing JSON
gateway configurations. This change supplies a native transport and setup
validation. It is not evidence of a live SMS, carrier delivery or deployment.

## Setup and compatibility

- New setup offers Generic JSON gateway and Twilio native. Previously saved
  `TWILIO` and `MSG91` records remain visible as saved JSON proxies and keep
  their original URL, Bearer/JSON payload and behavior. They are never silently
  reinterpreted as native integrations. No native MSG91 adapter is advertised.
- Twilio native takes a **Twilio Account SID**, **Twilio Auth Token** and
  **Twilio From number** in international `+` format. The sender must be
  SMS-capable and authorized by Twilio. Credentials are encrypted in the
  existing fields and never returned publicly. Blank fields preserve an
  existing native connection; switching from a proxy clears old credentials
  unless fresh native values are explicitly entered, including disabled saves.
- A disabled incomplete setup can be saved. Enabling native requires a valid
  Account SID, token and international sender. Native manual sends also reject
  an incomplete configuration or a recipient without explicit `+country code`
  before creating a new send attempt. Country codes are not guessed.
- There is no editable native Gateway URL. The stored origin is fixed at
  `https://api.twilio.com`, preserving the existing SMS access/fingerprint
  guard. Dispatch derives the account-specific Messages endpoint from the
  decrypted SID and never uses a configured proxy URL for native sends.
- This slice uses Account SID/Auth Token authentication. Separate API-key
  credentials, regional endpoints, alphanumeric senders, Messaging Service
  senders and native provider-side scheduling are outside this contract.

Twilio determines sender and destination permissions, trial-recipient
verification and charges. A saved configuration is not a provider health
check. Opening or saving setup sends nothing. The customer must explicitly
choose Send SMS, a broadcast or the existing Nexa Flow schedule workflow.

## Dispatch and recorded outcomes

The adapter uses the documented HTTPS Messages POST with Basic authorization
in the header and form-urlencoded `To`, `From` and `Body`. It uses the existing
public-destination transport, rejects redirects and executes the existing
fresh recipient/operator/configuration/claim guard immediately before the
request. Outbox scheduling and request idempotency remain unchanged.

A positive creation receipt must match the saved account, sender, recipient,
body and outbound direction and contain a valid SMS message SID. `SENT` means
accepted by the gateway in the existing data model; the UI does not label it
delivered. Definitive rejection or a stopped pre-request guard is `FAILED`.
Uncertain writes, timeouts, ambiguous HTTP outcomes and malformed/mismatched
success receipts are `UNKNOWN` and never resend automatically. Native errors
contain no raw provider body or credentials. Check Twilio before a separately
authorized new attempt. No public status webhook or delivery receipt consumer
has been added.

## Segment estimate

The API and preview import one shared helper. GSM-7 escape characters use two
septets, with 160 for one part and 153 per multipart segment; escape pairs are
not split. Unicode keeps the existing UTF-16 code-unit calculation and 70/67
limits. This is a content estimate, not a price calculation or a claim about
the carrier's final bill.

## Verification boundary

New source tests cover fixed endpoint/form/authentication, encrypted native
setup, receipt identity, negative and uncertain outcomes, final-guard stops,
native idempotent replay, proxy compatibility and disabled-switch secret
isolation. Shared encoding cases cover extension and multipart boundaries.
Browser cases cover setup/save/failure, legacy options, explicit international
recipient sending and the shared estimate. Two isolated PostgreSQL cases
exercise native scheduled claims and operator revocation using intercepted
transport. The coordinator owns the combined runners and final results; no
live provider action was performed while authoring this slice.

Official sources checked on 5 December 2026:

- [Messages API and creation contract](https://www.twilio.com/docs/messaging/api/message-resource)
- [HTTP authentication and content types](https://www.twilio.com/docs/usage/requests-to-twilio)
- [SMS segment limits](https://www.twilio.com/docs/glossary/what-sms-character-limit)
- [GSM-7 escaped characters](https://www.twilio.com/docs/glossary/what-is-gsm-7-character-encoding)
