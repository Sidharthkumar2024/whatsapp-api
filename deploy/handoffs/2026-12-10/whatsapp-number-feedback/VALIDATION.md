# WhatsApp number feedback UI correction — 10 December 2026

## Scope

Two runtime pages only: WhatsApp number details and WhatsApp Settings. One focused browser test file. Exact before snapshots and before/after SHA-256 values are recorded in `selected-files.json`. `source.patch` is the selected UI/test diff.

Deregister now explains why it is unavailable and requires a checked, active, Meta CONNECTED number plus exact typed phone-number ID. It shows pending and provider success/error feedback next to the action. A successful deregistration invalidates the old status before refreshing; a failed refresh stays unknown and cannot enable repeat deregistration. The result receives keyboard focus so it remains visible on mobile.

WhatsApp Settings distinguishes saved credentials from live Meta phone/messaging health. Known DISCONNECTED, blocked, unverified, unavailable and unchecked states do not appear as healthy Connected. It does not register or reconnect a number automatically.

## Validation

- 13/13 related mocked browser tests passed: `whatsapp-number-feedback.spec.ts`, existing `whatsapp-number-disconnect.spec.ts`, and existing `whatsapp-setup-warnings.spec.ts` (one worker).
- `npx tsc --noEmit -p apps/web/tsconfig.json` passed.
- Frozen Inbox API files remain unchanged against the parent's immutable selected-file manifest.
- React best-practices checklist applied: derived health state in render; focus effect only for DOM feedback; no new dependency, data-fetch waterfall or cache; hooks remain unconditional; accessible status/alert feedback; mobile visibility and exact destructive confirmation covered.
- All browser API responses were local fixtures; external provider requests were aborted. No real deregistration, reset, registration or provider write was executed.
- No push or deployment performed.

## Review/deployment notes

`whatsapp-settings/page.tsx` before hash differs from the original production base because the SDK Connect Now patch is already present. Its exact snapshot hash (`78b23bccb1d41a6f5e4cd244187f01c19f82dc011d4f45e0da77212a5ebceb56`) matches the latest SDK deployment guard in `outputs/meta-sdk-deploy-2026-12-10/payload-review.json`. Guard against that latest deployed preimage; do not replace it using the older base file.

One shared preview server remains running at http://127.0.0.1:4317 (command session 89216) for the other UI agent. The existing cache is reused and no dependencies were installed.

## Full WhatsApp erase request

No erase endpoint or reset behavior was implemented. The existing Super Admin primary-connection reset preserves chats/templates and does not call Meta. A full data erase is a separate operation. The parent and admin-navigation agent own the detailed scope/design; key boundaries discovered here are tenant- and channel-scoped deletion, relation-free notes/form responses, multi-channel flow/CRM preservation, in-flight worker/webhook recreation prevention, and retained billing/audit evidence. Global queues or shared storage must not be cleared for one customer. Provider deregistration and remote Meta object deletion remain separate operations.
