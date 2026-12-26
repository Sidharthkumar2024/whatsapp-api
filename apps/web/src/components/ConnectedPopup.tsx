"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { onConnected, type ConnectedAccount } from "../lib/saveSignal";

/** One popup for every account a person connects, on every page. */
export function ConnectedPopup() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [account, setAccount] = useState<ConnectedAccount | null>(null);

  useEffect(() => onConnected(setAccount, true), []);
  useEffect(() => {
    if (account && !dialog.current?.open) dialog.current?.showModal();
  }, [account]);

  if (!account) return null;
  return (
    <dialog
      ref={dialog}
      data-connected-popup
      aria-labelledby="connected-popup-title"
      aria-describedby={account.detail ? "connected-popup-detail" : undefined}
      onClose={() => setAccount(null)}
      className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-[var(--nx-border)] bg-white p-6 text-center text-slate-900 shadow-2xl backdrop:bg-black/50 dark:bg-slate-900 dark:text-white"
    >
      <CheckCircle2 aria-hidden="true" className="mx-auto size-12 text-emerald-600 dark:text-emerald-400" />
      <h2 id="connected-popup-title" className="mt-4 break-words text-lg font-semibold leading-7">{account.name} connected successfully</h2>
      {account.detail && <p id="connected-popup-detail" className="mt-2 break-words text-sm leading-6 text-slate-600 dark:text-slate-300">{account.detail}</p>}
      <button type="button" autoFocus onClick={() => dialog.current?.close()} className="nx-workspace-button nx-workspace-button-primary mt-5 min-h-11 w-full justify-center px-4">Done</button>
    </dialog>
  );
}
