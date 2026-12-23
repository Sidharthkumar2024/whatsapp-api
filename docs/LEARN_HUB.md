# Nexa Flow Learn

Learn is public documentation at `/learn`. Search is at `/learn/search`, and
each walkthrough has a stable `/learn/guide/:id` URL. Header Help can link here
without requiring an authenticated documentation session.

## Guide structure

- `apps/web/app/learn/guides.ts` contains guide identity, searchable keywords,
  concise steps and real workspace destinations. Existing shared Support
  guides remain available through the same IDs.
- `guideDetails.ts` adds each guide's goal, prerequisites, intended roles,
  step titles, completion checks, troubleshooting and related guides.
- `LearnGuideArticle.tsx` renders topic navigation, breadcrumbs and a section
  index. The section index collapses on smaller screens. Step anchors remain
  `#step-1`, `#step-2`, and so on.
- The Hub shows concise previews and links to the complete walkthrough.
  Advanced search supports category, source, level and tutorial filters.

Use the product's current labels and actual saved-state behavior. A role badge
explains the intended audience; API permissions remain authoritative. A setup
step and a verified provider result are separate checks. Keep credentials,
private customer information and production records out of examples.

## Marketing and channel workflows

### Meta connection guidance — 10 December 2026

`/learn/guide/meta-whatsapp-connect` describes the Business Admin Home
`Connect WhatsApp Business` → `Connect now` action. Setup preparation does not
open Meta. Explicit authorization and WABA/phone selection are followed by
server verification/save and the handoff to
`/whatsapp-settings#primary-connection`. Phone registration/PIN, the customer's
own Meta payment method, messaging health, webhook setup and a controlled
incoming/reply check remain separate. This flow does not attach a Nexadly
shared credit line. Existing-app/provider-move instructions remain available.

`/docs#meta-connections` distinguishes that WhatsApp flow from Facebook and
Page-linked professional Instagram publishing OAuth. Publishing requires
explicit asset selection and retains Advanced manual setup. It does not
configure native Instagram DM/Messenger account credentials, messaging grants,
signed webhook subscriptions or bot bindings. Saved configuration, permission
approval, app publication and real delivery are separate outcomes.

`/docs#youtube-authorization` explains the separate server-side YouTube client
and Data API, preserving Google account sign-in configuration. Publishing,
public comment replies and live-chat replies retain their own consent and
activation checks. Installation flags default off; operator activation does
not authorize a customer channel or enable saved rules. For External Testing,
allowed test-user access and seven-day authorization/refresh-token expiry for
the requested YouTube scopes follow [Google's audience rules](https://support.google.com/cloud/answer/15549945).
This is not a Google verification or live-provider acceptance claim.

The public developer index and both signed-in developer surfaces link to these
sections. The `/api/public/v1` workspace-key contract is unchanged; keys cannot
replace browser/provider authorization on signed-in `/api/v1` workflows.

The Hub, article pages and advanced search share the following source-backed
walkthroughs. Workspace links open the existing authenticated product; public
Learn pages never read a workspace or configure a provider.

| Guide URL under `/learn/guide/` | Workspace destination | Important boundary |
|---|---|---|
| `sms-marketing` | `/sms` | Twilio native has fixed-endpoint Account SID/Auth Token/From setup; legacy Twilio/MSG91 settings remain JSON proxies. Saved gateway starts disabled. Templates, scheduled attempts and acceptance differ from carrier delivery. |
| `email-marketing` | `/email-marketing` | Read-only sender readiness is separate from actual mail delivery. Missing transport keeps drafts available but blocks Queue/Schedule/Start. |
| `instagram-dm-chatbots` | `/instagram/chatbots` | Explicit inactive, unpublished and unassigned visual draft; AI bindings and Comment to DM are separate workflows. |
| `social-publishing` | `/social` | Destination-specific supported media; explicit draft/schedule/publish and per-target results. |
| `youtube-publishing` | `/youtube?tab=publishing` | Existing Social video composer and entitlement; YouTube determines Shorts classification. |
| `youtube-comment-replies` | `/social/comment-replies` | Off-by-default installation flag, exact-channel OAuth consent, approved public keyword replies and explicit enablement. |
| `youtube-live-chat` | `/youtube?tab=live` | Separate off-by-default flag, one owned active broadcast, fresh public keyword replies and explicit consent. |

`marketing-channels` and `youtube` categories make the workflows discoverable;
Instagram DM and YouTube reply guides also appear under Automation. Search
keywords distinguish direct messages, public comments and live chat. Each guide
provides prerequisites, role boundaries, ordered controls, completion checks,
troubleshooting and related guides. Do not advertise Telegram post scheduling,
LinkedIn automated DMs, a separate Shorts upload API, AI-generated YouTube
replies, carrier receipts or email open/click tracking.

The public `/docs#channel-workflows` index links to these guides. Its
`#automation-api-scope` section distinguishes tenant API keys on
`/api/public/v1` from signed-in internal `/api/v1` dashboard routes. Both
`/developer` and `/api-docs` link to the workflow index. The existing incoming
webhook example remains a real public operation with an Any number workspace
key, existing contact, exactly one target, active published flow and stable
`eventId`. It does not provision or trigger a native Instagram/YouTube reply,
or schedule SMS/email through a public API that does not exist.

## WhatsApp Calling guide

`/learn/guide/whatsapp-calling` distinguishes three surfaces:

1. Number details → Calling lets a Business Admin check the status reported by
   Meta and request a settings change. A successful settings check does not
   establish that browser audio works.
2. The implemented inbound browser slice adds the root-mounted WhatsApp calls
   panel for authorized Business Admins, Team Leads and Agents. It is behind
   `WHATSAPP_CALLING_ENABLED=false` by default. An operator must configure the
   eligible Meta number, signed callbacks and audio/ICE transport, then verify a
   controlled live call before activation. HTTPS, browser microphone permission,
   explicit call-answer permission, conversation assignment and number scope
   remain required. Existing custom roles do not implicitly gain that permission.
3. Calling demo is a separate simulation. It does not request a microphone,
   connect audio or answer a customer call.

The walkthrough covers Answer, the muted setup phase, server-confirmed
Connected, Mute/Unmute, Play call audio, Open chat, Hang up and the latest 50
role-visible call records. Local audio stops immediately on hangup; the server
may still be waiting for Meta. Pending or unconfirmed end states are explained
explicitly instead of being presented as confirmed remote termination.

Live Meta call delivery and bidirectional audio are not established by the
controlled source/browser tests. The guide separately labels the native Android foreground preview;
physical-device acceptance is still required. It does not promise background,
locked-phone or killed-app calls, native iPhone calling or a full call report. Update the guide and
its tests when the corresponding feature actually ships and is verified.

The two images in `apps/web/public/learn/` are original screenshots of Nexa
Flow's current UI, captured locally using an intercepted API and controlled
documentation data. They contain no production credentials or customer
records. Captions identify the settings status as illustrative and the demo as
simulated. Regenerate these assets from the product when its controls change;
do not substitute another provider's screenshots or branding.

## Verification

`apps/web/src/lib/learnGuides.test.ts` checks guide/category references,
step-title alignment, related links, local image assets and calling availability
copy, channel-specific activation boundaries and real workspace destinations.
`apps/web/e2e/learn-channel-workflows.spec.ts` adds six controlled browser cases
for channel search, public articles without workspace reads or writes, public
API scope and examples, authenticated reference links and mobile navigation in
both themes. Root runs these after the shared build; source authorship alone
is not a test pass. `apps/web/e2e/learn-hub.spec.ts` covers search, the mobile section index,
workspace shortcuts, calling examples, dark mode and mobile overflow. Verify
the real feature separately from the documentation's controlled UI examples.
