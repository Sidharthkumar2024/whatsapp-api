"use client";

// FAQ list (landing v3): one answer open at a time, opening and closing smoothly.

import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import styles from "./landing.module.css";

export function Faq({ items }: { items: ReadonlyArray<{ q: string; a: string }> }) {
  const [open, setOpen] = useState<number | null>(0);
  const base = useId();
  return (
    <div className="divide-y divide-[#ececf0] rounded-[22px] border border-[#ececf0] bg-white">
      {items.map(({ q, a }, i) => {
        const isOpen = open === i;
        const panel = `${base}-panel-${i}`;
        return (
          <div key={q} className="px-5 sm:px-6">
            <h3>
              <button type="button" aria-expanded={isOpen} aria-controls={panel} onClick={() => setOpen(isOpen ? null : i)}
                className="flex min-h-14 w-full items-center justify-between gap-4 py-4 text-start text-[15px] font-bold text-[#0a0a0b] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4ade80]">
                {q}
                <ChevronDown aria-hidden="true" className={`h-4 w-4 shrink-0 text-[#8b8b94] transition-transform duration-300 ${isOpen ? "rotate-180" : ""}`} />
              </button>
            </h3>
            <div id={panel} role="region" aria-label={q} className={styles.collapse} data-open={isOpen}>
              <div><p className="pb-5 text-sm leading-6 text-[#55555f]">{a}</p></div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
