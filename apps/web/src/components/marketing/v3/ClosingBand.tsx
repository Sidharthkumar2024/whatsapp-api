// Last call to action on public pages: dark band with the drifting icon light.
import { ArrowRight } from "lucide-react";
import { customerPortalHref } from "../../../lib/portalLinks";
import { CLOSING, HERO } from "./content";
import { IconField } from "./IconField";
import stage from "./stage.module.css";
import { COMPANY_SALES_PHONE, COMPANY_SALES_PHONE_DISPLAY, COMPANY_SALES_WHATSAPP_URL } from "../../../lib/brand";

export function ClosingBand() {
  return <section aria-labelledby="closing-title" className={`${stage.dark} ${stage.close}`}>
    <IconField />
    <div className={stage.closeRow}>
      <div><h2 id="closing-title">{CLOSING.lead} <em>{CLOSING.rest}</em></h2><p>{CLOSING.text}</p><p>Sales and support: <a href={`tel:${COMPANY_SALES_PHONE}`} className="font-semibold underline underline-offset-4">{COMPANY_SALES_PHONE_DISPLAY}</a> · <a href={COMPANY_SALES_WHATSAPP_URL} className="font-semibold underline underline-offset-4">WhatsApp</a></p></div>
      <div className={stage.actions}><a href={customerPortalHref("/signup")} className={stage.start}>{HERO.primary}<ArrowRight size={18} aria-hidden="true" /></a><a href={customerPortalHref("/login")} className={stage.second}>Sign in</a></div>
    </div>
  </section>;
}
