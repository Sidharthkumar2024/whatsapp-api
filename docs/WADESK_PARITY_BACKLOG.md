# WaDesk-parity feature backlog

Captured from the user's 2026-06-27 request (reference: the WaDesk reference app).
Built one verified vertical slice per `code`. Check off as shipped.

> **Recon note (2026-06-27):** much of this already exists in the codebase —
> the API cluster (Conversational/Template API in `public-api.routes.ts`, API
> keys, the `developer` dashboard), `Webhook`+`WebhookLog` models + `webhooks`
> page, and pages/models for **Meta Ads** (`meta-ads`), **Google Ads**
> (`google-ads`), **catalog** (`products`), **landing pages** (`landing-pages`,
> = website builder), and **calling** (`calling` + `CallLog`). Those are
> verify/polish, not build-from-scratch. Genuinely missing: Kanban (now done),
> SMS gateway, Instagram DM bot/comment→DM, dedicated Agent Tasks.

## Foundation / CRM
- [x] **Lead source + Segments** — attribute every contact to a source (website,
      meta ads, instagram ads, website form, website chatbot, AI calling, email
      marketing, SMS marketing, …); define segments filtered by source. *(shipped)*
- [ ] **Agents** — add/manage support agents.
- [x] **Agent Tasks** — add/manage/view tasks assigned to an agent. *(shipped)*
- [x] **Kanban Board** — drag-and-drop chats across label columns. *(shipped)*
- [x] **AI Usage Report** — per-tenant AI consumption/cost report. *(shipped)*

## Channels — inbound lead capture
- [x] **Chat Widget** — generate + embed a WhatsApp chat widget on a website. *(shipped)*
- [ ] **Website builder (no-code)** — landing-page builder for ads (CTA buttons).
- [x] **Instagram link** — connect an Instagram account. *(shipped)*
- [x] **Instagram DM bot (AI)** — auto-reply to Instagram DMs. *(shipped — keyword rules)*
- [x] **Instagram comment → DM** — DM users who comment on a post. *(shipped — rule replyVia=DM on COMMENT trigger)*
- [ ] **Social account connect + post scheduling** — FB / IG / LinkedIn / X /
      YouTube / TikTok; schedule + publish posts.

## Messaging APIs / developer surface
- [ ] **Conversational API** — send conversational messages via Meta REST API.
- [ ] **Template API** — send pre-approved Meta templates via API.
- [ ] **API Dashboard** — reports for messages sent via the REST API.
- [ ] **Webhook Automation** — automate flows triggered by inbound webhooks.
- [ ] **Webhook Logs** — view/manage webhook request logs.
- [x] **SMS gateway** — send SMS (provider-agnostic gateway). *(shipped)*
- [x] **Email marketing** — campaigns + sending. *(shipped — broadcast to a segment)*

## WhatsApp Calling + Voice AI
- [ ] **Setup WhatsApp calls** — enable WhatsApp calling for the WABA number.
- [ ] **WhatsApp call flow builder** — design IVR/call flows.
- [ ] **WhatsApp call logs** — log every call.
- [x] **AI Call Assistants** — voice agents (Gemini + ElevenLabs) that answer
      calls; 5-step wizard (identity, intelligence, tools, voice, recording).
      *(shipped — config layer + dashboard; live telephony dispatch later)*

## Commerce
- [ ] **WhatsApp E-commerce / Catalog** — connect FB catalog, catalog settings +
      management, orders, payments setup.

## Ads
- [ ] **Meta Ads management (AI)** — sync campaigns, create/optimize via AI
      (Click-to-WhatsApp, lead-gen, messages objectives).
- [ ] **Google Ads management (AI)** — same, for Google Ads.
