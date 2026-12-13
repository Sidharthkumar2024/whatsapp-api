import type { ReactNode } from "react";
import { AlertTriangle } from "lucide-react";

/** A confirmed setup problem. Unknown or loading states use neutral status text. */
export function ActionRequiredNotice({ title, children, className = "" }: {
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div role="alert" className={`nx-status-danger flex min-w-0 items-start gap-3 rounded-xl border p-4 ${className}`}>
      <AlertTriangle aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
      <div className="min-w-0">
        <p className="text-sm font-bold">{title}</p>
        <div className="mt-1 text-sm leading-6">{children}</div>
      </div>
    </div>
  );
}
