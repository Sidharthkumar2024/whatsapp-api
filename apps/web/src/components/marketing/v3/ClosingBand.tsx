// Last call to action on public pages: dark band with the drifting icon light.
import { ArrowRight } from "lucide-react";
import { customerPortalHref } from "../../../lib/portalLinks";
import { CLOSING, HERO } from "./content";
import { IconField } from "./IconField";
import stage from "./stage.module.css";

export function ClosingBand() {
  return <section aria-labelledby="closing-title" className={`${stage.dark} ${stage.close}`}>
    <IconField />
    <div className={stage.closeRow}>
      <div><h2 id="closing-title">{CLOSING.lead} <em>{CLOSING.rest}</em></h2><p>{CLOSING.text}</p></div>
      <div className={stage.actions}><a href={customerPortalHref("/signup")} className={stage.start}>{HERO.primary}<ArrowRight size={18} aria-hidden="true" /></a><a href={customerPortalHref("/login")} className={stage.second}>Sign in</a></div>
    </div>
  </section>;
}
