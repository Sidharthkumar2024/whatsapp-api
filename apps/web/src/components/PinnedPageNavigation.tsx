"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Pin, PinOff } from "lucide-react";
import type { AppNavItem } from "./AppShell";

const LIMIT = 8;
const changedEvent = "nexaflow:pinned-pages-changed";
interface PagePins { items: AppNavItem[]; hrefs: string[]; toggle: (href: string) => void; temporary: boolean }
const Context = createContext<PagePins | null>(null);

/** Personal shortcuts never grant a route or survive an account/role boundary. */
export function PinnedPageNavigationProvider({ identity, allowedItems, children }: {
  identity: string; allowedItems: AppNavItem[]; children: ReactNode;
}) {
  const key = `nx-pinned-pages:${identity}`;
  const [loaded, setLoaded] = useState<{ key: string; hrefs: string[]; temporary: boolean } | null>(null);
  useEffect(() => {
    const read = () => {
      try {
        const value: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
        const hrefs = Array.isArray(value) ? [...new Set(value.filter((item): item is string => typeof item === "string" && item.length <= 200))].slice(0, LIMIT) : [];
        setLoaded({ key, hrefs, temporary: false });
      } catch { setLoaded({ key, hrefs: [], temporary: true }); }
    };
    const storage = (event: StorageEvent) => { if (event.key === key || event.key === null) read(); };
    read(); window.addEventListener("storage", storage); window.addEventListener(changedEvent, read);
    return () => { window.removeEventListener("storage", storage); window.removeEventListener(changedEvent, read); };
  }, [key]);
  const allowed = useMemo(() => new Map(allowedItems.map(item => [item.href, item])), [allowedItems]);
  const hrefs = loaded?.key === key ? loaded.hrefs.filter(href => allowed.has(href)) : [];
  const toggle = (href: string) => {
    if (!allowed.has(href)) return;
    const next = hrefs.includes(href) ? hrefs.filter(item => item !== href) : hrefs.length < LIMIT ? [...hrefs, href] : hrefs;
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setLoaded({ key, hrefs: next, temporary: false });
      window.dispatchEvent(new Event(changedEvent));
    } catch { setLoaded({ key, hrefs: next, temporary: true }); }
  };
  return <Context.Provider value={{ items: hrefs.flatMap(href => { const item = allowed.get(href); return item ? [item] : []; }), hrefs, toggle, temporary: loaded?.temporary ?? false }}>{children}</Context.Provider>;
}

export function usePinnedPages() { return useContext(Context); }

export function PagePinButton({ href, label, workspace }: { href: string; label: string; workspace?: boolean }) {
  const pins = usePinnedPages();
  if (!pins) return null;
  const pinned = pins.hrefs.includes(href);
  const full = !pinned && pins.hrefs.length >= LIMIT;
  const Icon = pinned ? PinOff : Pin;
  return <button type="button" aria-pressed={pinned} aria-label={`${pinned ? "Unpin" : "Pin"} ${label} page`}
    title={full ? `Pin up to ${LIMIT} pages. Unpin a page first.` : `${pinned ? "Unpin" : "Pin"} ${label} page`}
    disabled={full} onClick={() => pins.toggle(href)}
    className={`nx-page-pin inline-flex size-8 shrink-0 items-center justify-center rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] disabled:opacity-40 ${workspace ? "text-[#b8cbc2] hover:bg-[#20382e] hover:text-white focus-visible:outline-[#8dd9b7]" : "text-[#536273] hover:bg-[#eaf8f1] hover:text-[#126248] focus-visible:outline-[#126248]"}`}>
    <Icon aria-hidden="true" className="size-3.5" />
  </button>;
}
