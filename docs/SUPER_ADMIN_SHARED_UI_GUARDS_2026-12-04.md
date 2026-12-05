# Shared Super Admin action gates — 4 December 2026

This is a scoped UI correction, not a claim that every Super Admin screen has been accepted. The API remains the authorization boundary. No schema, provider settings, credentials, domains, or customer accounts were changed by this work.

## Controls

| Page | Read surface | Mutation surface |
| --- | --- | --- |
| AI providers | Connected provider hints, usage, Activity | Owner/Operations: provider setup dialog, Save & test, model lookup, Test, Set default, Delete |
| Secret vault | Masked hints and status | Owner/Operations: Store, Test, Rotate prompt, Delete confirmation. Platform plaintext Reveal confirmation/alert: Owner only |
| Domains | Tenant filter, domains, DNS records and status | Owner/Operations: Generate DNS records, Verify DNS, Make primary, Mark live, Remove confirmation |
| Tenant detail | Account fields, template/status panels, WhatsApp connection metadata | Account Save/Suspend/Reactivate/Delete: Owner/Operations. Feature overrides: Owner. Credit-line actions: Owner/Finance. Customer PIN dialog: Owner/Operations/Support and only an active BUSINESS target |
| New tenant | Read-only permission explanation for other subroles | Owner/Operations: create form and submission; initial password is masked |

The nested WhatsApp connection dialog retains its server-provided reset capability. Existing customer and partner permissions are preserved. A partner still needs its existing branding capability and paid-first-term rules for Domains. Missing/unknown platform subroles do not receive new mutation rights; legacy null platform roles retain Owner behavior.

Editors are keyed by the verified actor, tenant, role and effective custom permissions. A removed workspace or changed browser session cannot apply late test, DNS, save, navigation, or plaintext-reveal callbacks. An ordinary same-identity token rotation preserves the browser-session identity. Failed current-account mutations retain their existing drafts.

## Verification at source freeze

- `platformNavigation.test.ts`: **9/9 passed**; covers five platform roles, legacy null/undefined, unknown roles and actor/permission editor keys.
- Scoped ESLint for the five pages, helper/hook and new fixture spec: **passed, no output**.
- Playwright discovery: **24 cases in three files** — **15** new `platform-shared-actions` cases plus the existing customer AI setup/module cases. This is discovery, not browser execution.
- The new fixture cases cover all five pages for each platform subrole, explicit allowed provider/DNS writes, late reveal/test/DNS responses after downgrade, provider-key draft removal, DIRECT PIN exclusion, existing Business/Partner behavior and trimmed custom permissions. All provider/secret/DNS effects are local fixtures.

Runtime acceptance on root build `9hnrAhBO5qhz3cjPsCMZQ`: **24/24 passed** (15 platform action cases and 9 customer AI setup/module regressions). These ran within a **73/73** passing browser run, one worker, 44.0 seconds. Earlier customer AI acceptance on `yI7oayEdzEW96dpanA0L7` remains historical evidence.

Current browser evidence: `/private/tmp/nexa-dec4-tg-sa-actions-accepted-browser.log` and `.json`. Initial fixture failures were preserved in separate reports; corrections scoped the route-announcer alert, native select/option semantics and static-font accounting without changing production controls or authorization assertions.

Safe screenshot: `outputs/telegram-admin-ui-2026-12-04/super-admin-auditor-read-only-vault.png`. Super Admin keeps its intended light console even when the browser preference is dark. The fixture contains masked dummy hints and no stored credentials.

Logs: `/private/tmp/nexa-sa-action-ui-helpers.log`, `/private/tmp/nexa-sa-action-ui-final-lint.log`, `/private/tmp/nexa-sa-action-ui-discovery.log`.
