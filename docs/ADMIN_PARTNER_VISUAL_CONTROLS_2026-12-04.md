# Admin and Partner visual/control continuation — 4 December 2026

## Final accepted candidate

Build **`t2yZBnuCLfC37sls3GtYO`** passed **all seven Team and fourteen catalog
browser cases** as part of the root-owned 107-case run, with no failures,
skipped cases, flaky cases or runner errors. These 21 cases are a subset of
that 107 result, not an additional count. Hard forward/reverse focus assertions
were retained. The pending-invite case also passed its disabled-field keyboard
cycle while the old request was held.

Separate normal password login against the actual final API verified the two
changed pages at 390 and 1440 widths. All eight layout observations had no
document overflow or client exceptions, and neither normal-login context
attempted a non-auth write. The two actual mobile Team keyboard flows passed
in resolved light and dark themes: Tab and Shift+Tab stay inside the modal,
the document keeps focus, the modal remains active, and Escape returns focus
to Add team member. In the actual empty Admin catalog, all four access-change
buttons were disabled and linked to the selection guidance. Super Admin still
resolved to its deliberate shared light appearance regardless of preference.

[Final receipt and screenshot metadata](../outputs/admin-partner-visual-final-2026-12-04/verification.json)
and [actual observations](../outputs/admin-partner-visual-final-2026-12-04/actual-verification.json)
separate real reads from intercepted fixture effects. Final mobile captures of
the dark Team dialog and the shared-light Product Access screen were visually
inspected. No real invitation, role/entitlement change, provider operation,
payment or configuration write occurred. No product source changed after this
accepted build. The earlier candidate sections below retain their exact limits.

## Baseline actual-browser pass

Build `7ImTnrCkxkZs7ua1s6hEP` was examined through ordinary local password
login and the actual API. No authentication token was injected and no API
response was mocked for this pass. Non-auth writes were blocked and recorded;
none were attempted. There were no browser client exceptions.

Partner White-label Setup, Domain Health, Customers and Team & access rendered
at widths 390 and 1440 in both resolved light and dark themes. Admin Product
Access, Plans & Billing and Invoices rendered at both widths. Super Admin
deliberately retains its shared light console even when the browser preference
is dark; those repeated light observations are **not dark-mode acceptance**.
The 28 requested route/width/preference observations had no document overflow
or elements escaping their intended horizontal scroll containers.

The actual sample has no qualifying White-label plan, so that page displays
the plan-required gate rather than its protected branding editor. Domain
automation is unconfigured/manual and the Admin product/plan catalogs are
empty. No grant or configuration was changed to bypass those states. Branding
save behavior belongs to the separate controlled Partner fixture scope.

The Partner Team invite was also opened without entering any values. On both
themes, Tab and Shift+Tab escaped that dialog, and Escape closed it without
returning focus to Add team member. The four initial keyboard/read-error
regression cases fail on this baseline, reproducing the missing safeguards.

[Actual baseline layout/keyboard record](../outputs/admin-partner-visual-2026-12-04/actual-verification.json)
and mobile captures remain separate from later source acceptance. Mobile
captures of Team's dark dialog, the White-label gate, Domain Health, Customers,
Admin Product Access and Billing were visually inspected; their field text and
form boundaries are readable. This limited inspection is
not an all-screen contrast or all-control acceptance claim.

## Narrow source corrections

- **Partner Team:** the native modal dialog contains keyboard focus, supports
  Escape and returns focus to its opener. Loading a roster is distinct from an
  empty roster; failed reads expose Retry and keep team effects disabled until
  a successful read. The workspace is keyed by the verified actor, tenant,
  partner role and permissions. Existing captured-session API calls, aborted
  and revision-owned reads, and current-actor completion guards prevent an old
  roster/error/invite result from populating a replacement account. Team
  effects are serialized; a pending invite locks editable fields. No role
  policy, request body or account-creation semantics changed.
- **Admin Product Access:** Enable/Disable partner/customer controls require
  both the currently loaded product and the selected target for that action.
  Selection guidance and an explicit empty-product option explain why an
  action is unavailable. The existing API guard and payload remain authoritative.

Scoped ESLint and diff checks passed. No compiler/build, preview restart,
real invitation, role change, payout, price edit, provider operation or Meta
action was performed by this reviewer.

## Meaningful controlled regressions

`apps/web/e2e/partner-team-accessibility.spec.ts` defines seven cases: focus
containment/restoration and read-error retry in both themes, held old-roster
success and failure after account replacement, and a held invite completion
that cannot restore its draft or refresh under another account. It records
synthetic actions only and never reaches a real invite endpoint.

Three additional cases in `apps/web/e2e/platform-catalog-actions.spec.ts` cover
target-specific selection with unchanged exact fixture payloads, an empty
product catalog and failed-read/Refresh recovery. Existing role-policy cases
remain in that same suite.

## Intermediate combined candidate

On root-built `PPN5RHyYgex_HyCss5sjA`, all **14 catalog cases** and **five of
seven Team cases** passed in the root-owned combined run. Roster retry,
old-account success/error discard and held-invite isolation passed. Both
remaining failures were the strict forward/reverse modal Tab-boundary checks.

Actual normal-login inspection confirmed that native modal background controls
were inert and Escape correctly returned focus to the opener. At either Tab
boundary, however, Chromium moved focus to browser chrome: the document lost
focus, the active element became BODY, no background control was focused and
the dialog remained modal. That behavior did not meet the intended internal
keyboard cycle; the test assertions were retained. A narrow dialog key handler
now wraps plain Tab/Shift+Tab across visible enabled controls, excludes disabled
fieldset contents/hidden/negative-tabindex controls, and leaves browser modifier
shortcuts untouched. The pending-invite case also checks its Close/Cancel cycle.

[Intermediate actual observations](../outputs/admin-partner-visual-ppn-2026-12-04/actual-verification.json)
and [the focus diagnosis](../outputs/admin-partner-visual-focus-diagnostic-2026-12-04/actual-verification.json)
retain that exact candidate rather than being replaced by a later pass. Root's
report is `/private/tmp/nexa-dec4-ui-continuation-browser.json`. Final scoped
lint and diff checks passed. That keyboard correction subsequently passed the
final build and actual observations recorded above; the intermediate result
itself does not certify source changed afterward.

## Findability and retained boundaries

Checkout tax already belongs to **Super Admin → Payment gateways** through the
Checkout tax rate card and its Retry control. Invoice history separately shows
the tax recorded on an invoice; Invoice template owns issuer name/footer.
**Partner → Coupons** is an existing scoped workspace with validated offer
fields. **Super Admin → Product Access** owns the existing catalog and add-ons.
No duplicate tax/coupon pages were created and no tax rule, software price,
partner rate or direct Meta payment model was changed.

WhatsMax's separate Tax Rates/Coupons/Usage pricing menu is a discoverability
reference, not an authorization or a reason to adopt its wallet architecture.
Source inspection and editor labels do not prove checkout, email or provider
effects. Full keyboard/contrast coverage, all row actions, live domains, custom
DNS, provider delivery and production remain outside this local slice.
