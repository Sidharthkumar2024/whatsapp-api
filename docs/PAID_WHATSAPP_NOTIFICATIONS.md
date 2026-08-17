# Paid WhatsApp operational notifications

This module is separate from Ask for Reviews. Ask for Reviews is a customer
campaign. Operational notifications tell an authenticated workspace user that
their account logged in, a customer replied, or a scheduled weekly/monthly PDF
report is ready.

## Roles and screens

- SuperAdmin: `/platform-settings` enables the platform sender and selects one
  approved `UTILITY` template for each event. Template variable count must match
  exactly; an extra or missing variable is rejected before configuration is
  saved.
- Customer user: `/settings/whatsapp-notifications` stores one delivery number
  and three independent on/off switches. The screen also shows the latest 30
  attempts and current per-notification wallet cost.
- SuperAdmin operations: `/platform-health` shows real server/security telemetry
  and suspicious request evidence.

## Template contracts

1. Login: `{{1}}` user, `{{2}}` ISO date/time, `{{3}}` source IP.
2. Inbound reply: `{{1}}` user, `{{2}}` contact, `{{3}}` safe preview,
   `{{4}}` inbox link.
3. Report ready: `{{1}}` user, `{{2}}` frequency, `{{3}}` format,
   `{{4}}` authenticated analytics link.

The report event is emitted only after the existing scheduler has generated and
sent the PDF report. WhatsApp carries a readiness alert and dashboard link; it
does not expose an unauthenticated public PDF URL.

## Charging and replay protection

The notification is never sent when `WALLET_BILLING_ENABLED=false`. The platform
cost is at least one integer WhatsApp credit, even if a general send rule is set
to zero.

1. A unique `(userId, eventType, referenceId)` delivery row collapses retries
   before Meta.
2. A serializable wallet debit reserves the charge using the delivery id. This
   prevents parallel notifications from all reading the same old balance.
3. Meta provider handoff occurs only after the reservation succeeds.
4. Immediate provider rejection releases the exact reservation.
5. A final Meta `failed` callback releases it under a separate unique ledger
   reference. Callback replays cannot create a second credit.
6. Successful sends keep the reservation as the final charge.

Payment plan/recharge crediting uses the same wallet ledger's unique
`(wallet, referenceType, referenceId)` invariant. Targeted tests cover ordinary
replays and the concurrent unique-key race.

## Production activation

1. Apply migration `20260812220000_server_security_paid_notifications`.
2. Fund tenant WhatsApp wallets and set `WALLET_BILLING_ENABLED=true`.
3. Configure the platform Meta sender in SuperAdmin Platform Settings.
4. Import/approve the three UTILITY templates with the exact contracts above.
5. Enable notifications, select all three templates and run a test account with
   enough credits.
6. Confirm Meta sent/delivered/failed webhooks hit the production callback.
7. Keep a VPS host agent/node exporter for SSH, firewall, kernel, CVE and
   multi-container monitoring; the application screen is not a SIEM.
