"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, AlertCircle, X } from "lucide-react";
import { onConnected, onSaveSignal, saveResultFor } from "../lib/saveSignal";

/** A write counts as the result of a button press only when it starts this soon after it. */
const PRESS_WINDOW_MS = 1500;
/** Some buttons send several writes in a row. Wait for the last before confirming. */
const SETTLE_MS = 350;
const SUCCESS_MS = 4500;
const FAILURE_MS = 8000;

interface Card { id: number; tone: "success" | "error"; text: string }

function pressedLabel(target: EventTarget | null): string | null {
  if (!(target instanceof Element)) return null;
  const control = target.closest<HTMLElement>("button, [role='button'], [role='switch'], [role='menuitem'], input[type='submit']");
  if (!control) return null;
  if (control.getAttribute("role") === "switch") return "Save";
  const visible = control instanceof HTMLInputElement ? control.value : control.innerText;
  return visible?.trim() || control.getAttribute("aria-label");
}

export function SaveToast() {
  const [card, setCard] = useState<Card | null>(null);

  useEffect(() => {
    let press: { text: string; at: number } | null = null;
    let active: { text: string; pending: number; failure: string | null } | null = null;
    let settle: number | undefined;
    let nextId = 0;

    const onPress = (event: Event) => {
      const label = event instanceof SubmitEvent ? pressedLabel(event.submitter) : pressedLabel(event.target);
      if (!label) return;
      const text = saveResultFor(label);
      press = text ? { text, at: Date.now() } : null;
    };

    const stop = onSaveSignal((signal) => {
      if (signal.phase === "start") {
        if (active) active.pending += 1;
        else if (press && Date.now() - press.at < PRESS_WINDOW_MS) active = { text: press.text, pending: 1, failure: null };
        press = null;
        window.clearTimeout(settle);
        return;
      }
      if (!active) return;
      active.pending -= 1;
      if (signal.phase === "failed") active.failure = signal.message;
      if (active.pending > 0) return;
      window.clearTimeout(settle);
      settle = window.setTimeout(() => {
        if (!active || active.pending > 0) return;
        nextId += 1;
        setCard(active.failure
          ? { id: nextId, tone: "error", text: active.failure }
          : { id: nextId, tone: "success", text: active.text });
        active = null;
      }, SETTLE_MS);
    });

    // The connected popup already says it worked; do not show a second message.
    const stopConnected = onConnected(() => { window.clearTimeout(settle); active = null; setCard(null); });

    document.addEventListener("click", onPress, true);
    document.addEventListener("submit", onPress, true);
    return () => {
      stop();
      stopConnected();
      window.clearTimeout(settle);
      document.removeEventListener("click", onPress, true);
      document.removeEventListener("submit", onPress, true);
    };
  }, []);

  useEffect(() => {
    if (!card) return;
    const timer = window.setTimeout(() => setCard(null), card.tone === "success" ? SUCCESS_MS : FAILURE_MS);
    return () => window.clearTimeout(timer);
  }, [card]);

  return (
    <div aria-live="polite" data-save-toast className="pointer-events-none fixed inset-x-4 top-4 z-[1100] flex justify-center sm:left-auto sm:right-6 sm:top-6 sm:justify-end">
      {card && (
        <div
          key={card.id}
          data-tone={card.tone}
          className={`nx-save-card pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-xl border p-4 text-sm shadow-xl ${card.tone === "success"
            ? "border-emerald-300 bg-white text-slate-900 dark:border-emerald-700 dark:bg-slate-900 dark:text-white"
            : "border-red-300 bg-white text-slate-900 dark:border-red-700 dark:bg-slate-900 dark:text-white"}`}
        >
          {card.tone === "success"
            ? <CheckCircle2 aria-hidden="true" className="mt-px size-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            : <AlertCircle aria-hidden="true" className="mt-px size-5 shrink-0 text-red-600 dark:text-red-400" />}
          <p className="min-w-0 flex-1 break-words font-medium leading-5">{card.text}</p>
          <button type="button" aria-label="Close message" onClick={() => setCard(null)} className="-m-2 grid size-9 shrink-0 place-items-center rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white">
            <X aria-hidden="true" className="size-4" />
          </button>
        </div>
      )}
    </div>
  );
}
