# Automatic enquiry labels

Business Admins and Team Leads with the team-management permission can open **Settings → Labels → Set up automatic labels**, or **Inbox rules → Automatic labels**.

Choose **Add auto-label** on a preset. It saves a label and editable rules together for the current workspace. A repeat click does not create duplicate rules, replace a customized rule, change an existing label's color, or enable a paused rule.

| Preset | Trigger |
| --- | --- |
| New enquiry | The first inbound message that creates a WhatsApp conversation |
| Pricing enquiry | Incoming WhatsApp text containing `price`, `quote` or `कीमत` |
| Order enquiry | Incoming WhatsApp text containing `order` or `ऑर्डर` |
| Support request | Incoming WhatsApp text containing `support`, `help` or `मदद` |

Keyword matching is case-insensitive text matching, not an AI intent prediction. Each keyword has its own saved rule, so matching any keyword adds the label. Edit the keywords or pause the rules in the list below. Existing chat labels remain alongside the new label.

These presets only add labels. They do not send messages, assign agents, change consent, resolve chats, or relabel historical conversations. Existing opt-out checks continue to apply. New-enquiry labeling does not run again just because an existing conversation receives another message.

## Setup API

The authenticated workspace API requires `TEAM_MANAGE` for both endpoints:

```text
GET  /api/v1/automation-rules/label-presets
POST /api/v1/automation-rules/label-presets/:key
```

Valid keys are `new-enquiry`, `pricing-enquiry`, `order-enquiry` and `support-enquiry`. The POST takes no configuration body. The tenant and actor come from the authenticated session; callers cannot supply another workspace. Installation uses a serializable transaction and records an audit event. Existing matching rules keep their active or paused state. A same-name customized rule returns a conflict instead of being overwritten.

This reuses the existing WhatsApp inbound automation pipeline. The presets do not add a separate classifier, queue or messaging provider. To preview an individual saved rule, use its existing **Test** action; a preview does not send a message or update a conversation unless explicitly applied.
