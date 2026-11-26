"use client";

// Landing header (v3): clear over the black hero, white once the page scrolls.
// On phones the links fold into a menu.

import Image from "next/image";
import Link from "next/link";
import { Menu, X } from "lucide-react";
import { useEffect, useState } from "react";
import styles from "./landing.module.css";

export function LandingHeader({ productName, links, signInHref, startHref }: {
  productName: string;
  links: ReadonlyArray<{ label: string; href: string }>;
  signInHref: string;
  startHref: string;
}) {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const solid = scrolled || open;
  const link = solid ? "text-[#55555f] hover:text-[#0a0a0b]" : "text-white/70 hover:text-white";

  return (
    <header data-solid={solid} className={`${styles.header} fixed inset-x-0 top-0 z-40 border-b border-transparent`}>
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-9">
          <Link href="/" className="flex shrink-0 items-center gap-2 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#4ade80]">
            <Image src="/brand/nexadly-mark.png" width={30} height={30} alt="" priority />
            <span className={`text-base font-extrabold tracking-tight ${solid ? "text-[#0a0a0b]" : "text-white"}`}>{productName}</span>
          </Link>
          <nav aria-label="Main" className="hidden md:block">
            <ul className="flex items-center gap-7">
              {links.map((item) => (
                <li key={item.href}>
                  <a href={item.href} className={`text-sm font-medium transition-colors ${link}`}>{item.label}</a>
                </li>
              ))}
            </ul>
          </nav>
        </div>
        <div className="flex items-center gap-1.5 sm:gap-3">
          <a href={signInHref} className={`hidden px-2 text-sm font-semibold transition-colors sm:inline ${link}`}>Sign in</a>
          <a href={startHref} className={`${styles.pill} ${solid ? "bg-[#0a0a0b] text-white hover:bg-[#2a2a30]" : "bg-white text-[#0a0a0b] hover:bg-white/85"}`}>
            Get started
          </a>
          <button type="button" aria-expanded={open} aria-controls="landing-menu" onClick={() => setOpen((v) => !v)}
            className={`grid h-10 w-10 place-items-center rounded-lg md:hidden ${solid ? "text-[#0a0a0b] hover:bg-[#f4f4f5]" : "text-white hover:bg-white/10"}`}>
            {open ? <X aria-hidden="true" className="h-5 w-5" /> : <Menu aria-hidden="true" className="h-5 w-5" />}
            <span className="sr-only">{open ? "Close menu" : "Open menu"}</span>
          </button>
        </div>
      </div>
      {open && (
        <nav id="landing-menu" aria-label="Menu" className="border-t border-[#ececf0] bg-white px-4 pb-4 pt-2 md:hidden">
          <ul>
            {links.map((item) => (
              <li key={item.href}>
                <a href={item.href} onClick={() => setOpen(false)} className="block rounded-lg px-3 py-3 text-sm font-semibold text-[#3f3f46] hover:bg-[#f4f4f5]">{item.label}</a>
              </li>
            ))}
            <li><a href={signInHref} className="block rounded-lg px-3 py-3 text-sm font-semibold text-[#3f3f46] hover:bg-[#f4f4f5]">Sign in</a></li>
          </ul>
        </nav>
      )}
    </header>
  );
}
