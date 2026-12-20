# Public experience refresh - 2026-12-20

The upstream UI UX Pro Max skill is versioned under `.agents/skills/ui-ux-pro-max` with its MIT license and upstream revision. The globally installed skill already existed. The design-system master and implementation overrides are under `design-system/nexa-flow-commerce`.

Changes are limited to public marketing: Inter typography, a plain typographic Nexa Flow / by Nexadly lockup, restrained green surfaces, flatter demo presentation, readable card copy, and clear Shopify/WooCommerce positioning. The homepage previews nine core modules and three original guides; the full 19-feature directory, 14 articles, template library and industry pages remain available. Owned captioned Hindi explainers and the original sample product film remain on the homepage. Public signup, social links and provider availability wording are preserved. Partner/tenant portal branding is unchanged.

Validation: web typecheck and optimized build passed. Desktop 1440px, mobile 375px, and tablet 768px/1024px views had no horizontal overflow in the inspected homepage. Mobile menu opening/closing and feature-directory navigation passed. Product-film dialog opened with the correct media source and no media error, and closed through its control. Representative feature, industry, article, comparison, template-library and commerce-guide routes returned 200 with one H1, canonical metadata and private-preview noindex. Native audio quality and actual provider acceptance were not tested in this design pass.

The preview is deliberately built with SITE_INDEXING=private. Follow ECOMMERCE_SEO_RELEASE.md for production indexing and Search Console steps. Source push is not VPS deployment. WhatsApp registration and live delivery acceptance are separate outstanding provider work.

## Official logo restoration

The public header/footer lockup now includes the original `/brand/nexadly-mark.png` asset again, preserving the product name and by Nexadly text. Public cards gain restrained shadows, hover elevation only for fine pointers, and a static reduced-motion state. This follow-up does not change portal or partner branding.
