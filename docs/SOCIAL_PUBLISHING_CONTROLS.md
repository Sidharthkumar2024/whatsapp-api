# Social Publishing controls and local acceptance

The 3 December reference pass confirmed Grid (default), Table, post Preview,
Clone, Delete and Edit draft, plus title/caption, Feed/Reel, media and three
delivery choices. Nexa Flow keeps its own colors, pricing and components, and
retains Calendar, Schedule and List. The reference demo blocked actual CRUD and
schedule saves; those actions were verified against local implementations and
fixtures, not claimed as successful reference-provider sends.

| Control | Expected outcome and local check |
| --- | --- |
| Grid / Table | Switch layout over the same filtered posts. Table shows content/media, targets, timing, status and actions. |
| Search, channel, status | Apply together; counts and empty states follow the current view. Canonical DRAFT stays Draft. |
| Preview | Load the tenant-owned complete post, open a keyboard-modal dialog and switch available platform previews. Failed loads can be retried. |
| Edit | Load complete saved content and revision into the existing composer. Draft/schedule edits preserve media and YouTube settings. |
| Save changes / Save schedule | PATCH the same post with its observed revision. A stale edit or competing publisher returns 409 and preserves unsaved browser text. |
| Clear schedule | Save the same post as an unscheduled draft; it does not dispatch. |
| Cancel editing / switch editor | Confirm before discarding unsaved changes. A cancelled switch leaves the current draft intact. |
| Unavailable saved account | Keep it visible until the operator explicitly removes it; never silently drop its identity while editing. |
| Clone post | Create a persisted, unscheduled DRAFT with clean publishing receipts and tenant-owned targets. Open it for review; no send occurs. |
| Save as draft / Schedule later / Post immediately | Explicit delivery choices. Immediate publishing uses the existing durable publisher after saving and retains the saved post on failure. |
| Upload image / video and URL | Reuse existing upload/storage validation and failed-save upload reuse. Image selection previews locally; object URLs are released. |
| Platform preview | Show selected account text/media, including Feed vs Instagram Reel. Final rendering remains provider-controlled. |
| Publish now | Reuse the existing receipt/CAS engine. Pending and uncertain outcomes cannot silently resend; successful targets are preserved. |
| Delete | Confirm first. Pending provider confirmation blocks deletion. |
| Calendar / Schedule | Retain the 30-day timezone-aware calendar and agenda. Saved-day Preview opens the same post dialog. |
| Comment to DM | Confirmed owned Facebook/Instagram provider IDs appear in Preview with a shortcut to the real rule editor. This is a post-scoped setup aid, not a dead composer toggle or an automatically deployed rule. |
| Restricted role | Backend permission checks protect detail, clone and edit; trimmed frontend permissions expose no mutation controls. |

API additions are `GET /api/v1/social/posts/:id` and
`POST /api/v1/social/posts/:id/clone`. PATCH accepts `expectedUpdatedAt` while
retaining existing clients. Complete detail excludes account credentials.
Clone/edit status mutations are audited. Only unattempted DRAFT/SCHEDULED rows
may be edited: attempted/uncertain receipt history is immutable and can be
copied into a separate new draft. Edit revisions advance monotonically and
retain the publisher's compare-and-swap protection. No schema change is needed.

## Verification

- 79 focused API tests cover detail, clone, revision conflict, role/tenant
  boundaries, immutable receipt history and existing provider/publish behavior.
- Five real PostgreSQL cases cover save/reload/reschedule/unschedule,
  concurrent edit winners, clean clone receipts, foreign ownership and an
  actual publisher claim competing with the open editor. Only external
  provider dispatch is mocked; all own fixture rows are removed afterward.
- Eighteen browser cases cover the new actions plus the existing image upload,
  video/OAuth, location and calendar/DST flows; light/dark and mobile layouts,
  failed saves/clone/preview, explicit unavailable-account removal, delete
  confirmation and uncertain immediate-publish behavior are included.
- File-scoped ESLint and the React skill review cover labels, keyboard dialog
  behavior, request/session guards and image object-URL cleanup. Root runs the
  final shared production build/typecheck after concurrent slices settle.

Representative commands:

```bash
npx vitest run apps/api/src/services/socialPostEditing.test.ts apps/api/src/routes/socialPostEditing.routes.test.ts
NEXAFLOW_SOCIAL_EDITING_DB_TEST=1 node --env-file=<isolated-local.env> node_modules/vitest/vitest.mjs run apps/api/src/services/socialPostEditing.integration.test.ts
PLAYWRIGHT_BASE_URL=http://127.0.0.1:3046 PLAYWRIGHT_SKIP_WEB_SERVER=1 npx playwright test --config apps/web/playwright.config.ts apps/web/e2e/social-post-editing.spec.ts
```

Browser endpoints and provider outcomes are fixture boundaries; real connected
account delivery, published appearance, Meta session eligibility and deployment
remain separate checks. No live post/provider write, pricing/billing change or
production migration is performed by these tests. Rollback removes the added
views/endpoints and keeps existing posts and publisher receipts intact.
