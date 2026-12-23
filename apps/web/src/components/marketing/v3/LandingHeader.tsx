"use client";

// Landing header (v3): clear over the black hero, white once the page scrolls.
// On phones the links fold into a menu.

import { PublicBrandLockup } from "../PublicBrandLockup";
import Link from "next/link";
import { ArrowRight, ChevronDown, Menu, X } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { partnerPortalHref } from "../../../lib/portalLinks";
import { MarketingMenu } from "../MarketingMenu";
import type { PublicNavigationItem } from "./publicNavigation";
import styles from "./landing.module.css";

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#15803d]";

function NavigationGroups({ item, close, mobile = false }: { item: PublicNavigationItem; close: () => void; mobile?: boolean }) {
  return <>
    <div className={`grid gap-5 ${mobile || item.groups?.length === 1 ? "" : "md:grid-cols-3"}`}>
      {item.groups?.map(group => <section key={group.label} aria-label={group.label}>
        <h3 className="px-3 text-[11px] font-bold uppercase tracking-[0.12em] text-[#66716b]">{group.label}</h3>
        <ul className={!mobile && item.groups?.length===1 ? "mt-3 grid grid-cols-2 gap-3 [&_a]:h-full [&_a]:bg-[#f2f8f5]" : "mt-2 space-y-0.5"}>{group.links.map(link => <li key={link.href}>
          <a href={link.href} onClick={close} className={`block rounded-xl p-3 transition-colors hover:bg-[#f4f6f4] motion-reduce:transition-none ${focus}`}>
            <span className="block text-sm font-bold text-[#17171f]">{link.label}</span>
            {link.description && <span className="mt-1 line-clamp-2 text-xs leading-5 text-[#5c6260]">{link.description}</span>}
          </a>
        </li>)}</ul>
      </section>)}
    </div>
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#e6eae7] px-3 pt-4">
      <a href={item.href} onClick={close} className={`inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-bold text-[#166534] ${focus}`}>{item.overviewLabel ?? item.label}<ArrowRight size={15} aria-hidden="true" /></a>
      {!mobile && item.description && <p className="text-xs text-[#5c6260]">{item.description}</p>}
    </div>
  </>;
}

export function LandingHeader({ productName, links, signInHref, startHref, light = false }: {
  productName: string;
  light?: boolean;
  links: readonly PublicNavigationItem[];
  signInHref: string;
  startHref: string;
}) {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const [desktopOpen, setDesktopOpen] = useState(false);
  const header = useRef<HTMLElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const partnerHref = partnerPortalHref("/partner/dashboard");
  function closeAll() {
    header.current?.querySelectorAll("details[open]").forEach(detail => { (detail as HTMLDetailsElement).open = false; });
    setOpen(false); setDesktopOpen(false);
  }

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    const media = window.matchMedia("(min-width: 1280px)");
    const element = header.current;
    const onToggle = () => setDesktopOpen(Boolean(element?.querySelector("[data-public-desktop] details[open]")));
    const onSize = () => {
      header.current?.querySelectorAll("details[open]").forEach(detail => { (detail as HTMLDetailsElement).open = false; });
      setOpen(false); setDesktopOpen(false);
    };
    media.addEventListener("change", onSize);
    element?.addEventListener("toggle", onToggle, true);
    return () => { window.removeEventListener("scroll", onScroll); media.removeEventListener("change", onSize); element?.removeEventListener("toggle", onToggle, true); };
  }, []);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      menuButton.current?.focus();
    };
    const onPointerDown = (event: Event) => {
      if (event.target instanceof Node && !header.current?.contains(event.target)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("focusin", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("focusin", onPointerDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  function enterPanel(event: ReactKeyboardEvent<HTMLElement>) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp" || !(event.target instanceof HTMLElement) || event.target.tagName !== "SUMMARY") return;
    const detail = event.target.closest("details");
    if (!detail) return;
    event.preventDefault();
    detail.open = true;
    const items = detail.querySelectorAll<HTMLAnchorElement>("a");
    (event.key === "ArrowUp" ? items[items.length - 1] : items[0])?.focus();
  }
  const solid = light || scrolled || open || desktopOpen;
  const link = solid ? "text-[#55555f] hover:text-[#0a0a0b]" : "text-white/80 hover:text-white";
  const accountButton = `inline-flex min-h-11 items-center justify-center rounded-lg border px-3 py-2 text-sm font-semibold transition-colors motion-reduce:transition-none ${focus} ${solid ? "border-[#d4d9d5] bg-white text-[#222827] hover:bg-[#f3f5f3]" : "border-white/30 bg-white/[0.08] text-white hover:bg-white/15"}`;

  return (
    <header ref={header} data-solid={solid} className={`${styles.header} fixed inset-x-0 top-0 z-40 border-b border-transparent`}>
      <div className="mx-auto flex h-16 max-w-[1480px] items-center justify-between gap-2 px-4 sm:gap-4 sm:px-6 lg:px-8 xl:gap-2">
        <div className="flex min-w-0 items-center gap-7 xl:gap-4 2xl:gap-7">
          <Link href="/" aria-label={`${productName} home`} className="flex shrink-0 items-center gap-2 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#4ade80]">
            <PublicBrandLockup dark={!solid} />
          </Link>
          <nav data-public-desktop aria-label="Main" onKeyDownCapture={enterPanel} className="hidden xl:block">
            <ul className="flex items-center gap-0.5 min-[1360px]:gap-2 2xl:gap-3">
              {links.map((item) => (
                <li key={item.href}>
                  {item.groups ? <MarketingMenu className="group">
                    <summary aria-controls={`desktop-${item.label.toLowerCase()}`} className={`inline-flex min-h-11 cursor-pointer list-none items-center gap-1 whitespace-nowrap rounded-lg px-1 text-[13px] min-[1360px]:text-sm font-semibold [&::-webkit-details-marker]:hidden ${focus} ${link}`}>{item.label}<ChevronDown size={13} aria-hidden="true" className="transition-transform group-open:rotate-180 motion-reduce:transition-none" /></summary>
                    <div id={`desktop-${item.label.toLowerCase()}`} role="region" aria-label={`${item.label} pages`} className="absolute left-1/2 top-full w-[min(1160px,calc(100vw-3rem))] -translate-x-1/2 rounded-b-2xl border border-[#e2e7e3] bg-white p-5 shadow-[0_24px_70px_rgba(10,20,14,.18)]">
                      <div className="max-h-[calc(100dvh-7rem)] overflow-y-auto overscroll-contain p-1"><NavigationGroups item={item} close={closeAll} /></div>
                    </div>
                  </MarketingMenu> : <a href={item.href} onClick={closeAll} className={`inline-flex min-h-11 items-center whitespace-nowrap rounded-lg px-1 text-[13px] min-[1360px]:text-sm font-semibold ${focus} ${link}`}>{item.label}</a>}
                </li>
              ))}
            </ul>
          </nav>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-3 xl:gap-1.5 2xl:gap-3">
          <a href={signInHref} onClick={closeAll} className={`${accountButton} hidden whitespace-nowrap lg:inline-flex`}>Customer sign in</a>
          <a href={partnerHref} onClick={closeAll} className={`${accountButton} hidden whitespace-nowrap sm:inline-flex`}>Partner portal</a>
          <a href={startHref} onClick={closeAll} className={`${styles.pill} whitespace-nowrap ${solid ? "bg-[#0a0a0b] text-white hover:bg-[#2a2a30]" : "bg-white text-[#0a0a0b] hover:bg-white/85"}`}>
            <span className="sm:hidden">Start free</span><span className="hidden sm:inline">Create account</span>
          </a>
          <button ref={menuButton} type="button" aria-expanded={open} aria-controls="landing-menu" onClick={() => setOpen((v) => !v)}
            className={`grid h-11 w-11 place-items-center rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4ade80] xl:hidden ${solid ? "text-[#0a0a0b] hover:bg-[#f4f4f5]" : "text-white hover:bg-white/10"}`}>
            {open ? <X aria-hidden="true" className="h-5 w-5" /> : <Menu aria-hidden="true" className="h-5 w-5" />}
            <span className="sr-only">{open ? "Close menu" : "Open menu"}</span>
          </button>
        </div>
      </div>
      {open && (
        <nav id="landing-menu" aria-label="Menu" className="max-h-[calc(100dvh-4rem)] overflow-y-auto overscroll-contain border-t border-[#ececf0] bg-white px-4 pb-5 pt-2 shadow-xl xl:hidden">
          <div className="mx-auto mb-3 grid max-w-7xl grid-cols-2 gap-2 border-b border-[#ececf0] pb-3 pt-1 sm:grid-cols-3">
            <a href={startHref} onClick={closeAll} className={`col-span-2 inline-flex min-h-11 items-center justify-center rounded-lg bg-[#0a0a0b] px-3 py-3 text-sm font-bold text-white sm:col-span-1 ${focus}`}>Create customer account</a>
            <a href={signInHref} onClick={closeAll} className={`${accountButton} bg-white text-[#222827]`}>Customer sign in</a>
            <a href={partnerHref} onClick={closeAll} className={`${accountButton} bg-white text-[#222827]`}>Partner portal</a>
          </div>
          <ul className="mx-auto max-w-7xl">
            {links.map((item) => (
              <li key={item.href}>
                {item.groups ? <details name="landing-mobile-navigation" className="group border-b border-[#ececf0] py-1">
                  <summary aria-controls={`mobile-${item.label.toLowerCase()}`} className={`flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-3 py-3 text-sm font-bold text-[#17171f] [&::-webkit-details-marker]:hidden ${focus}`}>{item.label}<ChevronDown size={16} aria-hidden="true" className="transition-transform group-open:rotate-180 motion-reduce:transition-none" /></summary>
                  <div id={`mobile-${item.label.toLowerCase()}`} role="region" aria-label={`${item.label} pages`} className="pb-4 pt-2"><NavigationGroups item={item} close={closeAll} mobile /></div>
                </details> : <a href={item.href} onClick={closeAll} className={`block rounded-lg px-3 py-3 text-sm font-semibold text-[#3f3f46] hover:bg-[#f4f4f5] ${focus}`}>{item.label}</a>}
              </li>
            ))}
          </ul>
        </nav>
      )}
    </header>
  );
}
