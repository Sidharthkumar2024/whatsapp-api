# Shopify and WooCommerce search release

## Search intent and owned content

These are editorial topic targets, not measured search volumes or ranking claims.

| Intent | Destination | Content |
| --- | --- | --- |
| WhatsApp marketing for Shopify / WooCommerce | `/` | Store-focused hero and connected commerce section |
| Shopify WhatsApp integration / WooCommerce WhatsApp support | `/whatsapp-for-ecommerce` | Store-specific workflow, prerequisites and first-store checklist |
| Shopify customer support automation | `/blog/shopify-whatsapp-customer-journey` | Original customer-journey guide |
| WhatsApp order enquiries | `/industries/online-stores` | Industry use cases |
| Consent-aware WhatsApp campaigns | `/features/campaigns` | Audience and delivery workflow |

No competitor articles, awards or certification claims were copied. Existing original Hindi reels are reused from the approved December 13 production batch. Their embedded Hindi captions remain intact. Calling availability notes distinguish human incoming Beta, outgoing coming soon, and unverified native Android acceptance.

## Technical configuration

Public page metadata includes canonical URLs and absolute large-image social previews. Private portal metadata stays noindex. Set `SITE_INDEXING=private` at build time for isolated previews: public metadata becomes noindex, robots disallows crawling and sitemap is empty. For the actual public release leave this flag unset or set `public`, with `NEXT_PUBLIC_SITE_URL=https://whatsapp.nexadly.com`. Never deploy a private preview build as the public release.

Nexadly corporate public builds require `SITE_INDEXING=public SITE_ORIGIN=https://nexadly.com`. Default builds remain private previews. Build and run the corporate checker with the same environment.

## Search Console remaining setup

The inspected `nexadly@gmail.com` Search Console showed no properties. The `hello@nexadly.com` Google session needs the owner to sign in again. The Add Domain form was prepared with `nexadly.com`; ownership has not been verified and no DNS record has been changed.

A verified Domain property can cover both corporate and WhatsApp subdomains. Obtain its exact verification challenge in the intended owner account before preparing the required DNS record. Confirm the account/access scope before completing ownership verification. Preserve existing DNS records.

After the intended release is deployed, check live canonical tags, robots, sitemap URLs and HTTP 200 responses. Then submit `https://nexadly.com/sitemap.xml` and `https://whatsapp.nexadly.com/sitemap.xml` under the verified property. Inspect representative store, feature and article URLs. Monitor actual Search Console queries and indexing reports before further content prioritisation. Do not submit undeployed local routes.

Google does not use the meta keywords tag for indexing or ranking: https://developers.google.com/search/docs/crawling-indexing/special-tags
Search Console ownership methods: https://support.google.com/webmasters/answer/9008080

## Outstanding inputs

The additional Nexadly product name/domain has been requested but not supplied. No placeholder product is published. Formal Meta/Amazon/ISO badges still need official evidence. These source changes do not activate the WhatsApp number, complete provider registration or prove live delivery.
