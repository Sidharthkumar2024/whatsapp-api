# Inbox channel rollout

Super Admin → channel availability controls WhatsApp, Instagram, Messenger and
web chat. The nullable `PlatformSetting.channelAvailability` JSON field preserves
existing installations: missing supported keys default on. Telegram is always
unavailable. Invalid saved JSON and failed availability reads never grant access.

Authenticated `GET /api/v1/channel-availability` returns effective `channels`
booleans and `updatedAt`. The tenant comes from authentication. Global settings,
tenant restrictions and marketplace access intersect; a product grant cannot
reopen a globally disabled or explicitly tenant-restricted channel. `/auth/me`
includes `channelWhatsApp`, `channelInstagram`, `channelMessenger` and
`channelWebchat` in its effective feature map.

Platform operators can read `GET /api/v1/admin/channel-availability`. Only Owner
and Operations can PATCH `{channels: {INSTAGRAM: false}, expectedUpdatedAt}`.
The strict payload accepts supported boolean keys only. A serialized transaction
rejects a stale timestamp with 409 and writes the audit alongside the setting.
Support impersonation cannot mutate this setting. Responses are not cached.

Runtime guards cover Inbox lists, counts, direct conversation URLs, bulk read,
reply preflight and sends; customer WhatsApp configuration; Instagram accounts,
platform-specific rules and post lookup; social account connection and listing;
public web chat; IG/Messenger transports and comment dispatch. Shared conversation
audiences suppress disabled-channel realtime and push previews. Signed inbound
WhatsApp/Meta webhooks still persist messages. History and credentials are kept;
disconnect/delete and platform oversight retain their existing authorization.

All current WhatsApp message wrappers in `services/whatsapp/index.ts` pass through
the guarded routed sender, including retries, templates, media, forms, catalog
and interactive messages. Template fee preparation is gated before its write.
The direct read/typing receipt path skips disabled channels. WhatsApp call
acceptance is gated; reject/terminate cleanup remains possible. Repository search
found no runtime call sites using `getDefaultProvider`, `resolveWhatsAppRoute` or
adapter imports outside that module. Direct provider adapters remain low-level
implementation code, so future send code must use the guarded wrappers.

This is a runtime rollout control. It does not unsubscribe provider webhooks,
cancel scheduled jobs, delete history, revoke credentials, or provision a
provider capability. Already accepted external requests cannot be recalled.
Deploy the additive migration before the API/worker release, then verify actual
roles and provider delivery separately from local fixture tests.
