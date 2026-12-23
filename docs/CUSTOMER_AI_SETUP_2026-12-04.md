# Customer AI setup — 4 December 2026

AI Studio is retained because it generates reusable text variants for WhatsApp,
Facebook/Google ads, Instagram captions, email and SMS. It does not send messages,
create approved templates or publish an ad. Customers review/copy drafts into
those editors. Ads planner also supports fully manual creative entry.

The customer connects a text provider in AI providers, selects **Copywriting**
for Studio/Ads planner and/or **Ads optimizer** for Meta analysis, and explicitly
saves it. Older module choices keep their Agent/Voice behavior; these new choices
start off until selected. Your provider bills text generation directly. No
platform AI key or Nexa wallet fallback is used by these two operations.

Meta Ads shows the connected advertising account, performance, lead forms,
audiences and paused Click-to-WhatsApp preparation. WhatsApp Ads prepares the
opening message and reports saved WhatsApp attribution. Google Ads is a
connection/performance screen. Manual tools do not require AI. Ads are reviewed
and paid for at Meta/Google. Image variations separately require the existing
successfully tested own OpenAI connection and image-model access.

Capability checks return only configuration availability/reason and do not make
a paid provider request. UI generation stays disabled for unavailable/unknown
capability, with an explicit recheck and permission-aware setup link. Failed
checks/generation preserve the brief. Account changes cancel old capability
requests; late previous-account results cannot enable actions. The server
independently rechecks permission, role, features and customer provider scope.

## Validation status

All 103 focused backend tests passed across eight files in 2.69 seconds with
one worker. The helper/route/transport tests and actual optimizer consumer use
controlled local providers/HTTP fixtures; no live provider was contacted.
Existing Hub adapter/module, legacy wallet and provider-route tests also passed.
API and web `tsc --noEmit --incremental false` exited zero. Scoped API lint exited
zero; web lint has no errors and retains existing warnings in unrelated Planner
cleanup and Meta/Google disable comments. `git diff --check` is clean.

Six browser cases in `e2e/customer-ai-setup.spec.ts` cover connection gating,
manual workflow independence, failed check/generation recovery, restricted
provider management, delayed previous-account readiness, and scoped Meta
optimizer results across date/disconnect/account replacement. Discovery finds
All 23 cases passed in 16.8 seconds with one Chromium worker on the final
combined build `yI7oayEdzEW96dpanA0L7` at localhost3032: six new Customer AI
cases, fourteen Ads planner cases and three existing provider-module cases.
The initial candidate run had 22 passes and one test-locator failure: the reconnect
button is named “Connect ad account”, while the test mistakenly used its form
heading. Only that exact locator was corrected; all scope assertions remain.
No product change was needed. That earlier report remains separate.

Final browser evidence is `/private/tmp/nexa-dec4-customer-ai-final-browser.log`,
`/private/tmp/nexa-dec4-customer-ai-final-browser.json` and its distinct results
folder. These browser flows use controlled API fixtures; backend helper/route
coverage is separate and no real AI generation or live ad action was performed.

Four screenshots show own-provider setup in desktop dark/mobile light, Meta vs
WhatsApp Ads guidance and the manual WhatsApp guide. They use a dummy local
operator, empty Studio fields, no saved connection token and zero API mutations.
The mobile light theme was selected through the actual Appearance control and
verified as `nx-theme=light`; screenshots were inspected for legible text/bounds.

- [Studio setup, desktop dark](../outputs/customer-ai-setup-2026-12-04/studio-own-provider-required-dark.png)
- [Studio setup, mobile light](../outputs/customer-ai-setup-2026-12-04/studio-own-provider-required-mobile-light.png)
- [Meta vs WhatsApp Ads](../outputs/customer-ai-setup-2026-12-04/meta-vs-whatsapp-ads-dark.png)
- [WhatsApp manual guide](../outputs/customer-ai-setup-2026-12-04/whatsapp-ads-manual-guide-dark.png)
- [Verification record](../outputs/customer-ai-setup-2026-12-04/verification.json)
Backend evidence: `/private/tmp/nexa-customer-ai-unit.log`. Type/lint evidence:
`/private/tmp/nexa-customer-ai-{web,api}-types.log`,
`/private/tmp/nexa-customer-ai-api-lint.log` and
`/private/tmp/nexa-customer-ai-final-scope-lint.log`.

No real AI, Meta or Google provider call, credential read, ad mutation or deploy
was performed for this implementation.

## PR REVIEW SUMMARY

**What changed:** Customer-owned copy/optimizer execution, explicit module choices,
non-secret readiness and contextual Studio/Ads setup guidance.
**Why:** Require a customer's own AI connection while retaining manual ad tools.
**Risk level:** MEDIUM; paid provider boundary, narrowly scoped to two operations.
**Security notes:** Current tenant/role/permission/feature checks; explicit opt-in,
active own vault key, pinned public HTTPS/no redirects, bounded validated output.
**Performance notes:** Configuration checks perform no provider network calls;
actual operations retain the Hub timeout and bounded response transport.
**Tests added:** Helper, actual optimizer path, Hub transport, route guard and UI
fixture regressions. Existing Agent/Voice/legacy wallet checks are retained.
**Migration required:** No.
**Rollback plan:** Revert this named consumer slice/module/UI change together;
do not silently restore platform-paid copy or modify customer keys/settings.
**Docs to update:** This acceptance note and `docs/DECISIONS.md`.
**Version bump:** Patch.
