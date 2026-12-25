// Page frame for every public page except the home page (landing v3 look).
// The first section of each page becomes the dark top band (site.module.css),
// so the header can sit clear over it like on the home page.

import type { ReactNode } from "react";
import { PRODUCT_NAME } from "../../../lib/brand";
import { customerPortalHref } from "../../../lib/portalLinks";
import { ScrollEffects } from "../motion/ScrollEffects";
import { DirectMetaNotice } from "./DirectMetaNotice";
import { LandingHeader } from "./LandingHeader";
import { SaleOfferPopup } from "./SaleOffer";
import { SalesChatButton, SITE_LINKS, SiteFooter } from "./SiteChrome";
import landing from "./landing.module.css";
import styles from "./site.module.css";

export function SiteShell({ children, light = false }: { children: ReactNode; light?: boolean }) {
  return (
    <div className={`${landing.page} ${styles.site} ${light ? styles.fresh : ""} min-h-full`}>
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-3 focus:font-semibold">
        Skip to content
      </a>
      <LandingHeader light={light} productName={PRODUCT_NAME} links={SITE_LINKS} signInHref={customerPortalHref("/login")} startHref={customerPortalHref("/signup")} />
      <ScrollEffects />
      <main id="main-content" tabIndex={-1}>{children}</main>
      <DirectMetaNotice />
      <SiteFooter />
      <SalesChatButton />
      <SaleOfferPopup />
    </div>
  );
}
