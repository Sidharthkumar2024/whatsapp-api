import { Loader2 } from "lucide-react";

/** A compact route status that stays readable without animation. */
export function PageLoadingIndicator({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <span role="status" aria-live="polite" aria-atomic="true" className={`inline-flex shrink-0 items-center justify-center ${className}`}>
      <Loader2 aria-hidden="true" className="h-full w-full motion-safe:animate-spin" />
      <span className="sr-only">Opening page…</span>
    </span>
  );
}
