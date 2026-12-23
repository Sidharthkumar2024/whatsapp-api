"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";

/** Copies text and says what happened, including when the browser refuses. */
export function CopyButton({ text, label = "Copy", className = "nx-workspace-button min-h-8 rounded-xl px-3 text-xs", icon }: {
  text: string;
  label?: string;
  className?: string;
  icon?: ReactNode;
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    let next: "copied" | "failed" = "copied";
    try { await navigator.clipboard.writeText(text); } catch { next = "failed"; }
    setState(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), next === "copied" ? 2000 : 5000);
  }

  return (
    <button type="button" onClick={() => void copy()} className={className}>
      {icon}
      <span aria-live="polite">
        {state === "copied" ? "Copied" : state === "failed" ? "Select and copy it" : label}
      </span>
    </button>
  );
}
