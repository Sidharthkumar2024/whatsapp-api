# Current saved WhatsApp primary: read-only diagnostics

Prepared 2026-12-10. Not executed against production. No runtime edits, push, token rotation, registration, deregistration, subscription change or message send.

Use `check-current-primary.sh` on the existing correct VPS. It contains an11.3KB self-contained `docker exec` heredoc, uses `nexaflow-api-1`, checks exact host IP129.121.186.160 and defaults to compact one-line JSON. It does not write a file inside the container. `META_PROBE_COMPACT=0 bash check-current-primary.sh` returns the full allowlisted JSON including granted scope names. Compact output retains phone/WABA health entities, generic health messages, counts and status/error codes. `check-auth-metadata.sh` is a separate2.9KB metadata-only auth check.

Both wrappers are executable script artifacts; root handles transfer/paste and live execution. The readable sources are `probe-current-primary.cjs` and `probe-auth-metadata.cjs`. The `.compact.cjs` files are their esbuild-minified equivalents. Do not use the older fixed-old-number probe: it does not dynamically resolve this new primary. The new sources explicitly handle Node's `[stdin]` entrypoint as well as file execution; Node heredoc execution has no `require.main`.

## Binding and attribution

1. Old number row `cmxhmobul00138xq99xo67par` supplies only the tenant anchor. Its disabled status is reported.
2. Observed new row `cmxhq11fk0016oqtt3p87i4pj` must belong to that tenant. The unique active primary is independently resolved from saved tenant primary phone/WABA plus active primary mirror. Multiple candidates, mismatched tenant/phone/WABA, a different current row, missing credentials or inactive tenant fail closed before Graph calls.
3. After all GETs, the primary set, saved phone/WABA/business scope and encrypted token are rechecked. Drift discards provider/count details. The operation must be rerun against a stable primary; no fallback to the disabled number occurs.
4. Current-number conversation/message counts require `Conversation.wabaNumberId === current.id` and tenant+WHATSAPP. Workspace totals and legacy unbound totals are separate. Legacy null-number chats are never attributed to this newly selected primary. Latest stored receipt and saved inbound timestamp are metadata only; no sender, message body or display phone is emitted.

## Provider reads and safe output

Only GET requests to `https://graph.facebook.com/v<version>` are allowed; redirects are rejected, timeouts10s, response bodies capped at256KiB. Paths are limited to debug_token and numeric saved IDs with subscribed_apps/subscriptions/settings. Decrypted tokens remain only in process memory/request auth. Imports are silent and a Prisma middleware rejects non-read operations. The app credential resolver was inspected: its relevant load path only reads settings. No ensure-primary or sync helper is imported.

GETs: token debug/granted scopes/app match; selected phone status, code verification and health; selected WABA `id,primary_funding_id,health_status` in one funding GET; subscribed app match; canonical callback/messages subscription; selected phone calling settings. WABA health is reported separately from phone/calling. Funding attachment is only a Meta-reported identifier-presence check, not proof that a card can be charged or that billing is eligible.

Health entities are retained only when their ID exactly matches the selected current PHONE_NUMBER, saved WABA, expected APP or saved tenant BUSINESS ID. The BUSINESS marker is parsed from the existing plain/`meta-direct:v1:` saved format for identity matching; this probe does not grant verification. Unknown/missing/mismatched entity IDs are counted as unattributed and their errors are not reported as this phone's errors. Entity IDs are never printed.

Health error output is code plus a fixed message/category: BILLING, CALLING or OTHER. No excerpt of the provider's raw description is emitted. All top-level errors are only fixed stage, HTTP status and numeric/enum code. Calling output omits SIP servers, usernames/passwords, routing and people. Subscribed-app pagination is not followed; if no app match is found on a page with a next link, match is unknown/null.

`check:complete` means the diagnostic finished, not that messaging works. False/null token, permission, health, funding and webhook results remain explicit. Partial/unavailable exits1 after printing its JSON. The read-only auth check emits only flag booleans and exact/normalized canonical origin matches; it emits no env value, client ID, secret suffix, allowed domain, cookie or token. It does not test a browser login or prove cookie behavior.

## Validation

Readable and compact probes pass the isolated six-case native Node fixture suite: dynamic current binding, exact/unbound counts, filtered phone/WABA/business/app health entities, billing/calling message redaction, foreign/ambiguous primary rejection, final primary/token drift, fixed-origin rejection, sanitized provider errors, blocked accidental DB writes and metadata-only auth output. Syntax checked with `node --check`; wrappers checked with `bash -n`. No live Graph/API/DB requests were made by these tests. Wrapper hashes are in `manifest.json`.
