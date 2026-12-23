# WhatsApp Calling history and setup layout

Incoming WhatsApp Calling gains a dedicated history workspace at `/whatsapp-calls` and a foreground Android history screen. Users can filter accessible calls by number, answered/missed/declined/failed status and inclusive local dates, paginate results and open an authorized linked chat. Existing incoming Answer, mute, end and per-number policy controls are retained.

The WhatsApp setup page now uses three equally sized desktop connection cards with aligned actions, compact initial guidance, consistent number cards and readable light/dark surfaces. Real timeout, registration, billing and reconnect warnings remain visible.

History uses the existing Calling rollout and channel/permission gates. The API rereads current tenant, membership, assignment and number scope before filtered pagination and projects an explicit safe DTO. History does not open the microphone, signal a call or change Meta settings. Legacy telephone/AI calling routes remain separate.

The Android preview is version0.2.10, code11, with the same preview package and certificate. It is not a production-signed Play artifact or evidence of physical-device call audio.

Validation covers30 API cases,6 shared date/status cases,12 Android cases and24 browser cases, with a production web build and API/web/mobile type checks. The new web scope has zero lint findings. The existing incoming-call panel retains its published8 ref-rule errors and1 render-clock warning; the history link adds no lint regression there. Browser fixtures use synthetic users and intercept provider requests. Read-only independent review found no blocking access/privacy issue.

Deployment and live Meta activation are separate evidence. No new schema, rollout flag, provider permission, number activation or customer messaging is part of this change. Outgoing calling remains Coming soon; background/locked-device ringing and real audio still require acceptance.

Meta production prerequisites include Cloud API, the calls webhook, messaging permission, an eligible2,000-recipient messaging tier and explicit number calling enablement. Public test numbers/sandbox have a documented tier exception and still need calling enabled. See [Meta Calling documentation](https://developers.facebook.com/documentation/business-messaging/whatsapp/calling).
