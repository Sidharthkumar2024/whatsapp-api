# Admin and Partner support control acceptance

The 3 December reference/source audit confirmed status/priority/search ticket
controls, discussion entry and user-list filters. Named ticket assignment was
not confirmed, and the current SupportTicket model has no assignee field. This
slice adds working controls using existing authorized records; it does not
invent an assignment dropdown, global user provisioning or plan quotas.

| Surface / control | Outcome |
| --- | --- |
| Partner ticket selection | Abort/invalidate the prior detail request; a delayed A response cannot replace the selected B conversation. |
| Partner reply / internal note | Draft text and note mode stay with their ticket. Switching away and back restores that ticket's draft. |
| Partner send/status/priority | One mutation may run at a time and targets the captured selected ticket. Failed replies retain their draft; closed tickets require reopening before reply. |
| Partner Refresh conversation | Refresh only the current ticket and retain its draft. Visible open threads poll; hidden documents skip polling. |
| Partner Search / Priority / status / Clear | Combine over the existing permitted child-customer ticket set; Clear restores the full local set. |
| Browser account change | Invalidate list/detail requests and remove all previous ticket data/drafts; require reopening support. |
| Platform Staff Search / Status / Role / Clear | Filter the existing safe roster without any write. Owner invite/role/seat/suspend/reinvite controls remain intact. |
| SuperAdmin Find workspace / Workspace | Search up to 100 ticket-owning workspace ID/name options and apply the existing tenantId ticket-list filter. Current selection remains explicit if a later option search omits it. |
| SuperAdmin Clear / Retry workspaces | Clear workspace, subject, status and priority filters together. Options failure offers retry without blocking the existing ticket list. |

`GET /api/v1/admin/support-tickets/workspaces?search=...` is protected by the
same SuperAdmin/support permission guards as ticket reads. It returns only
ticket-owning workspace IDs/names, limits the name search to 120 characters,
and caps options at 100 with a `hasMore` indicator. It is not a global customer
or user administration endpoint. No schema, quota, price, credit-line,
credential or direct WhatsApp billing behavior changes.

Verification: 28 API checks passed for current ticket behavior, safe bounded
workspace queries and denied non-platform roles. Four new browser checks and
ten existing support regressions passed, covering delayed requests, per-ticket
drafts, exact send targets, failed writes, account changes, read-only platform
roles, filters, pagination, refresh and mobile rendering. Web typecheck,
file-scoped ESLint and diff checks passed. These are local fixtures; no real
support message, email, provider write or deployment was performed.

Logs: `/tmp/nexa-admin-controls-api-tests.log`,
`/tmp/nexa-admin-controls-browser.log`,
`/tmp/nexa-admin-controls-web-types.log` and
`/tmp/nexa-admin-controls-lint.log`.

Rollback returns the application to the previous controls; there is no
database migration. Supported per-plan channel/connector policy now has its
own [implementation and acceptance](PLAN_CONNECTION_POLICY_ACCEPTANCE.md).
A true platform-wide user directory, broader resource quotas and any verified
ticket-assignee requirement remain separate.
