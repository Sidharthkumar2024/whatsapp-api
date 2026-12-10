# Durable inbound acknowledgement correction

## Scope

Three API runtime files only: `apps/api/src/routes/whatsapp.routes.ts`, `apps/api/src/services/whatsappWebhook.service.ts`, and `apps/api/src/services/optIn.service.ts`. Two test files are included in the review diff. No database migration, schema, dependency, environment, web, APK, credentials, provider subscription or payment change is required. Nothing was pushed or deployed by this change.

Successful ordinary inbound acknowledgement now follows the complete batch of contact, conversation, message and message-bound consent writes. Transient persistence errors return 503. The existing verified-signature, tenant/receiving-number and provider-message deduplication checks remain. Media, provider read receipts, notifications and automation follow the acknowledgement. Per-batch follow-up closures run in message order, with one closure failure isolated from the next. Existing receipt and form retry behavior is retained.

STOP remains atomic with its message. Explicit/implicit opt-in now commits in that same verified message transaction, preserving START→STOP and STOP→START order and preventing a message-only commit from suppressing a failed consent write on retry. Consent notifications use the returned committed result. A failed consent notification is isolated so media and realtime follow-ups for that same message still run.

Signed inbound that cannot resolve a number/workspace/thread/message emits only a reason enum and count; no customer text, token, raw payload or provider identifiers are included. Persistence and top-level follow-up errors use generic messages.

## Validation

Seven targeted suites passed, 86 tests total, including 33 inbound route tests. The new route tests hold each core write pending to prove no early 200; reject each core write to prove 503/retry; hold the final batch write; preserve earlier committed work on a later failure; isolate post-ACK follow-up failure; validate safe routing diagnostics and fail closed before contact writes for missing/invalid sender phones; and exercise real message/consent persistence with stateful START/STOP, replay, and consent rollback fixtures.

```sh
npm exec --workspace=@nexaflow/api -- vitest run src/routes/whatsappInboundMedia.routes.test.ts src/routes/whatsappDeliveryWebhook.routes.test.ts src/routes/whatsappAccountUpdate.routes.test.ts src/routes/whatsapp-calls.routes.test.ts src/services/whatsappWebhook.service.test.ts src/services/whatsappInboundConversation.service.test.ts src/services/optIn.service.test.ts
npx tsc --noEmit -p apps/api/tsconfig.json
```

The API typecheck passed. Test output is retained in `/tmp/nexaflow-durable-ack-final-regression.log`; typecheck output in `/tmp/nexaflow-durable-ack-types.log`. Existing controlled payment-claim fixture warnings do not fail these tests.

## Exact review artifacts and production guard

`source.patch` is generated against the exact `.before` snapshots, preserving earlier dirty source/test changes. `selected-files.json` records before/after SHA256 values and classification. The route baseline matches the Retention payload dependency guard. The two changed service baselines are not enumerated in that guard, but match `outputs/pre-deploy-completion-2026-12-05/source-manifest.json`. A deployment must verify all three live preimage hashes before applying; the old route-only guard is insufficient for the new service changes. Unchanged direct dependencies retain their current production checks. No worker rollout is needed for this API route behavior.

## Limits and live investigation

This fixes a confirmed reliability defect: the old route returned 200 before ordinary inbound persistence and only logged later failure. It does not establish that the user's missing live Hi reached this endpoint or failed at that point. Incoming receipt must still be traced at the signed callback/receiving-number/database boundary. Billing restrictions and phone code-verification state are not inbound gates in this path.

Post-ACK follow-ups remain best-effort in process. There is no durable outbox or exactly-once automation guarantee. This patch promises durable inbound persistence before 200, rather than durable completion of every follow-up.
