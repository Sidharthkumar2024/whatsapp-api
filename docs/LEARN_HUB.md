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

`/learn/guide/whatsapp-calling` documents the current number details → Calling
screen. A Business Admin can check the status reported by Meta and request a
settings change. The separate Calling demo simulates incoming, answered,
muted and ended states; it does not connect audio or WhatsApp calls.

The guide therefore carries a prominent availability note. It does not tell
customers to answer real browser calls, inspect a real call log or use native
call audio while those integrations are pending. Update the availability note,
steps, troubleshooting, screenshots and tests together when calling ships.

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
