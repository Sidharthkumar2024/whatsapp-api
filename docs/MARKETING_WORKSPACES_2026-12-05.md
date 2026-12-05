# SMS and Email marketing workspaces — 5 December 2026

Accepted shared build **`8ZLjXkunC9AjAt0vg1rEI`** passed all 167 related browser
cases, including all 13 marketing workspace cases. The final run has zero
failures/skips/flakes/retries. See [shared acceptance and actual captures](FRESH_MARKETING_CHATBOTS_2026-12-05.md).
This UI continuation preserves the separately accepted V45 slice and its send,
draft, failed-read and uncertain-broadcast safeguards. It is not a new provider
connection, a backend rewrite or live-delivery acceptance.

## Implemented UI

- Shared Marketing workspaces navigation on both pages, using the current role,
  effective permissions, feature and product maps.
- SMS marketing retains Compose SMS, Templates & schedule, Message history and
  Provider settings. A preview reflects only the unsent test draft. Saved gateway
  configuration is not described as a verified connection.
- SMS templates can search saved names/text; schedule history filters recorded
  statuses. Audience-read failure has an explicit retry that does not reload or
  overwrite the unsaved gateway settings or test/broadcast text.
- Email uses mounted Compose, Templates and Campaign history views. Subject,
  body/design, audience, delivery choice and local schedule survive view changes.
  A successful explicit template handoff opens Compose and focuses Subject;
  nonempty replacement still requires confirmation. Legacy `#email-templates`
  links open the template view.
- Email's local draft summary has actual subject/audience/content/date choices.
  It does not claim sender verification, transport readiness or delivery.
- Saved Email templates filter names/subjects. Campaign history filters subjects
  and saved statuses across the API's up-to-100 recent rows; initial failure is
  unavailable rather than empty or indefinitely loading. Refresh retains good
  prior rows after a failure and can recover. Automatic history polling runs only
  while that view is active.

## API capability alignment

No API/schema/policy change was made. Existing tenant-scoped endpoints remain:

| Operation | Existing required access |
| --- | --- |
| Enter managers; template/config/history operations | TEAM_MANAGE |
| SMS send/broadcast/schedule | TEAM_MANAGE + CAMPAIGN_SEND + campaigns access; current saved gateway needed |
| SMS cancel unclaimed schedule | TEAM_MANAGE; remains available when new sends are disabled |
| Email create campaign snapshot, send/schedule/start | TEAM_MANAGE + CAMPAIGN_SEND + campaigns access |
| Email cancel unclaimed work | TEAM_MANAGE + CAMPAIGN_SEND; campaigns feature need not be enabled |

The UI now follows these effect boundaries. Base TEAM_LEAD currently lacks
TEAM_MANAGE and is denied both managers. Defensive trimmed-access fixtures use
a Business Admin response with only TEAM_MANAGE; they do not establish a new
role policy or a provisioned real account.

## Preserved and unavailable

Existing visual block editing, image upload ownership, escaped rendering,
plain-text fallback, saved template dialogs, campaign request IDs, explicit
start/cancel, durable schedules and UNKNOWN handling remain. SMS preset names
still require a compatible JSON gateway; a name does not add a native adapter.
There is no new SMTP setup/readiness endpoint, bounce/open/delivery receipt,
recipient analytics, editable saved campaign snapshot or automatic retry of an
uncertain provider write. No saved record was removed during UI cleanup.

## Verification and review

Scoped ESLint and diff checks pass. `marketing-workspaces.spec.ts` authors 13
focused cases: mounted drafts; initial history failure/recovery and UNKNOWN
outcome; defensive permission trimming; feature-off stop controls; independent
SMS audience recovery; light/dark mobile/desktop; actual base-role denial.
Existing Email library, visual/schedule, editor-race, SMS layout and rejection
specs retain their assertions and navigate the new views explicitly.

Root owns the shared build and browser run. No compiler, server or browser test
runner was launched by this owner. No real SMS/email, provider connection,
production deployment, pricing or persisted customer-data change occurred.

Risk is bounded to UI state/navigation and capability presentation. Meaningful
regressions passed on the new shared build; prior V45 results are historical.
Rollback reverts the page/component UI and corresponding fixture navigation.
There is no migration or data rollback.
