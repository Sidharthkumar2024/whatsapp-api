"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

export function MarketingMenu({ children, className }: { children: ReactNode; className: string }) {
  const disclosure = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const menu = disclosure.current;
    if (!open || !menu) return;

    function closeOutside(event: Event) {
      if (menu && event.target instanceof Node && !menu.contains(event.target)) menu.open = false;
    }

    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
    };
  }, [open]);

  return (
    <details
      ref={disclosure}
      name="marketing-navigation"
      className={className}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !event.currentTarget.open) return;
        event.preventDefault();
        event.currentTarget.open = false;
        event.currentTarget.querySelector("summary")?.focus();
      }}
      onClick={(event) => {
        if (event.target instanceof Element && event.target.closest("a")) {
          event.currentTarget.open = false;
        }
      }}
    >
      {children}
    </details>
  );
}
