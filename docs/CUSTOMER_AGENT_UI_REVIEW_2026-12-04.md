# Customer and Agent UI review — 4 December 2026

## Actual existing-build pass

Build `7ImTnrCkxkZs7ua1s6hEP`, real API on port 3001. Customer and Agent each
signed in through the ordinary password form in separate local browser contexts.
Eight screens were inspected at 1440 × 1000 and 390 × 844 in light and dark mode:
Website live chat, Chatbots list/new-dialog/existing editor, Social Publishing,
Contacts/import dialog, My Queue, Team tasks and My leads. All 32 page/theme/size
combinations opened; no client exception or document-wide horizontal overflow
occurred. Dialogs opened and closed without submission. The existing chatbot's
full read response has matching before/after SHA-256 values, preserving its hi
draft. This does not establish every write button or provider workflow.

The isolated QA context blocked non-auth outgoing writes without substituting
responses. Its 13 blocked requests were automatic Agent workforce heartbeats.
The resulting availability Retry in Agent screenshots is harness-imposed,
not a reproduced product failure. Other data reads were real; no send, invite,
provider grant, number connection, task/lead write or draft save occurred.

[Actual pass, geometry and draft preservation evidence](../outputs/customer-agent-visual-2026-12-04/actual-sweep.json)

## Reproduced defects

A separate intercepted 503 fixture demonstrates that My Queue silently converted
an unavailable conversations read into zero counts and “You're all caught up”,
with no alert or Retry. My leads showed seven “No leads” empty columns and zero
metrics alongside the load error, again without Retry. Actual dark/mobile My
leads screenshots also show semi-transparent light column surfaces behind pale
inherited text, making headings and empty content difficult to read.

[Controlled error reproduction](../outputs/customer-agent-visual-2026-12-04/agent-error-before.json) ·
[Actual dark/mobile lead columns before fix](../outputs/customer-agent-visual-2026-12-04/agent-leads-dark-390.png)

## Bounded source correction

Only `app/agent/home/page.tsx` and `app/agent/leads/page.tsx` change product code.
Pending/failed reads now use unknown counts and distinct status/error content;
verified empty messages appear only after a successful read. Inline Retry and
Refresh keep the user on the same page. Existing scoped API/session helpers,
actor/permission keyed workspaces and AbortController prevent old-account or
unmounted reads from restoring data. Lead moves are serialized while pending
and restore selection on failure. Shared theme tokens replace the faulty Leads
column surfaces. Existing API authorization and payload contracts are unchanged.

Fifteen controlled browser cases in `agent-data-readiness.spec.ts` cover loading
versus true empty, 503 recovery, account replacement during a pending read,
light/dark mobile contrast, a failed status move with overlapping input
blocked, five exact conversation/channel navigation paths (including Telegram)
and the 100-chat bounded-count disclosure. Urgent rows now carry the selected
conversation and channel into Agent Inbox. Queue copy explicitly describes
loaded/recent chats and never promises a globally clear Inbox. Scoped React/Next lint and diff checks pass. React checklist review
covers hook dependencies, effect cleanup, stable component boundaries, local
pending claims and accessible error/retry controls. All 15 cases pass on build `PPN5RHyYgex_HyCss5sjA` in a separate corrected
run (5.5 seconds, zero skipped/flaky/unexpected/errors). The earlier 111 passing
cases certify the previous candidate only and are not added to this count.

No database migration, price or provider change is included. UI rollback reverts
the two pages; no data rollback is needed. Production and Meta/OTP work remain
untouched.

## Rebuilt runtime acceptance

New shared build `PPN5RHyYgex_HyCss5sjA` passed a separate normal-password
Agent capture of Home/Leads in both themes at desktop and 390-pixel mobile
widths (8 combinations): no client exceptions or document overflow. Queue row
links carry the saved conversation and channel, inspected without opening real
chats. Dark lead columns and current loaded-queue copy were visually inspected.
The request-only guard blocked 9 automatic presence heartbeats; availability
warnings in these actual screenshots are harness-imposed. Synthetic 503 captures
show both pages now expose Retry, with neither false caught-up nor empty-column
claims. No real data was written.

The first shared 107-case run passed 12 of this slice’s 15 cases. Three workload
error assertions matched both the intended alert and Next’s empty route
announcer. Their tests now scope alerts to main, preserving error text, Retry,
read counts and status rollback assertions. No product correction was needed. The corrected 15-case run passes on the
same build in 5.5 seconds, with zero skipped/flaky/unexpected/errors. The combined runner’s other cases belong to
the parent’s report and are not added to this slice’s count.

[Current Agent evidence and screenshots](../outputs/agent-ui-readiness-2026-12-04/verification.json)
