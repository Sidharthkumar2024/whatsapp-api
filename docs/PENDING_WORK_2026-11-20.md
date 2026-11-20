# Nexa Flow: remaining work and implementation order

Status checked: 20 November 2026. This is a work plan, not a claim that every provider integration is live.

## Later implementation update on the same day

The earlier checklist below is retained as the agreed scope. Partner/Agent/mobile UI is now published and running on the VPS at `55d504f6732f563ba74551f097311ffc868be5fb`; its production build and 274 browser checks passed, with one credential-dependent skip.

The next source candidate implements separate managed-customer retail prices, owner-only merchant settings (Razorpay/Stripe/SwiftUPI), immutable payment/invoice snapshots, wholesale settlement, configurable account bundles and an opt-in unpaid-account lifecycle. It also adds explicit Shiprocket order/chat bindings and status-triggered drafts, redesigned Learn guides and an Inbox Razorpay payment action. These features require the combined release's final checks and deployment; local code or mocked responses are not live-provider acceptance. Merchant collection and new tier policies remain off until configured.

The calling review is complete for the observed settings and empty call log, not for a live audio call. Current production has the Meta settings switch and a clearly labelled demo. Real incoming WebRTC/media and native background ringing are separate implementation and provider-acceptance work. The user's later AI Meta Ads request is explicitly deferred in `AI_META_ADS_FUTURE_SCOPE.md`.

Still externally gated: actual merchant/tax/provider acceptance, current Meta credentials and eligible number, Apple signing/distribution, production push configuration, saved GitHub deployment secrets, complete formal security coverage and final authenticated parity where references are unavailable. The existing iPhone distribution, production passkey acceptance and future Meta credit-line activation must not be marked done from these local changes.

## Verified completed

- Nexadly corporate site and the WhatsApp platform run on the dedicated VPS 129.121.171.118. Seven DNS A records point there; unrelated mail and verification records were retained.
- Existing accounts, password hashes, encrypted Google/SMTP configuration, database, media, Redis data and Android APK were migrated. Production schema migrations and readiness checks passed.
- Nexadly's old hosting was removed from 129.121.119.25. Adgrowly stayed healthy; approximately 10.59 GB of unused build/download cache was reclaimed. The old WhatsApp application/database/worker are stopped; a transition proxy and private backups were retained.
- Corporate header spacing and Products → WhatsApp API are live. Corporate GitHub deployment is running through its reviewed unprivileged updater.
- The DoubleTick-inspired WhatsApp landing update is live at application commit 32136b40: five interactive product previews, integration ribbon, animations, keyboard/touch controls and reduced-motion support.
- GitHub browser CI was repaired and passed 268 checks with one credential-dependent skip at 6dbed366. Application runtime is unchanged between those two commits.
- Partner and Agent both passed real local browser sign-in. Safari has separate authenticated Partner and Agent sessions.
- Partner's new UI is implemented locally: shared customer-style appearance, Dashboard and Customers redesign, 23 additional Partner page updates, larger controls and business-facing navigation. API keys no longer appear in Partner navigation; the legacy page redirects to Customers. Backend keys and APIs were not deleted.
- Partner UI typecheck/build, six focused interaction checks and sixty real light/dark/mobile views passed. Its integrated browser run passed 269 checks, skipped one, and failed one old theme-preference fixture. These Partner changes are not yet pushed or deployed.

## Ordered work list

| Order | Workstream | Remaining work | Completion evidence |
|---|---|---|---|
| 1 | Finish the current UI release | Fix the Agent sidebar's light profile-card patch in dark mode. Update the white-label test to use the shared theme preference, rerun that flow and relevant Agent appearance checks, then publish and deploy the reviewed Partner/Agent UI. | Readable light/dark screenshots, passing focused/browser checks, guarded GitHub push and live VPS smoke checks. |
| 2 | Establish the commercial source of truth | Separate direct-customer software prices, partner subscription/package prices, partner wholesale account costs and the partner's retail customer prices. Super Admin controls wholesale/master prices; white-label retail changes cannot rewrite platform costs. | Tests that changing one catalog does not change another or retrospectively rewrite an issued invoice. |
| 3 | Referral reseller and white-label models | Make commercial referral/reseller terms independent of provider-routing labels. Define the referral entitlement and eligible confirmed-payment commission. Preserve existing users and history. | Role/tenant isolation and idempotent commission tests. No unapproved percentage. |
| 4 | White-label customer management | Keep partner branding and domains while the platform Meta app stays centrally managed. Customers still authorize their own WhatsApp business account/number. Keep app secrets and provider credentials server-side. Review Super Admin/partner customer access, support impersonation and safe reconnect/reset permissions. | No secret fields in partner/customer API responses; scoped, audited support sessions; explicit reset behavior. |
| 5 | Account bundles, capacity and wallet | Add Super Admin-configurable bundles, including the requested single-account and multi-account options. Track included, used and purchased account capacity separately from money and message usage. Support buying an additional account or bundle through the approved wallet/payment flow. | Capacity cannot be oversold by concurrent requests; retries cannot duplicate a debit or entitlement. |
| 6 | Seven-day payment window | Store the due time and payment status for an unpaid activation/renewal. Show reminders and the due date; confirmed payment clears the obligation. Apply the approved suspension scope after seven days, retain data and restore eligible access after payment. | Boundary/time-zone, duplicate-job, payment-versus-suspension race and reactivation tests. Confirm the suspension target before enabling the rule. |
| 7 | Partner payment gateways | Add tenant-scoped partner gateway settings so eligible white-label customer payments reach the partner's own merchant account. Keep this separate from the platform's collection of wholesale/package fees. Provide Razorpay and Stripe through the existing adapters. | Signed, merchant-bound callbacks; amount/currency/order ownership checks; idempotent invoices and entitlements. |
| 8 | SwiftUPI integration | Inspect the user's SwiftUPI API and verification contract, then add its provider adapter, settings, payment status and webhook handling. Do not treat an unverified client notification as a confirmed payment. | Verified transaction status, signatures where supported, tenant binding and duplicate/retry checks. SwiftUPI API capability has not yet been verified in this pass. |
| 9 | Customer checkout, invoices and alerts | Connect the final price catalogs to real purchases, tax configuration and immutable invoice snapshots. Make purchase/renewal/expiry notices and Partner/Super Admin reporting follow the verified payment and entitlement state. | Real gateway acceptance once merchant credentials are configured; no invoice/activation on an unconfirmed payment. |
| 10 | Future platform Meta credit line | Keep current customer-direct Meta payment active. After provider approval/configuration, add explicit WABA attachment/eligibility, country/category cost and selling-rate versions, wallet settlement, refunds/adjustments and reconciliation. | Rates approved by Super Admin; signed usage events and idempotent settlement. Disabled until the commercial and provider setup is ready. |
| 11 | Complete release review | Finish authenticated MeAPI screen/button comparison where current references are available. Review the final release's security boundaries and resolve findings; the older unfinished formal scan is not a clearance for this source. Keep the completed auth/payment/SSRF and dependency checks as evidence of their actual scope. | Current immutable-source review report plus browser and relevant API checks. |
| 12 | Finish automatic VPS deployment | User saves the two prepared Production secrets in GitHub; rerun the failed deploy job and verify a real automatic deployment. Workflow source, Linux verification and dedicated server SSH access are ready. | GitHub deployment success and matching live release. Browser policy requires user entry of the new stored credentials. |

## Explicitly deferred / external prerequisites

- Meta Tech Provider onboarding is paused at the user's request. Its Terms were explicitly accepted and independent onboarding started, but Business Verification/App Review are incomplete. No registration number, phone, credit line or app keys were entered. Resume only when requested and with the correct company registration details.
- Live Meta delivery, calling and conversion acceptance require the approved real Meta configuration and an eligible connected number.
- An iPhone signed build/distribution was requested earlier and remains unverified; Apple signing/distribution setup must be checked separately. Android APK is already downloadable and checksum-verified.
- Production passkey enablement and end-to-end acceptance should be recorded explicitly rather than equating local passkey tests with a completed live rollout.

## Decisions that must remain configurable

- The monetary amounts and message prices spoken as “assume/for example” are examples, not final rates. Do not hardcode them.
- Basic/Standard/Premium names and entitlements must be mapped consistently to the effective catalogs, while preserving existing plan/subscription identifiers and historical invoices.
- Bundle quantities, prices, validity, extra-account fees, referral share and eligible events are controlled by Super Admin.
- Clarify whether the seven-day suspension affects only the unpaid customer activation or the entire partner account. Proposed safe default: isolate the unpaid account and preserve already-paid accounts.
- A WhatsApp “reset” must have an explicit meaning: reconnect credentials, reset connection setup, or deregister a number are different operations. Preserve conversations and customer data unless a separate, explicit data operation is authorized.

## Implementation sequence

1. Finish and ship the current UI fixes.
2. Finalize the above commercial definitions and connect the effective catalogs.
3. Implement bundles/wallet obligations and the seven-day lifecycle.
4. Connect partner merchant gateways and SwiftUPI, then verify payments/invoices/alerts.
5. Complete the current-source security/parity review and release checks, then deploy and verify.
6. Resume Meta onboarding later, as requested; enable future credit-line billing only after its own provider and rate acceptance.
