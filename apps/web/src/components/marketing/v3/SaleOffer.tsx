"use client";

// The Christmas offer: a card that opens once on the public pages, and a strip
// on the price list. Price, limits and end date come from the live catalog, so
// both disappear by themselves when the sale ends (ADR-155).

import { ArrowRight, Check, Gift, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { api } from "../../../lib/api";
import { pricingSignupHref } from "../../../lib/billingIntent";
import { customerPortalHref } from "../../../lib/portalLinks";
import { formatCurrencyFromPaisa, formatPlanNumber, lifetimeOffer, type PublicPlan } from "../pricingCatalog";
import styles from "./saleOffer.module.css";

const SEEN = "nx-christmas-offer-2026";
const OPEN_AFTER_MS = 8_000;

const endDay = (offer: PublicPlan) =>
  new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", timeZone: "Asia/Kolkata" }).format(new Date(offer.offerEndsAt!));
const buyHref = (offer: PublicPlan) => customerPortalHref(pricingSignupHref(offer.id));

function seen() {
  try { return localStorage.getItem(SEEN) === "1"; } catch { return true; }
}

export function SaleOfferPopup() {
  const [offer, setOffer] = useState<PublicPlan | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();

  useEffect(() => {
    if (seen()) return;
    const controller = new AbortController();
    let timer = 0;
    const open = async () => {
      // Never interrupt a video, a menu or someone typing; look again shortly.
      if (document.hidden || document.querySelector("dialog[open]") || document.activeElement?.matches("input,textarea,select")) {
        timer = window.setTimeout(open, 5_000);
        return;
      }
      try {
        const plans = await api.get<PublicPlan[]>("/api/v1/pricing/plans", { auth: false, signal: controller.signal });
        if (!controller.signal.aborted) setOffer(lifetimeOffer(plans));
      } catch {
        // No catalog, no offer.
      }
    };
    timer = window.setTimeout(open, OPEN_AFTER_MS);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, []);

  useEffect(() => {
    if (!offer || !dialog.current || dialog.current.open) return;
    dialog.current.showModal();
    try { localStorage.setItem(SEEN, "1"); } catch { /* It may open again on the next visit. */ }
  }, [offer]);

  if (!offer) return null;
  const close = () => dialog.current?.close();
  return (
    <dialog ref={dialog} aria-labelledby={title} className={styles.card} onClose={() => setOffer(null)}
      onClick={(event) => { if (event.target === dialog.current) close(); }}>
      <div className={styles.body}>
        <div className={styles.top}>
          <div className={styles.snow} aria-hidden="true">{Array.from({ length: 14 }, (_, i) => <i key={i} />)}</div>
          <button type="button" onClick={close} aria-label="Close offer" className={styles.close}><X size={18} aria-hidden="true" /></button>
          <p className={styles.tag}><Gift size={15} aria-hidden="true" /> Christmas offer</p>
          <h2 id={title}>Pay once. Use Nexadly for life.</h2>
          <p className={styles.price}><strong>{formatCurrencyFromPaisa(offer.priceInPaisa)}</strong><span>one time, plus GST</span></p>
        </div>
        <div className={styles.rest}>
          <p className={styles.name}>{offer.displayName} includes</p>
          <ul>
            {[
              `${formatPlanNumber(offer.connectedNumberLimit ?? 1)} WhatsApp numbers and ${formatPlanNumber(offer.agentLimit)} team seats`,
              `${formatPlanNumber(offer.contactLimit)} contacts`,
              "Inbox, broadcasts, chatbots and Vani, your AI assistant",
              "No monthly or yearly software fee",
            ].map((line) => <li key={line}><Check size={17} aria-hidden="true" />{line}</li>)}
          </ul>
          <a href={buyHref(offer)} className={styles.buy}>Get lifetime access <ArrowRight size={17} aria-hidden="true" /></a>
          <button type="button" onClick={close} className={styles.later}>Not now</button>
          <p className={styles.terms}>Until {endDay(offer)}. Lifetime means for as long as Nexadly offers the service. You pay Meta for WhatsApp messages separately.</p>
        </div>
      </div>
    </dialog>
  );
}

export function SaleOfferStrip({ offer }: { offer: PublicPlan }) {
  return (
    <section aria-label="Christmas offer" className={styles.strip}>
      <Gift size={24} aria-hidden="true" />
      <div>
        <h3>{offer.displayName}: {formatCurrencyFromPaisa(offer.priceInPaisa)} once</h3>
        <p>Christmas offer until {endDay(offer)}. {formatPlanNumber(offer.connectedNumberLimit ?? 1)} numbers, {formatPlanNumber(offer.agentLimit)} agents and {formatPlanNumber(offer.contactLimit)} contacts for as long as Nexadly offers the service. GST and Meta&apos;s message charges are separate.</p>
      </div>
      <a href={buyHref(offer)}>Get lifetime access <ArrowRight size={16} aria-hidden="true" /></a>
    </section>
  );
}
