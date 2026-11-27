# Instagram and Messenger Inbox ingestion

Signed social webhooks return 200 after message persistence and comment handling
finish. A storage or ambiguous-binding failure returns 503 so Meta can retry;
unsigned payloads still return 403. Echoes, self messages, deleted-message events,
missing provider message IDs and inconsistent receiving IDs create no Inbox row.

Each new social contact includes the receiving account in its synthetic key.
Inbound `Message.metaMessageId` uses
`omni:<CHANNEL>:<receiving-account>:<digest>`, where the digest binds tenant,
channel, receiving account and signed provider message ID. A serializable
transaction and contact-scoped advisory lock protect first-contact and active
thread creation. Only serialization conflicts are retried. Replays return the
existing message without another realtime emission or DM rule match. Active
account ownership and tenant/parent status are checked inside the transaction.
Webchat retains its existing session identity and WhatsApp keeps its separate
inbound path.

Manual social replies derive the receiving account from a verified inbound
message in that conversation. They require exactly one matching active
credential owner, verify Meta's account identity, recheck the saved binding and
require a provider message ID before recording SENT. Provider diagnostics and
tokens are not copied into error messages. Unsupported outbound audio, video and
documents fail before any text or media send; the adapters currently send text
and image only.

Historical social threads do not have this receiving-account proof. They remain
in history, but replying requires a newly verified social thread; a new inbound
message is not claimed to repair or merge the old thread automatically. No
existing conversation or message is deleted or rewritten.

Incoming attachments are retained as an explicit text placeholder directing the
operator to Instagram or Messenger. This change does not add media downloading,
message edit/delete synchronization, social delivery/read callbacks, native push
notifications, or automatic dispatch of returned Instagram DM rule matches.
Connection setup still needs verified ownership and the correct approved Meta
permissions. Real provider acceptance, messaging windows and production traffic
have not been tested by these source checks.

Verification uses mocked signed webhook/provider fixtures and an isolated local
PostgreSQL database. It covers concurrent duplicates, separate receiving Pages,
shared-thread creation, foreign/ambiguous bindings, stale credentials, unsupported
media and failed persistence. The disposable database is removed after testing.

Provider references: [Messenger webhooks](https://developers.facebook.com/docs/graph-api/webhooks/getting-started/webhooks-for-messenger/),
[Messenger message handling](https://developers.facebook.com/docs/messenger-platform/getting-started/quick-start),
and [Instagram Messaging changes](https://developers.facebook.com/documentation/business-messaging/instagram-messaging/changelog).

## Connected channels screen

`/channels` reads each permitted channel independently and reports saved settings,
missing setup, expired/incomplete credentials or an unavailable check. A saved
account is not labelled as verified delivery. Facebook reads the real
`/social/accounts` response, including Page ID and token-presence fields; other
social platforms are not mistaken for Messenger accounts. Website widget
installation is explicitly unchecked.

WhatsApp Embedded Signup readiness comes from its existing config endpoint;
connect and reconnect remain user actions in WhatsApp settings. Instagram and
Messenger currently offer manual account setup, not automatic OAuth. Their
webhook destination alone does not verify ownership or subscribe an account.
The screen preserves those setup links, never starts OAuth, subscribes accounts
or sends a provider message on load, and clears channel results when the browser
account changes. Credentials themselves are not returned or displayed.

Inbox channels and ecommerce integrations are separate sections, with local
provider marks and existing Shopify, WooCommerce and Orders/Catalogs destinations.
Website live chat appears once under the Conversations sidebar category.
