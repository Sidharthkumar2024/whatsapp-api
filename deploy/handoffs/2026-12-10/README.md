# Reviewed Meta setup delivery — 10 December 2026

These self-contained deployment scripts carry bounded reviewed source patches for the existing production snapshot `76891c3cf2359679c8bb612d543284f7507f9c25` on the new VPS. This branch does not represent the complete current application release; do not deploy its older main-based application tree.

Run the policy patch first, then the Meta publishing connection patch, only on the authenticated target VPS after verifying each downloaded script's SHA-256 against the recorded release receipt. Both scripts reject source drift and create small rollback snapshots. No database, environment, APK, customer data or worker changes are included. The connection patch builds/restarts only API and web and checks the existing worker's immutable identity.

Verification: policy route/phone/CMS checks passed; 33 focused browser checks and 62 backend checks passed; API and web typechecks and scoped lint passed. Independent backend review fixes cover product authorization, transactional audit, committed-save reporting and HTTPS-only host cookie binding. Local deployment guard fixtures passed 6 policy and 7 connection cases. No real Meta authorization or publishing is claimed by those local checks.

Meta business verification is approved. App and configuration IDs plus the existing App Secret are saved in Super Admin and validated against Meta Graph API. The app remains unpublished and App Review unsubmitted. Restricted permissions, policy URLs, icon, webhooks, allowed domains, real reviewer evidence and provider flow acceptance must be completed separately. Customers pay Meta directly with their own card; no Nexadly shared credit line is attached.

Policy script SHA-256: `42c6c6e9662cbb47c93ff5567a47c262ee7f05328cd837e47367036c26110931`

Connection script SHA-256: `c62f62c1e8d1354f91a5a90886b6854bb36db8175285758f7c608e0fcbda2ba6`
