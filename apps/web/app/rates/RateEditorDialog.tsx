import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

export function RateEditorDialog({ title, saving, onClose, children }: {
  title: string;
  saving: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  const close = () => {
    if (saving) return;
    dialog.current?.close();
    onClose();
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); close(); }}
      className="m-auto max-h-[calc(100dvh_-_2rem)] w-[calc(100%_-_2rem)] max-w-3xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-0 text-slate-950 shadow-xl backdrop:bg-slate-950/50"
    >
      <div className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 py-3 sm:px-6">
        <h2 id={titleId} className="text-lg font-semibold">{title}</h2>
        <button type="button" disabled={saving} onClick={close} aria-label="Close rate editor"
          className="grid size-11 place-items-center rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-50">
          <X aria-hidden="true" className="size-5" />
        </button>
      </div>
      {children}
    </dialog>
  );
}
