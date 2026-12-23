# Authentication feature preview — 4 December 2026

The supplied reference screenshot's login/register aside uses a nearly black
surface, green glow, a white tile illustration, centered copy and a moving
feature strip. The current source uses original Canvas pixel art in that
composition, with the existing shared `Pixels` / `easeToward` renderer. It does
not load competitor artwork or scripts. The final position-morph revision passed
all 12 focused runtime cases on build `wbZZEBRvNu4zj07jLtuxl`. Its regenerated
silent clip and pixel-buffer evidence are recorded below. Prior Canvas fade/SVG
results remain separate historical evidence.

- Inbox, Automation and WhatsApp ad-preparation scenes rotate every six seconds.
  Copy describes existing preparation/workspace capabilities, not live Voice
  Campaigns, paid Ad publication or incoming Email/SMS support.
- The 24-by-24 grid has original Inbox, Automation and ad-preparation scenes.
  Messages move independently, flow highlights travel and the post scene scans.
  The bounded Canvas is decorative (`aria-hidden`, no tab stop); the scene
  heading and text provide its accessible content. Copy is centered beneath it.
- Painter changes retain persistent tile positions and tones, then move tiles
  toward the next glyph. Existing landing callers keep their default fixed-grid
  behavior; the auth preview opts into position morphing.
  Automatic copy leaves over 250ms and arrives over 550ms after a 180ms delay.
  Outgoing copy is hidden from assistive technology; focusing the scene settles
  the current copy. Manual scene selection paints the selected scene while
  paused, including the first selection from a running preview.
- The bottom icon/feature strip moves independently of React rendering on a
  32-second loop. Glows, Canvas motion and copy transitions share Pause/Resume
  with the six-second scene timer. Manual scene selection pauses motion.
  The Canvas cancels RAF while paused, offscreen, hidden or reduced-motion;
  ordinary pause preserves the shown frame and accumulated active time. Resume
  continues from that active time instead of catching up with the wall clock.
- Tabs support Arrow Left/Right, Home/End and native keyboard activation.
  Automatic copy is not an announcing live region while the user types.
- Reduced-motion preference disables automatic movement and keeps manual tabs
  usable. Hidden documents and mobile-width screens stop the automatic timer;
  an explicit user pause remains paused on return.
- The preview owns no credential state and receives no form fields, callbacks,
  tokens or authentication objects. Only the outgoing/incoming copy layers are
  keyed by scene; the Canvas and existing form children remain in place.
- The near-black aside centers the official/partner lockup. A real published CMS
  heading/introduction appears above the illustration; the old fallback headline
  is omitted so it does not compete with the centered scene. The published body
  or existing fallback footer remains. Partner accent only colors decorations;
  white art/readable text and focus outlines keep their own colors. The desktop
  aside stays hidden on mobile, and short-desktop sizing keeps the art compact.

Source: `AuthFeaturePreview.tsx`, its CSS module, shared
`marketing/v3/pixel/PixelCanvas.tsx` and the existing `AuthExperienceShell.tsx`
insertion. No authentication/API/backend/dependency change is part of this slice.

## Final position-morph runtime result

All 12 focused cases passed on final combined build `wbZZEBRvNu4zj07jLtuxl`
at localhost3032 with one Chromium worker in 12.1 seconds. No cases were skipped.
The eight existing behavior cases remain, with four Canvas motion cases. The
scene-transition case additionally reads actual non-transparent pixels inside
the fixed grid's gaps during the transition, then verifies empty gaps after an
explicit paused snap to a glyph. A fixed-grid fade cannot satisfy this assertion;
it supplements changing frame hashes and confirms physical position movement.

The same Canvas element morphs at the six-second boundary. An ordinary pause
retains the exact buffer across 20 seconds, and resume follows an uninterrupted
active-time reference rather than catching up on elapsed wall time. Manual
selection from running and already-paused states, live reduced motion, hidden
and offscreen frame suspension, current-copy accessibility, keyboard controls,
partner branding and empty/typed form preservation all passed. Independent
read-only review of retargeting, new slots, trailing fade-out and paused snapping
found no blocker. No product source was edited by QA.

A separate silent-recording case passed in 8.4 seconds. The final clip decodes at
1440×1000, lasts 8.08 seconds and is 857,697 bytes. Decoded frames at one, 3.5 and
seven seconds have three different hashes; decoded audio bytes are zero. The
recording uses an empty local login form and controlled public API fixtures,
submits no credentials and makes no provider or account mutations.

- [Final silent position-morph clip](../outputs/auth-canvas-motion-2026-12-04/nexa-auth-canvas-motion.webm)
- [Final Canvas verification record](../outputs/auth-canvas-motion-2026-12-04/verification.json)

Current evidence logs are `/private/tmp/nexa-auth-position-morph.log` and
`/private/tmp/nexa-auth-position-morph-clip.log`, with distinct Playwright output
in `/private/tmp/nexa-auth-position-morph-results` and
`/private/tmp/nexa-auth-position-morph-clip`. These focused fixture-based visual
checks are not proof of live sign-in, provider delivery or full-product parity.

## Previous Canvas fade runtime result

The eight prior behavioral cases remain in `e2e/auth-feature-preview.spec.ts`.
The former SVG contract now reads actual Canvas RGBA bytes, checks white drawn
cells, and verifies different buffers for the first manual selection from a
running state and the next selection while already paused. Four additional
cases check:

- Actual pixel movement, exact buffer freeze across a 20-second pause and
  short-frame continuation against an uninterrupted active-time reference.
- The six-second scene boundary, preservation of the Canvas DOM element,
  changing morph buffers, copy animation duration/delay and accessible current
  copy when focus settles the transition.
- Live reduced-motion media-query changes, stable reduced buffers, manual
  scenes and preserved form fields.
- Offscreen/hidden-document RAF suspension and frame retention.

These are pixel-buffer and behavior assertions, rather than screenshots alone.
All 12 cases passed on combined build `nRAcA6nIVRmeiZwxh5HNf` at localhost3032
with one Chromium worker in 18.7 seconds, with no skipped cases. Source review
found the first manual-selection painter/pause ordering issue; the renderer
owner merged ref updates before synchronizing and painting. The frozen-clock
buffer regression now passes for that specific race. The 20-second pause keeps
the rendered buffer exactly unchanged; resume matches an uninterrupted active
phase within two alpha levels at the sampled grid centers.

The fixture supplies controlled public portal/CMS responses. These checks do not
submit a sign-in, create an account or perform provider operations. No unrelated
full-suite result is reused as proof of this Canvas renderer. Browser evidence:
`/private/tmp/nexa-auth-canvas-acceptance.log` and
`/private/tmp/nexa-auth-canvas-acceptance-results`.

An opt-in `NEXAFLOW_AUTH_MOTION_CLIP=1` case records a short silent Playwright
video of the empty local login page. It verifies actual changing pixels, waits
for the normal six-second Automation transition, then pauses. It uses controlled
public API fixtures, types no credentials and submits no mutations. This separate
case passed in 8.8 seconds. The resulting clip decodes at 1440×1000, lasts 7.84
seconds and is 783,443 bytes. Independent decoding at one, 3.5 and seven seconds
produces different frame hashes; decoded audio bytes are zero. This video check
supplements the Canvas-buffer motion checks above.

The preceding fade clip remains in
`/private/tmp/nexa-auth-canvas-motion-clip/auth-feature-preview-recor-cf075-entials-or-provider-actions-chromium/nexa-auth-canvas-motion.webm`.
The public output links above now point to the regenerated final position-morph
clip, not this earlier fade revision.

## Canvas PR review summary

**What changed:** Shared controlled Canvas rendering replaces static SVG shimmer;
original scenes move and morph while copy leaves and arrives in separate layers.
**Why:** The reference requires real changing pixel scenes and copy transitions.
**Risk level:** LOW for the auth form; the shared renderer also has other callers
whose acceptance is recorded separately by their owner.
**Security notes:** The renderer receives no credentials or account data. The
recorded login form is empty, uses public API fixtures and performs no mutation.
**Performance notes:** Auth uses 576 grid cells, bounded Canvas resolution and
active-time RAF. Pause, hidden/offscreen and reduced-motion states stop RAF;
observer/listener/frame cleanup is local to the component.
**Tests:** Twelve focused cases passed on this exact build, plus one separate
silent video case; browser bytes prove Canvas movement, freeze and continuation.
**Migration required:** No.
**Rollback:** Restore the previous auth renderer and copy layers together; retain
forms, auth logic, stored CMS and partner branding. Coordinate shared-renderer
rollback with its other callers.

## Historical SVG verification

Eight focused browser cases in `e2e/auth-feature-preview.spec.ts` passed on the
new pixel revision. They cover focus
pause/explicit resume, typed-password retention, signup fields and full keyboard
navigation/reduced motion, partner/CMS preservation/mobile bounds, hidden-tab
motion, the pixel/strip visual contract and narrow/short desktop bounds. A black
partner-accent regression verifies that actual keyboard scene focus retains a
light outline with at least 3:1 contrast while the decorative accent stays black.
They inspect actual browser animation state; tile counts are not hardcoded.

Optional `NEXAFLOW_ACCEPTANCE_SCREENSHOTS=1` capture keeps both forms empty and
selects the Inbox scene, waits for actual opacity 1 and captures the paused art.
The new files are `nexa-login-pixel-desktop.png` and
`nexa-signup-pixel-desktop.png`; older accepted-build captures remain distinct.

### Historical focused local result

Build `I_6s4okoyWWd0-yWPr3TA` passed the root-owned production build. All eight
focused browser cases passed in 5.8 seconds with one worker, zero skipped,
unexpected, flaky or runner errors. The case dependencies are controlled local
API fixtures; no sign-in, signup or provider mutation is submitted by these
tests. A static QA review found no blocker in the independent form subtree,
decorative SVG, motion controls or published CMS/partner behavior. The black
accent focus-outline correction passed its actual keyboard regression.

The root also ran all 15 existing `e2e/auth.spec.ts` scenarios on this exact
build: all passed, with zero skipped, flaky or runner errors. One uses a normal
local password login and reached the Dashboard; the other scenarios use
controlled API responses. In the real browser, the new login and signup art was
inspected and Resume advanced Inbox to Automation on the actual timer. Forms
were left empty and no account was created.

- [Focused verification record](../outputs/auth-pixel-preview-2026-12-04/verification.json)
- [New desktop login](../outputs/auth-pixel-preview-2026-12-04/nexa-login-pixel-desktop.png)
- [New desktop signup](../outputs/auth-pixel-preview-2026-12-04/nexa-signup-pixel-desktop.png)

Both screenshots were inspected at full size: Inbox pixel artwork and centered
copy are visible, the preview is paused and both credential forms are empty.
The separate five-case result within the earlier 658-case acceptance belongs to
the previous illustration/build; it is not reused as proof of this revision.
This change concerns only the login/signup left-panel visual. No compiler or
server was started by QA; the existing rebuilt localhost was used. Rollback can
restore the earlier preview/layout while preserving forms and backend behavior.

## Historical SVG PR REVIEW SUMMARY

**What changed:** Original SVG pixel scenes, near-black auth aside, green halo,
centered scene copy and bottom marquee, replacing the earlier cards.
**Why:** Match the supplied visual reference in Nexa Flow branding.
**Risk level:** LOW; scoped visual changes to the shared auth shell and preview.
**Security notes:** No credentials or account data enter the preview. Existing
form/auth and partner ownership behavior are preserved.
**Performance notes:** Bounded static SVG geometry, CSS animation and one existing
scene timer; motion pauses for hidden/mobile/reduced-motion states.
**Tests added:** Three focused visual/short-desktop/black-accent regressions;
eight preview cases and 15 existing auth cases passed on the rebuilt app.
**Migration required:** No.
**Rollback plan:** Restore the previous preview and aside layout; retain forms,
authentication, stored content and partner branding.

Validation commands: `npm run build --workspace=@nexaflow/web`;
`npx eslint src/components/AuthFeaturePreview.tsx src/components/AuthExperienceShell.tsx`
from `apps/web`; the existing local browser harness with
`e2e/auth-feature-preview.spec.ts` and `e2e/auth.spec.ts` against the rebuilt
preview. Deployment and the full unrelated feature comparison are separate.
