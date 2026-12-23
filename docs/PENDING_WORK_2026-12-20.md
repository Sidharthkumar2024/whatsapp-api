# Nexadly pending work and acceptance record

Updated 20 December 2026. This record separates completed source work, release verification and provider/device acceptance.

## Current release

- Twelve prepaid software SKUs across Solo, Growth, Pro and Pro Plus, each with monthly, quarterly and annual terms. AiSensy public subscription benchmarks checked on 20 December 2026 at https://aisensy.com/pricing. Each amount is exactly 50% of the corresponding Basic, Pro, Premium and Unlimited price. Packages have different limits and features. GST, messaging and add-ons are separate.
- Monthly totals INR 750 / 1,600 / 4,550 / 22,500. Quarterly totals INR 2,137.50 / 4,560 / 12,967.50 / 64,125. Annual totals INR 8,100 / 17,280 / 49,140 / 243,000. Existing subscription and payment references keep their original Plan IDs and terms.
- Quarterly checkout uses three calendar months with month-end clamping. Public selections use the exact SKU ID through signup and Billing. Existing same-period upgrade and downgrade rules continue to apply.
- Pricing cards use matching description, amount and action regions. Period labels, billed totals, tax and messaging exclusions are explicit.
- Chatbots always show Open builder to authorized visual-editor users, including flows classified as simple. New buttons and lists begin with two editable named options. Canvas cards show the configured choices and omit internal IDs. List choices remain a list message, with existing wait/switch routing for reply handling.
- Public direct Meta billing notice explains eligible number connections, the customer's payment method, the separate software subscription and any enabled platform fees. It makes no universal per-message saving claim.
- Original English product walkthrough with HeyGen Indian English narration, captions and illustrative animated UI. The accepted narration lasts 35.57 seconds. Export is approximately 37 seconds at 1280×720. Visual and timing checks are recorded separately from listening quality.

## P0 provider acceptance

1. Verify the official number's current registration and messaging eligibility, then perform an opt-in outbound message, inbound reply and delivery/read callback test. Meta account changes remain paused under the owner's instruction.
2. Perform one authorized real paid checkout, verify its signed callback, invoice/GST amount, subscription dates and duplicate callback behavior. Unit/disposable-database tests are separate evidence from a real payment.
3. Test incoming WhatsApp Calling on a real browser and supported Android device, including permissions, microphone, two-way audio and call end. Outgoing calling remains unavailable until implemented and accepted.
4. Verify website chat from a public visitor through a real assigned agent reply and return visitor session.

## P1 product follow-up

5. WhatsApp Business app coexistence is implemented locally (ADR-126) and needs a test with an approved Meta app and a real number. The provider-migration signup flow still needs its own implementation.
6. Claude MCP and unavailable AI/social/ads feature previews need implementation, permission boundaries and end-to-end provider tests before being offered as live capabilities.
7. Recurring broadcasts and optional 8-paise template delivery assessments are gated. Keep current rollout flags until separately configured and tested. Automatic INR settlement for template assessments remains pending.
8. Upgrade the older Hindi reels and the six short product clips with approved natural narration. The current English walkthrough is a separate completed deliverable. Preserve original clips for rollback.
9. Review Learn Hub navigation, permissions, guide freshness and search against every newly released billing and builder control. Broken-link checks do not replace signed-in guide acceptance.
10. Verify Google Search Console ownership, accepted sitemap processing and indexing on both domains. Technical SEO cannot guarantee search position.

## P2 business and distribution

11. Meta/Jio/OpenAI/Google Cloud partnership and ISO badges require actual program approval. Technology integration logos do not establish partner status. Shopify Partner organization exists and its account can be reviewed separately.
12. Play Store publishing requires an approved Android listing, package, signing and device acceptance. An APK link is not a Play Store listing. iOS release remains separate.
13. YouTube channel exists. Publication and platform scheduling require a separate authorized post. The owner requested video files for posting.
14. Audit each competitor comparison by actual package and vendor source. Avoid implying exact feature parity, unlimited capacity or guaranteed savings from subscription-price benchmarks.

## Verified release evidence

- Pricing, builder and billing-period release deployed as 93daffc0800e3fb9f7478e9e1d74356ed011d3ba. Twelve prices were published transactionally and the public API returned all twelve plus Free.
- 23 chatbot browser tests and two Learn browser tests passed against the updated local UI. Desktop/mobile pricing checks covered all three terms, exact fractional rupees and aligned card actions.
- 32 focused financial tests passed, including a quarterly subtotal, 18% test tax and three-month offer. 27 authentication/signup tests passed, including exact-SKU preservation in verification and resend. These tests use controlled fixtures and do not establish real-provider payment or messaging success.
- Additional API-only verification handoff fix retains the exact selected SKU without changing named legacy intents.

- Final production API and worker use 7f1f2459; web uses 0ba8e226. All were healthy after rollout. The compact pricing header measures 360 pixels on desktop and 320 on mobile, with reduced section padding.
- A controlled browser test against deployed frontend assets passed list choice editing, removal, save and reload. Its API/session fixtures do not prove a real customer's provider execution.
- English video played from nexadly.com at 1280×720 for 36.96 seconds. Captions use returned speech timings. Full listening quality review was not performed.
- Approximately 12 GB of Docker build cache was reclaimed across this release. Remaining disk space was 174 GB. Public TCP listeners were 22, 80 and 443. Databases, uploads, invoices, existing sites and rollback images were retained.

## Release acceptance

- Run API and web typechecks and focused financial tests.
- Check all three public billing periods and their exact selected SKU links on desktop and mobile.
- Check builder list editing, removal and draft persistence, plus reopening from the chatbot list.
- Publish the new catalog transactionally only after the running API reports the new selector revision. Never rewrite historical Plan rows or payment records.
- Build and health-check the API, worker and web together, then verify both public and authenticated flows with their actual scope recorded.
- Keep a catalog-aware rollback image after publication. Retain databases, uploads, invoices and rollback assets during cache cleanup.
