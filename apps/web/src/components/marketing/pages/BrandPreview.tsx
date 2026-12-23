"use client";

// Try a brand on a sample customer portal. Everything stays in the browser.

import { BarChart3, Inbox, Megaphone, Users } from "lucide-react";
import { useId, useState, type CSSProperties } from "react";
import styles from "./partner.module.css";

const COLOURS = [["Green", "#15803d"], ["Blue", "#1d4ed8"], ["Plum", "#86198f"], ["Orange", "#c2410c"], ["Ink", "#1f2937"]] as const;

/** A safe sample address made from the brand name. */
export function sampleAddress(name: string) {
  const slug = name.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24);
  return `chat.${slug || "yourbrand"}.example`;
}

export function BrandPreview() {
  const [name, setName] = useState("");
  const [colour, setColour] = useState<string>(COLOURS[1][1]);
  const id = useId();
  const brand = name.trim() || "Your brand";
  return <div className={styles.brand} data-still>
    <form onSubmit={(event) => event.preventDefault()}>
      <label htmlFor={id}>Brand name</label>
      <input id={id} value={name} maxLength={28} placeholder="Your brand" autoComplete="off" onChange={(event) => setName(event.target.value)} />
      <fieldset><legend>Colour</legend>{COLOURS.map(([label, value]) => <label key={value} style={{ background: value }}><input type="radio" name={`${id}-colour`} checked={colour === value} onChange={() => setColour(value)} aria-label={label} /></label>)}</fieldset>
      <p>This is a sample. You set the logo, domain and email sender in Partner Portal.</p>
    </form>
    <figure className={styles.portal} style={{ "--brand": colour } as CSSProperties} aria-label={`Sample portal for ${brand}`}>
      <p className={styles.address}><i /><i /><i /><span>{sampleAddress(name)}</span></p>
      <div className={styles.screen}>
        <div className={styles.side}><b><i>{brand.slice(0, 1).toUpperCase()}</i>{brand}</b>{[[Inbox, "Inbox"], [Users, "Contacts"], [Megaphone, "Campaigns"], [BarChart3, "Reports"]].map(([Icon, label], index) => { const Mark = Icon as typeof Inbox; return <span key={label as string} data-on={index === 0 || undefined}><Mark size={16} aria-hidden="true" />{label as string}</span>; })}</div>
        <div className={styles.view}><strong>Inbox</strong>{[["Asha", "Is my order on the way?"], ["Neel", "Can I visit on Saturday?"], ["Riya", "Thank you!"]].map(([who, text]) => <p key={who}><i>{who.slice(0, 1)}</i><span><b>{who}</b>{text}</span></p>)}<em>Reply as {brand}</em></div>
      </div>
    </figure>
  </div>;
}
