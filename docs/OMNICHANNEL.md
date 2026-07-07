# Omnichannel Inbox (T-042)

WhatsApp, Instagram DMs, Facebook Messenger, and website Web chat all flow
into the **same** `Conversation` / `Message` model and the one agent inbox.
Every non-WhatsApp channel funnels inbound messages through a single seam,
`ingestInboundChannelMessage` in
[`channelIngest.service.ts`](../apps/api/src/services/channelIngest.service.ts),
and agent replies go back out per channel from
[`conversationSend.service.ts`](../apps/api/src/services/conversationSend.service.ts).

The in-app hub for all of this is the **Channels** page (`/channels`).

---

## Data model

Additive, so existing rows and single-channel tenants are unchanged:

- `ConversationChannel` enum — `WHATSAPP | INSTAGRAM | FACEBOOK | WEBCHAT`.
- `Conversation.channel` (default `WHATSAPP`) + `Conversation.channelUserId`
  (the external identity: IG/FB PSID or webchat session id).
- `Contact.channel` (default `WHATSAPP`). Non-WhatsApp contacts carry a
  **synthetic** phone key `"<channel>:<externalId>"` and are **excluded from
  WhatsApp broadcast audiences** (`campaign.service.resolveAudience`) so a
  fake number is never sent to Meta.

> ⚠️ **Migration required.** These columns ship in the Prisma schema but must
> be applied before the API runs:
> ```
> cd packages/db && npx prisma db push
> ```

---

## Billing safety

Non-WhatsApp replies are **not** wallet-billed and never hit Meta's WhatsApp
API. `sendConversationReply` branches on `conversation.channel`:

- `WHATSAPP` → the normal Meta send + throttle + wallet debit.
- `INSTAGRAM` / `FACEBOOK` → persist the message, then deliver via the Graph
  `/me/messages` API (fire-and-forget; a delivery failure never fails the
  agent's reply).
- `WEBCHAT` → persist only; the visitor's widget polls for it.

---

## Channel setup

### WhatsApp
Existing flow — see WhatsApp settings. Nothing changed here.

### Instagram DMs
- **Webhook:** `https://<api-host>/api/v1/instagram/webhook`
- **Verify token env:** `IG_VERIFY_TOKEN` (falls back to `META_WEBHOOK_VERIFY_TOKEN`).
- Connect the IG account under **Instagram setup** (`/instagram`). Inbound DMs
  appear in the inbox as `INSTAGRAM`, matched by an auto-reply rule or not;
  comments are excluded (they're public, not inbox threads). Agent replies go
  back via the Graph API using the connected account's token.

### Facebook Messenger
- **Webhook:** `https://<api-host>/api/v1/facebook/webhook`
- **Verify token env:** `FB_VERIFY_TOKEN` (falls back to `META_WEBHOOK_VERIFY_TOKEN`).
- **Zero new schema** — reuses a connected `SocialAccount(platform=FACEBOOK)`
  (page `externalId` + encrypted token). Connect a page under **Social**
  (`/social`). Page DMs appear as `FACEBOOK`; `message.is_echo` events are
  skipped so our own sends don't loop back in.

### Web chat
- Embed the widget from the **Web chat** page (`/webchat`) — it renders the
  `<script src=".../public/webchat/:tenantId/widget.js">` snippet with a live
  preview.
- Visitor messages `POST /api/v1/public/webchat/:tenantId/message`; the widget
  polls `GET .../messages` for agent replies. Both are rate-limited. Identity
  is a client-generated `sessionId` in `localStorage`.

---

## Filtering

The inbox conversation list accepts `?channel=WHATSAPP|INSTAGRAM|FACEBOOK|WEBCHAT`
and shows a per-thread channel badge + a channel filter dropdown.

---

## Follow-ups (not yet built)

- Live web-chat socket transport (currently poll-based).
- Instagram/Facebook **connect wizards** (today the account/page is linked via
  the existing IG/Social settings; the webhook is configured manually in the
  Meta app dashboard).
- T-110 message-table partitioning (unrelated; blocked on the migrate-baseline
  squash).
