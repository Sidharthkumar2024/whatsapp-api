# Public landing motion — 4 December 2026

The active `/` route renders `marketing/v3/LandingPage`. This change extends that
page rather than introducing another landing page. The four supplied reference
screenshots were inspected locally; they establish visual examples, not proof
of provider capabilities or exact animation timings.

| Illustration | Previous v3 behavior | Current implementation |
|---|---|---|
| Calling | No microphone section | Original pixel microphone and changing level meter through the shared `PixelCanvas`; supported calling copy links to the existing calling feature page. |
| Meta ads | Generic pixel phone / QR scenes | Original traveling square frame around the committed blue Meta mark. Meta retains ad creation and spend. |
| Commerce | Generic pixel cart / payment scenes | Two committed local Sidhita product photographs rotate with a soft entrance, selection controls, progress and a moving pixel strip. Manual choice appears immediately. Explicit illustrative label; no invented price or live inventory. |
| Closing CTA | Round-dot opacity pulse and fixed glow | Drifting square field and breathing green halo behind the existing Nexa Flow CTA. |

`LandingMotion.tsx` owns only decorative public UI state. All four illustrations
respect changes to reduced-motion preferences, page visibility and intersection
with the viewport. Hover pauses temporarily; keyboard focus and explicit Pause
hold motion until Resume. Selecting a product also holds the carousel. Reduced
motion leaves manual product selection available. The shared pixel renderer,
authentication forms, provider APIs, published prices and billing behavior are
unchanged by this landing slice.

Calling copy describes account/provider availability, supported foreground
browser or Android controls and recorded outcomes. It makes no voice-agent,
voice-campaign, live speech-model, latency or production-delivery claim. Local
illustrative meter movement does not record a microphone or start a call.

## Verification

Focused ESLint and whitespace checks passed. React component review covered
effect cleanup, stable painter identity, decorative canvas semantics, explicit
button state, no remote side effects and the narrow client boundary.

On final combined build `wbZZEBRvNu4zj07jLtuxl`, all **9 cases passed** in 23.9 seconds
with one worker: five focused motion cases plus the four existing v3 navigation
cases. There were no skipped, unexpected, flaky or runner-error results. The
motion cases verify actual pixel/SVG changes, pause behavior, automatic entrance
and immediate manual product selection, hidden/offscreen states, reduced motion
and phone/tablet/desktop widths. The navigation cases preserve keyboard/mobile
menus and existing feature/industry pages. Public API responses are isolated
fixtures; local compiled pages and committed assets are real. No provider writes
occurred.

[Durable verification](../outputs/landing-motion-2026-12-04/verification.json)
records the build, report digest and results. Four section screenshots were
captured and inspected:
[calling](../outputs/landing-motion-2026-12-04/landing-calling.png),
[Meta ads](../outputs/landing-motion-2026-12-04/landing-ads.png),
[catalog](../outputs/landing-motion-2026-12-04/landing-commerce.png), and
[closing CTA](../outputs/landing-motion-2026-12-04/landing-closing.png).
Root corrected the closing-only heading to a bright green gradient after the
earlier capture exposed subdued contrast. The final closing capture was
inspected and its heading is clearly legible on the dark halo. Light-section
heading colors remain unchanged.

Earlier 658-case acceptance and the eight auth-pixel cases predate this landing
change and remain separate evidence. This UI slice does not establish complete
reference parity, authenticated portal coverage or live calling/delivery.
