import type { ReactNode } from "react";
import { MessageCircle } from "lucide-react";

export function TemplatePhoneFrame({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto max-w-[17rem] overflow-hidden rounded-[2.25rem] border-[6px] border-[#263731] bg-[#e9efe7] shadow-md [[data-portal-appearance=dark]_&]:bg-[#14221c]">
      <div className="border-b border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 pb-2.5 pt-2">
        <div aria-hidden="true" className="mx-auto h-3 w-16 rounded-full bg-[#263731]" />
        <div className="mt-2 flex items-center gap-2 text-xs font-semibold text-[var(--nx-text)]">
          <span className="grid size-7 place-items-center rounded-full bg-[var(--nx-live-soft)] text-[var(--ag-green-strong)]"><MessageCircle aria-hidden="true" size={15} /></span>
          WhatsApp Business
        </div>
      </div>
      <div className="min-h-56 px-3 py-4 sm:min-h-[22rem]">{children}</div>
      <div aria-hidden="true" className="mx-auto mb-2 h-1 w-16 rounded-full bg-[#263731] [[data-portal-appearance=dark]_&]:bg-slate-500" />
    </div>
  );
}
