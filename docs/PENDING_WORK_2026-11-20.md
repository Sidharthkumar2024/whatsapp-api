# Nexa Flow: release status and remaining work

Updated 20 November 2026. Source tests, a published Git commit, a VPS release and live provider acceptance are separate milestones. This checklist records their actual scope; deployment evidence belongs with the immutable release artifact.

## Completed and verified

- Nexadly and the WhatsApp platform were migrated to the dedicated VPS **129.121.171.118**. DNS/HTTPS, PostgreSQL/Redis, retained accounts/password hashes, Google/SMTP configuration, media and the existing Android preview were checked. Old Nexadly hosting was removed from `.25`; Adgrowly remained healthy. Private rollback backups and the old WhatsApp transition proxy were retained.
- Corporate header spacing, Products → WhatsApp API, the interactive WhatsApp landing, Partner/Agent appearance and the native-first `/mobile` page are live. The commerce/security release **`ba921a198420f568bcd33d5d65b434341b0d6f37`** was deployed and verified on the VPS after the earlier UI release.
- The reviewed commerce/Learn source `70e8b8aa7684c147e817b53c27423c255fff2312` is included in that deployed release: separate retail prices; partner-owned Razorpay/Stripe/SwiftUPI adapters; immutable payment/invoice snapshots; explicit wholesale settlement; configurable account bundles; an opt-in unpaid-customer lifecycle; Shiprocket order/chat bindings and status triggers; Inbox Razorpay actions; and step-by-step Learn pages. Its baseline passed **3,819 normal tests**, **18 isolated PostgreSQL checks**, a production Web build and **292 browser checks**. The safety increment passed **3,823 normal tests**, **54 mobile tests**, a production Web build and **52 focused browser checks**. There were 19 normal-test skips and one credential-dependent browser skip. Live merchant acceptance remains separate.
- Android offline-outbox fixes passed **54 tests**, typecheck, zero-warning lint and Android/iOS/Web exports. Unconfirmed sends stay held for explicit review; capacity no longer deletes saved drafts; user/account changes cannot adopt another user's queue. No new native binary was produced.
- Real local HTTP sign-in passed for all five demo roles. Partner and Agent also passed actual browser login after the new local additive commerce migration. Existing local account passwords were preserved.
- On the VPS, **61 production migrations** are applied. Authenticated maintenance reads passed for the retained Super Admin and Business Admin accounts; this is not a password-login claim. Password hashes and complete Google/SMTP/OAuth configuration fingerprints were unchanged across deployment. The public API, six HTTPS checks, Learn/mobile routes and the retained APK checksum passed. The requested browser passkey flag is enabled with the canonical login/workspace origins; enrolling and using a real device remains to be verified. Merchant checkout and new account policies remain disabled until configured.

## Release work in progress

| Work | Current state | Evidence still required |
| --- | --- | --- |
| Security/dependency coverage | The separately installed React Server Components package is patched to 19.2.9 in the deployed Web image; the Next.js decoder is already patched. Telemetry body collection is explicitly disabled and scrubbed. The repaired Trivy action ran successfully. | Whole-monorepo audit findings and formal coverage remain separate. Do not label the entire dependency tree clean. Legacy Quality CI's Node 20/Prisma crash is being aligned with the verified Node 24 pipeline. |
| Browser WhatsApp audio | A separate implementation is under review: signed durable call ingestion, first-answer claim, browser WebRTC, microphone controls, scoped history, access revocation and fail-closed cleanup. | Final regression checks, integration into the release, additive migration and deployment behind the default-off flag. Real Meta acceptance remains separate. |
| Further Calling release | Commerce/security is deployed and healthy at ba921. The separately frozen Calling core and updated Calling guide are undergoing combined regression checks. | Preserve the same backup/migration/health/credential checks for the next release. Calling stays off until provider acceptance. |
| Automatic GitHub → VPS deployment | Workflow source and dedicated SSH setup exist. | User saves the two prepared Production secrets, then a real GitHub deployment must succeed and match the server commit. A manual deployment is not proof of automatic deployment. |

## Provider and native release gates

| Area | Remaining work |
| --- | --- |
| Merchant collection | Configure the intended merchant account, issuer/tax terms and webhook secrets; verify a real provider confirmation, invoice and entitlement/retry flow. `PARTNER_RETAIL_CHECKOUT_ENABLED` defaults off. No test response or browser redirect is proof of payment. |
| Partner commercial policy | Super Admin must publish actual partner fees, bundles and wholesale/retail prices. Spoken example amounts are not final rates. New bundle/unpaid-lifecycle policies default off; only the unpaid customer is eligible for the system suspension, with data retained. Existing wholesale levels are BASIC/FULL; additional names/levels require an explicit catalog mapping. Referral commission terms must remain independent and must not be invented. |
| Store automation | Import creates inactive drafts, not live journeys. Shopify/WooCommerce require real store authorization and webhook acceptance, approved templates and deliberate publication. Shiprocket needs the exact order/AWB/chat binding, provider callback configuration and live acceptance. |
| Remaining commerce parity | A same-graph Razorpay link-and-wait node with paid/terminal-failure branches and a verified WooCommerce abandoned-checkout event source remain separate implementations. A failed payment attempt must not cancel an otherwise payable link. |
| Calling parity | Eligible Meta credentials, the `calls` subscription and real browser audio acceptance are required before live activation. Per-number hours/holidays, selected team/agent routing, richer reporting and native locked/background ringing are beyond the first browser-audio slice. Calls must not open the messaging service window. |
| Android release | Resolve the remaining Expo SDK patch compatibility gate, sign a new recorded build with the correct upgrade identity, and test installation, push, permissions, offline recovery and accessibility on a physical device. The public APK remains the earlier Preview binary. Inbox/thread pagination and native account-method parity still need their own work. |
| iPhone release | Confirm Apple/Expo team access, signing/profile/project setup, push credentials and physical-device testing. Produce the signed build and real TestFlight/App Store link before adding a native download action. No simulator export proves an installable iPhone release. |
| Security/parity coverage | Scoped auth/payment/SSRF/tenant and browser reviews are evidence for the tested source. The formal scan could not start in its connected runtime; there is no completed full-repository clearance. Complete authenticated MeAPI comparison where current references are available, without assuming unseen screens or live calls were tested. |
| Production authentication | Record actual production passkey enrollment/sign-in and provider-backed email/Google/2FA acceptance separately from local tests. |

## Explicitly deferred

- **Meta Tech Provider onboarding remains paused at the user's request.** Independent onboarding started after explicit Terms acceptance; Business Verification/App Review are incomplete. Do not resume or enter a registration number, phone or keys without the user's later instruction.
- **AI Meta Ads** is future scope only; see `AI_META_ADS_FUTURE_SCOPE.md`. No ad creation, publication or spend is included now.
- **Platform Meta credit line** remains a future configuration/approval path. Customer-direct Meta billing stays in place. An owner-only setup panel is not proof of an active credit facility or completed country/category settlement. Enable rates, WABA attachment, usage settlement and reconciliation only after that provider/commercial setup is ready.

## Operating rules

Keep partner branding and server-side platform Meta credentials. Support access must remain scoped and audited; reconnecting a number, deregistering it and deleting customer data are different operations. Never activate real charges, commissions or suspension from example prices or a simulated payment. Preserve old invoice snapshots, existing paid access and rollback data during every release.
