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
controlled source/browser tests. The guide makes no native Android/iPhone
calling, working-hours controls, call-team routing or full Reports claim. Keep
those separate from the delivered incoming browser slice. Update the guide and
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
copy. `apps/web/e2e/learn-hub.spec.ts` covers search, the mobile section index,
workspace shortcuts, calling examples, dark mode and mobile overflow. Verify
the real feature separately from the documentation's controlled UI examples.
