# Meta webhook subscription inspection — prepared, not executed

`inspect-meta-subscriptions.py` is inspection-only. It has no apply, POST, DELETE, challenge or token-rotation mode. Do not run it until the user's pending manual browser step has finished and control is returned.

## Documented API boundary

The current [App subscriptions reference](https://developers.facebook.com/docs/graph-api/reference/app/subscriptions/) requires an App Access Token for `GET /{app-id}/subscriptions`. Its Creating → Limitations section explicitly excludes **Instagram and WhatsApp** from creation through this edge and directs setup to the App Dashboard. A supported Page subscription POST is not a documented replacement for WhatsApp/Instagram app callback configuration. No unsupported write is included here.

The [WhatsApp webhook overview](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/overview) also directs field selection to WhatsApp/Configuration or Use cases/Customize/Configuration. Configuring the app endpoint differs from installing the app on a particular WABA or Page; this inspector does neither installation nor customer-asset access.

## Secret handling and guards

- Intended only for authenticated root on `129.121.186.160`, the existing current release and running `nexaflow-api-1`.
- Resolves credentials inside `/app` in that API container through the **existing** `getMetaAppCredentials()`, `getMetaWebhookVerifyToken()` and `getPlatformSettingsView()` helpers. The helper/encryption/Graph source hashes are pinned. Expected App ID is `1881606356200723`; API origin must be `https://api.nexadly.com/`.
- Shared verify-token precedence stays unchanged: encrypted or legacy platform setting → `META_WEBHOOK_VERIFY_TOKEN` → `WHATSAPP_WEBHOOK_TOKEN`. Instagram first uses `IG_VERIFY_TOKEN`; Facebook first uses `FB_VERIFY_TOKEN`. `platform_setting` deliberately covers both encrypted and legacy saved forms because the safe view exposes presence, not ciphertext.
- Uses the existing server-only App ID/App Secret combination in an Authorization header for exactly one GET to the fixed official Graph host. [Official App Access Token methods](https://developers.facebook.com/documentation/facebook-login/guides/access-tokens)
- No secret leaves the container. Parent process captures helper/provider output and stderr, validates an exact metadata schema and prints only booleans and fixed source/error labels. Unknown callbacks, field names, provider errors and response bodies are not echoed. Redirects and oversized responses are rejected.
- Reads the running logging helper with a nonsecret probe; it does not send a webhook verification request. Facebook/Instagram callback query redaction must be deployed before any later verification that carries a real token in the URL.
- No environment/source/database mutation, files copied into the container, restart, scope grants, token generation, customer-data calls or new caches.

## Expected metadata

The report states whether the app/origin match; whether each existing credential is configured and which named source wins; whether callback queries are redacted; and whether the subscriptions API lists each target with the expected callback/active status/fields. It never reports credential values or arbitrary Graph data.

| Object | Expected callback | Fields inspected |
| --- | --- | --- |
| `whatsapp_business_account` | `https://api.nexadly.com/webhooks/whatsapp` | `messages`, `message_template_status_update`, `account_update` |
| `instagram` | `https://api.nexadly.com/api/v1/instagram/webhook` | `messages`, `comments` |
| `page` | `https://api.nexadly.com/api/v1/facebook/webhook` | `messages`, `feed` |

`listed: false` means not returned by this GET, not proof that a Dashboard-only object's configuration is absent. Check the Dashboard for WhatsApp/Instagram. Successful inspection is not App Review approval, app publication, Page/WABA installation or evidence of actual webhook delivery. Unpublished/Standard Access restrictions still apply.

After secure transfer to the intended root-owned location, the prepared invocation is simply:

```sh
python3 /root/nexaflow-migration/meta-subscriptions-20261210/inspect-meta-subscriptions.py
```

There are no credential arguments. A blank write-only Super Admin field does not justify rotating an existing working fallback token. Any later Dashboard transfer of the existing verify token needs its own protected operator path; this inspector intentionally cannot reveal it, and the App Secret must remain server-only.

## Local validation only

Python parsing, Node syntax-only validation, valid metadata acceptance and four malicious/secret-bearing metadata rejection fixtures passed. No server command, actual provider request or credential resolution was executed during preparation.
