import type { KeyboardEvent } from "react";

/** Spread on a pop-up's backdrop so it is announced, takes focus and closes with Escape. */
export function modalProps(label: string, close: () => void) {
  return {
    role: "dialog",
    "aria-modal": true,
    "aria-label": label,
    tabIndex: -1,
    ref: (element: HTMLDivElement | null) => {
      if (element && !element.contains(document.activeElement)) element.focus();
    },
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      close();
    },
  } as const;
}
