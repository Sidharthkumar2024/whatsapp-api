# Screenshot UI alignment — batch begun 4 December 2026

## Accepted local result

Shared build **`LhqpiDMiqxak8f6BmNrMl`** passed **119/119 related browser
cases**, with zero skipped, unexpected, flaky or runner-error cases. The
production-mode web build and its TypeScript stage passed. Scoped ESLint exited
zero with four recorded warnings (existing Instagram manual-memoization warnings
and a Meta unused-disable warning); diff checks passed. API/schema, published
prices and provider permissions were unchanged. All four local previews serve
this build. No commit, push or production deployment occurred.

[Accepted receipt](../outputs/reference-layout-2026-12-04/accepted-verification.json)
contains per-case outcomes, source digests and separate earlier actual-login
receipts. Counts below partition this 119-case run; they are not added to older
107-, 111- or 743-case evidence.

| Related scope | Passed |
| --- | ---: |
| Comment to DM dashboard/editor and native options | 24 |
| Channels table/gateways and channel availability | 28 |
| Social layouts, media, editing, scheduling and comment replies | 34 |
| AI editor, bot listing and channel bindings | 22 |
| Ad analytics overview and existing customer AI setup | 11 |

## Comment to DM

The supplied reference's hierarchy is now reflected in the Nexa Flow listing:
a joined four-cell summary strip, standalone search/channel/status/action bar,
and seven-column rules table. Channel icons, saved post IDs, keyword chips,
AI-intent descriptions, action badges, recorded matches, switches and icon
Edit/Delete controls expose the current saved configuration. Existing editor,
rotating public replies, once-per-sender, WhatsApp link, permission and pending
behavior remain covered. Account-save copy says settings saved rather than
claiming a verified provider connection.

Enabled means saved enabled state. Recorded comments include pending/failed
records; successful runs are recorded completions, not DM delivery. Per-rule
matches are recorded attempts, not successful sends. The backend stores post
IDs rather than thumbnails/permalinks/type; no inferred post asset was added.

The initial populated mobile table exposed absolute screen-reader labels
positioned against the body. Positioning the scroll region contains those
labels: measured document width returned from 972 to 390 while the table's
own 1136px scroll surface stayed available. Mobile/light/dark and existing
save/edit flows pass on the accepted build. Status-switch contrast was adjusted
for dark mode.

![Comment dashboard with synthetic test data](../outputs/reference-layout-2026-12-04/comment-rules-fixture-desktop.png)

**This populated capture uses synthetic test data.** It is not the sample
workspace's saved rules or provider results.

## Channels Connect

A four-column saved-connections table now separates Channel, Connection details,
Status and Actions. Only authorized saved/attention rows and public identifiers
are shown. Manage links open existing setup workflows; unsupported universal
Enabled/Disconnect controls were not fabricated. Available gateways use the
reference's desktop card hierarchy, with independent loading/error/setup states.
Store integrations and publishing/calling/outreach tools retain their actual
permissions and separate workflows. Telegram's default-off behavior remains.

The normal-login sample has no saved connections, so actual captures certify
its empty/setup gates rather than a working provider. Its 390/1440 light/dark
views had no overflow, client error or non-auth mutation.
[Actual Channels receipt](../outputs/reference-layout-2026-12-04/actual-channels.json).

## Social Posts and composer

Posts search, channel/status counts, views and guarded Create New Post appear
before the composer. Selected account cards precede details. Format/media and
draft/schedule/immediate choices are grouped, with the platform preview beside
the editor on wide screens. Existing supported Facebook/Instagram/LinkedIn/
YouTube formats, revisions, private uploads and uncertain-publish handling remain.
No TikTok or automatic Comment-to-DM capability was implied.

Review also corrected saved LinkedIn photo previews: the retained private
attachment uses the existing authenticated blob loader. Regression coverage
verifies authorization, retained media/revision, no upload/publish and blob
cleanup. Cancelled draft resets preserve content; confirmed resets act only
on explicit choice.

## Ad Analytics

Six cards summarize reported spend, impressions, clicks, weighted CTR, CPC and
active campaign statuses. The comparison switches between spend, clicks and
impressions for up to eight loaded campaigns. Missing values remain unknown;
account currency is retained. A slow previous-date result cannot replace the
current selected period's cards/table.

This is an account/campaign overview. Current APIs do not supply the reference's
daily series, full CRM funnel, verified cost per WhatsApp conversation or ad-set
destination distribution. Reach is not incorrectly summed across overlapping
campaign audiences. No fake trend, funnel, delivery or sync percentage appears.

## AI Chatbot editor

Existing controls now appear as seven grouped sections: Basics, Persona,
Model/response, RAG, Allowed actions, reply-channel guidance and Fallback.
The wider dialog keeps mobile scrolling. Prompt starters confirm replacement
of a nonempty persona and preserve other draft fields. Advanced model values
remain saved when collapsed. Authoritative KB entry counts are labelled saved
entries, not indexed chunks. New bots remain drafts, and publishing/channel
assignment retain their existing separate actions.

The reference's stock/product/cart/coupon/checkout tools, store/discount limits
and per-bot business-hour settings do not exist in the current AI contract.
They remain backend gaps rather than live-looking UI controls.
[AI editor gap record](AI_BOT_EDITOR_UI_2026-12-04.md).

## Actual observations and limits

Normal Customer form login and real API reads captured eight Comment/AI views,
four Channels views and eight Social/Meta states on preceding candidate
`RjvgngieNFy_Vv_MQC1u_`. Those records remain explicitly versioned; the final
source change affects only populated Comment hidden-label containment/switch
contrast, covered by the accepted 119-case run. Actual sample data was empty
for rules, publishing accounts/posts and Meta Ads. Saved flow/agent hashes
remained unchanged. No actual non-auth write/provider operation occurred.

[Comment/AI receipt](../outputs/reference-layout-2026-12-04/actual-comment-ai.json)
· [Social/Meta receipt](../outputs/reference-layout-2026-12-04/actual-social-meta.json).

Native Safari's attempted final Comment-page check timed out twice; its final
page state was not confirmed. The final localhost preview is available; this
report does not claim new native Safari acceptance. User tabs were not closed.
Meta/OTP remains deferred. Full reference parity, live providers, Ads follow-up,
feature-selected recurring pricing and production release remain separate.
