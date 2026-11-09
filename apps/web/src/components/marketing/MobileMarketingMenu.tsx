"use client";

import type { ReactNode } from "react";

export function MobileMarketingMenu({ children }: { children: ReactNode }) {
  return (
    <details
      className="group relative lg:hidden"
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
