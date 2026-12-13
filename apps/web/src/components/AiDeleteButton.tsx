"use client";

import { useId, useRef } from "react";
import { Trash2 } from "lucide-react";

export function AiDeleteButton({ name, disabled, onDelete }: {
  name: string;
  disabled?: boolean;
  onDelete: () => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  return <>
    <button type="button" disabled={disabled} aria-haspopup="dialog"
      onClick={() => dialog.current?.showModal()}
      className="nx-workspace-button nx-button-danger nx-action-danger rounded-lg px-3">
      <Trash2 size={15} aria-hidden="true" /> Delete
    </button>
    <dialog ref={dialog} aria-labelledby={titleId}
      className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 text-[var(--nx-text)] shadow-xl backdrop:bg-slate-950/55">
      <h2 id={titleId} className="text-lg font-semibold">Delete {name}?</h2>
      <p className="mt-2 text-sm text-[var(--nx-muted)]">This action is permanent.</p>
      <div className="mt-5 flex justify-end gap-2">
        <button autoFocus type="button" className="nx-workspace-button nx-action-neutral nx-semantic-close rounded-lg"
          onClick={() => dialog.current?.close()}>Cancel</button>
        <button type="button" disabled={disabled} className="nx-workspace-button nx-button-danger nx-action-danger rounded-lg"
          onClick={() => { dialog.current?.close(); void onDelete(); }}>
          <Trash2 size={15} aria-hidden="true" /> Confirm delete
        </button>
      </div>
    </dialog>
  </>;
}
