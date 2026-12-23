# WhatsMax reference comparison — 4 December 2026

This is a bounded reference audit using the demo supplied by the user. It is
separate from the earlier WhatsOmni/MeAPI comparison and from Nexa Flow's local
test results. It does not establish complete WhatsMax button coverage or
authorize adopting its prices, billing architecture or provider claims.

## Observed coverage

| Surface | Established observation | Unverified boundary |
| --- | --- | --- |
| Super Admin | All 26 visible menu destinations rendered titles/headings; 12 empty editors, six non-default tabs and global Search opened safely. | No saves, imports, payouts, role-denial cases, secret reveals, provider calls, every row menu or mobile acceptance. Demo disables changes and mail transport is log-only. |
| Client | Initial 25 pages plus a subsequent 23-page continuation: all 47 discovered sidebar routes and Profile rendered, across two isolated sessions. Safe dialogs/tabs were also inspected and cancelled. | The first session failure is retained historically. Rendered controls and readable internal API Docs do not establish every button, write outcome, grant or live publication. |
| Documentation | Live docs root returned HTTP 402 Deployment Paused, with no category links; an independent reader also could not reach it. | Documented capabilities cannot be inferred from the inaccessible host. This is not a claim that those features are absent. |

All isolated demo sessions were closed. No competitor data/settings or Nexa
Flow product code changed during this reference pass. Credentials, tokens,
contact details and message contents are excluded from retained reports.

## Meaningful comparison findings

| Area | What WhatsMax actually exposed | Nexa Flow comparison implication |
| --- | --- | --- |
| Website widget | The inspected Chat Widget describes a WhatsApp click-to-chat website button; General, Working hours and Domains tabs. | Keep it distinct from Nexa Flow's native visitor Website Live Chat/shared-Inbox transport. This editor does not prove the same transport or require replacing it. |
| Social publishing | Composer separates title/content/media and scheduling, alongside Posts, Calendar and Accounts. | Compare per-platform field/format handling with the already tested Nexa Flow Social flow; a visible schedule control is not successful provider publication. |
| Auto replies | WhatsApp Auto Replies is a separate surface from Social scheduling and channel setup. | Do not infer LinkedIn, YouTube or Telegram automatic replies merely from a posting scheduler. Nexa Flow's new YouTube/TG local implementations keep their own default-off gates. |
| Inbox channels | Channel filters/setup affordances include Telegram and WeChat. | These are UI observations, not a connected-provider test or proof of media, read receipt or automation parity. |
| Calling | Calling controls and empty history; Enable was disabled in the observed client state. | Does not establish working live calls or AI voice. Nexa Flow calling acceptance remains separate. |
| Commerce | Orders, Products, Stores and Shopify/WooCommerce/BigCommerce choices. | Review actual OAuth/webhook/order binding before claiming parity; a connection choice is not a verified connector. |
| Admin plan controls | One plan form with monthly/yearly prices and 21 capacity fields. | Useful discoverability reference for existing Nexa Flow plan-policy controls; it does not demonstrate customer feature-selected automatic quotes. |
| Tax/coupon configuration | Country/region/inclusive tax and coupon duration/redemption/expiry editors. | Compare workflow semantics with existing Nexa Flow checkout-tax and partner-coupon foundations; do not label these entirely missing from source or invent tax rates. |
| CMS and languages | Separate landing sections/CMS/email templates; namespace/missing-key/RTL controls. | Candidates for a focused discoverability review of existing CMS/language tools, not confirmed functional gaps. |
| Wallet/markup | Charging modes, markups, wallet settings and top-up packs. | Reference-only. Preserve customer-paid direct Meta billing, existing Nexa Flow prices and the absence of a shared Nexadly credit line. |

Source-level comparison pointers are not new runtime acceptance. In particular,
the existing Nexa Flow source includes CheckoutTaxRateCard and partner coupon
flows, so the standalone competitor menu labels alone cannot establish absence.
Nexa Flow's final local acceptance remains in
[the separate current verification report](CURRENT_LOCAL_VERIFICATION_2026-12-04.md).

## Per-surface evidence

- [Client observations and unvisited routes](WHATSMAX_CLIENT_REFERENCE_2026-12-04.md)
- [Super Admin menu, editors, tabs and limitations](WHATSMAX_ADMIN_REFERENCE_2026-12-04.md)
- [Documentation availability record](WHATSMAX_DOCUMENTATION_REFERENCE_2026-12-04.md)
- [Sanitized Admin inventory](../outputs/whatsmax-admin-reference-2026-12-04/inventory.json)
- [Original client demo](https://whatsmax-demo.spagreen.net/login)
- [Original Admin demo](https://whatsmax-demo.spagreen.net/admin/login)
- [Documentation host](https://whatsmax-docs.spagreen.net/)

Meta Tech Provider preparation, now deferred by the user while UI work resumes,
is tracked separately in
[the dated readiness report](META_TECH_PROVIDER_READINESS_2026-12-04.md).
Academy review is deferred by the user's latest instruction.
