# Super Admin actual localhost acceptance — 4 December 2026

## Final normal-login snapshot

Final build **`7ImTnrCkxkZs7ua1s6hEP`**, Super Admin `http://127.0.0.1:3033`, actual final API `http://127.0.0.1:3001`. A separate browser context used the ordinary password form and verified the stored account's Super Admin Owner role through the API. No injected token, intercepted response, fabricated grant or provider action was used.

All **43 current visible menu screens returned HTTP 200 and rendered headings**, with exactly **one main landmark on each**. The pass exercised **38 safe control flows**, with **zero failed flows, visible page alerts, client exceptions or unexpected non-auth writes**. It recorded **314 browser API requests**. The only non-2xx page responses were 43 optional unpublished system-announcement 404s; no Admin API failed.

The starter modal and chatbot inline editor opened and cancelled; invoice template returned to Invoice records. Search/filter probes were cleared/restored. Writes, invitations, credits, payouts, secret reveal, provider tests/connect/publish, queue work and backup/release effects were not invoked. Controls absent from the observed list remain inventoried only. This pass does not establish every button, all features, live provider delivery or exact WhatsOmni parity.

[Final detailed real-API evidence](../outputs/superadmin-actual-final-2026-12-04/verification.json) · [Final actual dashboard screenshot](../outputs/superadmin-actual-final-2026-12-04/superadmin-dashboard.png)

The separate **40 passing controlled browser cases** exercise role gates, safe synthetic effect results, failed reads and late-account callbacks. They use intercepted fixtures and are not counted as real API actions here. See [their evidence](../outputs/final-plan-contact-review-2026-12-04/verification.json). Root's other final targeted suites remain separately reported.

### Final observed controls by screen

| Screen | Safe controls actually exercised | Result |
|---|---|---|
| `/dashboard` | Visible controls inventoried; no safe action invoked | 200; heading; one main |
| `/tenants` | search/clear: Name or domain | 200; heading; one main |
| `/white-label-customers` | search/clear: Name or domain | 200; heading; one main |
| `/partner-overview` | search/clear: Search partners | 200; heading; one main |
| `/partner-health` | search/clear: Search partners | 200; heading; one main |
| `/trials` | tab: All; tab: In trial; tab: Ending soon; tab: Activated; tab: Lapsed | 200; heading; one main |
| `/partner-applications` | tab: Pending; tab: Approved; tab: Rejected | 200; heading; one main |
| `/billing` | expand/collapse: Billing tools | 200; heading; one main |
| `/partner-tiers` | expand/collapse: Configure prepaid account bundles (0); expand/collapse: Configure prepaid account bundles (0); expand/collapse: Configure prepaid account bundles (0); expand/collapse: Configure prepaid account bundles (0) | 200; heading; one main |
| `/plan-pricing` | expand/collapse: Legacy planning defaults | 200; heading; one main |
| `/products` | Visible controls inventoried; no safe action invoked | 200; heading; one main |
| `/payments` | Visible controls inventoried; no safe action invoked | 200; heading; one main |
| `/invoices` | search/clear: Invoice number or workspace; local tab: Invoice template → Invoice records | 200; heading; one main |
| `/wallets` | search/clear: Workspace name | 200; heading; one main |
| `/recharge-requests` | Visible controls inventoried; no safe action invoked | 200; heading; one main |
| `/credit-rules` | Visible controls inventoried; no safe action invoked | 200; heading; one main |
| `/rates` | Visible controls inventoried; no safe action invoked | 200; heading; one main |
| `/currency-rates` | Visible controls inventoried; no safe action invoked | 200; heading; one main |
| `/partner-commissions` | Visible controls inventoried; no safe action invoked | 200; heading; one main |
| `/customer-referrals` | Visible controls inventoried; no safe action invoked | 200; heading; one main |
| `/platform-settings` | expand/collapse: Advanced platform tools; expand/collapse: Optional platform messaging | 200; heading; one main |
| `/template-starters` | search/clear: Search starters; filter/restore: Filter by category; filter/restore: Filter by status; editor open/cancel: New starter | 200; heading; one main |
| `/chatbot-starters` | editor open/cancel: New chatbot starter | 200; heading; one main |
| `/display-name-status` | search/clear: Search account, number, WABA or name | 200; heading; one main |
| `/number-migrations` | Visible controls inventoried; no safe action invoked | 200; heading; one main |
| `/domains` | Visible controls inventoried; no safe action invoked | 200; heading; one main |
| `/storage-config` | Visible controls inventoried; no safe action invoked | 200; heading; one main |
| `/ai-routing` | Visible controls inventoried; no safe action invoked | 200; heading; one main |
| `/ai-providers` | Visible controls inventoried; no safe action invoked | 200; heading; one main |
| `/ai-prompts` | Visible controls inventoried; no safe action invoked | 200; heading; one main |
| `/ai-template-categories` | Visible controls inventoried; no safe action invoked | 200; heading; one main |
| `/cms` | Visible controls inventoried; no safe action invoked | 200; heading; one main |
| `/platform-health` | search/clear: Search queues | 200; heading; one main |
| `/platform-monitor` | Visible controls inventoried; no safe action invoked | 200; heading; one main |
| `/provider-routes` | Visible controls inventoried; no safe action invoked | 200; heading; one main |
| `/platform-operations` | Visible controls inventoried; no safe action invoked | 200; heading; one main |
| `/platform-support` | search/clear: Search ticket-owning workspaces; search/clear: Search subject…; filter/restore: Filter support workspace; filter/restore: Filter by status; filter/restore: Filter by priority | 200; heading; one main |
| `/audit-logs` | Visible controls inventoried; no safe action invoked | 200; heading; one main |
| `/platform-staff` | search/clear: Name or email; filter/restore: Filter staff status; filter/restore: Filter staff role | 200; heading; one main |
| `/smtp-config` | Visible controls inventoried; no safe action invoked | 200; heading; one main |
| `/google-login-config` | Visible controls inventoried; no safe action invoked | 200; heading; one main |
| `/secret-vault` | Visible controls inventoried; no safe action invoked | 200; heading; one main |
| `/languages` | Visible controls inventoried; no safe action invoked | 200; heading; one main |

## Earlier normal-login snapshot — retained historical evidence

The following snapshot and its artifacts retain build `9hnrAhBO5qhz3cjPsCMZQ`. Its four-page follow-up, 39 safe action flows and semantic-fix discovery are not combined with the final build's 38-flow result above.

Normal password-form login on `http://127.0.0.1:3033` and the real local API verified the Super Admin Owner role. No injected browser token, intercepted response, seeded grant or provider action was used. Build: `9hnrAhBO5qhz3cjPsCMZQ`.

All **43 visible curated screens returned HTTP 200 and rendered their headings**. There were **39 safe interaction flows**, plus a separate content recheck, **zero client exceptions** and **zero non-auth mutation requests**. 344 browser API requests were observed across the sweep and four-page follow-up. The optional unpublished system-announcement request returned 404 on each page; no admin API failed.

This is an actual local read-only pass, separate from the 16 controlled fixture tests in [the comment/catalog evidence](../outputs/social-comment-catalog-2026-12-04/verification.json). It does not prove every button, write action, provider delivery or WhatsOmni parity. Every visible control was inventoried; only the safe flows below were invoked. Empty data and unavailable configuration were kept as observed, without adding sample grants.

## Observed flows by screen

| Screen | Actual safe observations | Writes/provider actions |
|---|---|---|
| `/dashboard` · Dashboard | Opened and visible controls inventoried; no safe interaction invoked | Not exercised |
| `/tenants` · Customers | search/clear: Name or domain | Not exercised |
| `/white-label-customers` · White-label customers | search/clear: Name or domain | Not exercised |
| `/partner-overview` · Partners | search/clear: Search partners | Not exercised |
| `/partner-health` · Partner health | search/clear: Search partners | Not exercised |
| `/trials` · Trials | tab: All; tab: In trial; tab: Ending soon; tab: Activated; tab: Lapsed | Not exercised |
| `/partner-applications` · Partner applications | tab: Pending; tab: Approved; tab: Rejected | Not exercised |
| `/billing` · Plans & billing | expand/collapse: Billing tools | Not exercised |
| `/partner-tiers` · Partner tiers | expand/collapse: Configure prepaid account bundles (0); expand/collapse: Configure prepaid account bundles (0); expand/collapse: Configure prepaid account bundles (0); expand/collapse: Configure prepaid account bundles (0) | Not exercised |
| `/plan-pricing` · Commercial pricing | expand/collapse: Legacy planning defaults | Not exercised |
| `/products` · Product access | Opened and visible controls inventoried; no safe interaction invoked | Not exercised |
| `/payments` · Payment gateways | Opened and visible controls inventoried; no safe interaction invoked | Not exercised |
| `/invoices` · Invoices | search/clear: Invoice number or workspace; local tab: Invoice template → Invoice records | Not exercised |
| `/wallets` · Wallet transactions | search/clear: Workspace name | Not exercised |
| `/recharge-requests` · Recharge requests | Opened and visible controls inventoried; no safe interaction invoked | Not exercised |
| `/credit-rules` · Credit rules | Opened and visible controls inventoried; no safe interaction invoked | Not exercised |
| `/rates` · WhatsApp rates | Opened and visible controls inventoried; no safe interaction invoked | Not exercised |
| `/currency-rates` · Currency rates | Opened and visible controls inventoried; no safe interaction invoked | Not exercised |
| `/partner-commissions` · Partner commissions | Opened and visible controls inventoried; no safe interaction invoked | Not exercised |
| `/customer-referrals` · Refer & earn payouts | Opened and visible controls inventoried; no safe interaction invoked | Not exercised |
| `/platform-settings` · WhatsApp setup | expand/collapse: Advanced platform tools; expand/collapse: Optional platform messaging | Not exercised |
| `/template-starters` · Template library | search/clear: Search starters; filter/restore: Filter by category; filter/restore: Filter by status; editor open/cancel: New starter; editor open/cancel: New starter | Not exercised |
| `/chatbot-starters` · Chatbot starters | editor open/cancel: New chatbot starter | Not exercised |
| `/display-name-status` · Display names | search/clear: Search account, number, WABA or name | Not exercised |
| `/number-migrations` · Number migrations | Opened and visible controls inventoried; no safe interaction invoked | Not exercised |
| `/domains` · Custom domains | Opened and visible controls inventoried; no safe interaction invoked | Not exercised |
| `/storage-config` · Media storage | Opened and visible controls inventoried; no safe interaction invoked | Not exercised |
| `/ai-routing` · AI routing & defaults | Opened and visible controls inventoried; no safe interaction invoked | Not exercised |
| `/ai-providers` · AI providers | Opened and visible controls inventoried; no safe interaction invoked | Not exercised |
| `/ai-prompts` · AI prompts | Opened and visible controls inventoried; no safe interaction invoked | Not exercised |
| `/ai-template-categories` · AI categories | Opened and visible controls inventoried; no safe interaction invoked | Not exercised |
| `/cms` · Website & sign-in content | Opened and visible controls inventoried; no safe interaction invoked | Not exercised |
| `/platform-health` · Platform health | search/clear: Search queues | Not exercised |
| `/platform-monitor` · Platform monitor | Opened and visible controls inventoried; no safe interaction invoked | Not exercised |
| `/provider-routes` · Provider incidents | Opened and visible controls inventoried; no safe interaction invoked | Not exercised |
| `/platform-operations` · Backup & releases | read-only content recheck: Outer main | Not exercised |
| `/platform-support` · Customer support | search/clear: Search ticket-owning workspaces; search/clear: Search subject…; filter/restore: Filter support workspace; filter/restore: Filter by status; filter/restore: Filter by priority | Not exercised |
| `/audit-logs` · Audit logs | Opened and visible controls inventoried; no safe interaction invoked | Not exercised |
| `/platform-staff` · Platform staff | search/clear: Name or email; filter/restore: Filter staff status; filter/restore: Filter staff role | Not exercised |
| `/smtp-config` · Email delivery | Opened and visible controls inventoried; no safe interaction invoked | Not exercised |
| `/google-login-config` · Google sign-in | Opened and visible controls inventoried; no safe interaction invoked | Not exercised |
| `/secret-vault` · Secret vault | Opened and visible controls inventoried; no safe interaction invoked | Not exercised |
| `/languages` · Languages | Opened and visible controls inventoried; no safe interaction invoked | Not exercised |

## Semantic issue found

`/platform-operations` contained an inner `<main>` inside AppShell’s existing main landmark. The strict landmark selector exposed this genuine accessibility defect; the page itself rendered without an HTTP/client error. The follow-up inspected its content through the outer main. The approved source change replaces only the inner opening/closing main tags with div tags and retains classes, children and actions. Scoped lint passes. A separate controlled-fixture follow-up on build `RpdpZFssJTCxFwnkUsLTf` verified exactly **one main landmark**, the visible page heading, zero client errors and zero mutations. See [the landmark proof](../outputs/telegram-plan-contacts-readiness-2026-12-04/operations-landmark.json). This targeted rebuilt-runtime check does not repeat or relabel the earlier 43-page normal-login sweep.

The starter library dialog opened and cancelled without saving. The chatbot starter editor opened locally without persistence. The invoice template tab showed a preview and returned to Invoice records. Search and clear, explicitly labelled filters and restore, native details and available tabs were exercised as listed. All recorded mutations other than normal authentication remained zero.

Save/create/update/delete/enable, account grants, invitations, credit movements, secret reveal, provider connect/test/publish, backup/release and queue operations were deliberately not invoked. Controls absent from the interaction list are an inventory only. No claim of real Meta/Google/Telegram/YouTube delivery is made.

[Detailed per-control JSON](../outputs/superadmin-actual-controls-2026-12-04/verification.json) · [Actual local dashboard screenshot](../outputs/superadmin-actual-controls-2026-12-04/superadmin-dashboard.png)

Parent application/schema/provider checks remain separate. The local sample currently lacks the `social_scheduling` product entry, so the new comment API correctly refuses access; this pass did not bypass or seed it. Production deployment is unchanged.


The one-main-landmark fixture was rechecked on final build `7ImTnrCkxkZs7ua1s6hEP`, again with visible heading, zero client errors and zero mutations. [Final targeted landmark proof](../outputs/final-plan-contact-review-2026-12-04/operations-landmark.json). The earlier 43-screen normal-login pass above retains its original build and scope; the 40-case controlled plan/Contacts/comment/review evidence is separate.
