# WhatsApp Ask for Reviews — operator runbook

This module sends a Meta-approved WhatsApp template containing a business's
Google review link. Customers only provide opted-in phone numbers, choose an
approved template, and send immediately or schedule it. SuperAdmin owns the
central Meta configuration; white-label partners get read-only usage for their
direct child workspaces.

## Production activation

1. Apply Prisma migration `20260812190000_review_request_platform_config`.
2. In SuperAdmin → Platform Settings, save the Meta App Secret and webhook
   verification token used by `/webhooks/whatsapp`.
3. Under **Ask for Reviews**, save the central WABA id, phone-number id and a
   permanent System User access token. Secrets are write-only and encrypted at
   rest. Save, then use **Test Meta connection** to verify the number, verified
   display name, code-verification state and quality rating.
4. Create and obtain Meta approval for two to four review templates in the
   SuperAdmin workspace. The body contract is `{{1}}` = business name and
   `{{2}}` = Google review URL. Select no more than four and enable the module.
5. Subscribe the WABA to the Meta app and configure the callback URL as
   `https://<api-host>/webhooks/whatsapp`.
6. Send one test to an explicitly opted-in number and confirm SENT → DELIVERED
   → READ in User → Ask for Reviews and SuperAdmin → Review Requests.

## Sending and billing rules

- Input is normalized and de-duplicated as E.164; one batch is capped at
  25,000 submitted rows. Existing opted-out contacts are always excluded.
- An explicit opt-in confirmation is mandatory. Meta template approval,
  campaign quota, compliance ladder, wallet affordability, and per-number
  throttle are enforced before or during dispatch.
- The public booking page has a separate, optional review-follow-up consent;
  normal booking consent is never reused as marketing consent. After an opted-in
  appointment is completed, the appointment worker atomically queues the first
  compatible approved template for the configured delay. The appointment and
  campaign remain linked for audit and duplicate scheduler ticks cannot create
  another send.
- Meta does not provide a safe bulk endpoint to pre-classify arbitrary phone
  numbers as WhatsApp users. The platform therefore treats the signed delivery
  webhook as truth and reports invalid/unreachable recipients as failures. A
  provider-confirmed Meta `131026` recipient is retained for audit/opt-out
  history, marked unreachable, and automatically skipped in future batches;
  temporary provider, auth or rate failures never suppress a contact.
- Every accepted send creates one idempotent wallet debit. A signed final
  failure credits back the exact original amount as
  `ReviewMessageCompensation`; repeated or out-of-order callbacks cannot issue
  a second refund.
- If a wallet or provider throttle pauses a batch part-way through, the user
  can resume it after funding/quota recovery. The worker excludes every
  contact already accepted by Meta before claiming the resumed dispatch, so
  resume and double-click races cannot duplicate a review request.
- One automatic retry is retained only for failures where dispatch did not
  establish a successful send. Confirmed Meta hard-failures are terminal and
  visible in the recipient report. Initial dispatch and retry are each claimed
  with a database compare-and-swap, in addition to BullMQ job-id de-duplication,
  so horizontally scaled workers cannot double-send one campaign.
- Live totals and per-campaign cards count the latest message state per
  campaign/contact, so a retry attempt never inflates recipient, sent or failed
  totals.

## Sender ownership

- `NEXAFLOW_OWNED`: use the central sender configured by SuperAdmin. This is the
  default for the review product and gives customers a no-setup experience.
- Customer/partner-owned: use that workspace's connected WABA and its own
  approved templates. Central credentials are never copied into the tenant.

## Monitoring and incident response

- User reports refresh every 15 seconds and include paginated recipient status,
  failure reason, and credit return.
- SuperAdmin can compare usage and refunds across every tenant; partners can
  see only direct child workspaces. The SuperAdmin home dashboard also surfaces
  aggregate batches, recipients, delivery/read/failure and returned credits.
- If credentials are compromised, disable Ask for Reviews first, rotate the
  permanent token/app secret in Meta, replace them in Platform Settings, and
  re-subscribe the WABA. Raw secrets never appear in API responses or audit
  logs.

## Rollback

Disable Ask for Reviews in Platform Settings, let queued work drain or pause the
campaign worker, deploy the previous application build, then run:

```sh
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 \
  -f packages/db/prisma/migrations/20260812190000_review_request_platform_config/rollback.sql
```

The unused `REVIEW_REQUEST` enum value deliberately remains because deleting a
PostgreSQL enum value is not a safe online rollback.
