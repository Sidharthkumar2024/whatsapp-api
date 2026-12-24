import { PageLoadingIndicator } from "@/components/PageLoadingIndicator";
import { RouteLoading } from "@/components/RouteLoading";

/** Prefetchable route fallback; does not fetch or expose account data. */
export default function Loading() {
  return (
    <RouteLoading><div data-route-loading aria-busy="true" aria-label="Loading page" className="min-h-dvh bg-[var(--nx-canvas)] px-4 py-6 text-[var(--nx-text)] sm:px-6">
      <div className="mx-auto max-w-7xl space-y-5">
        <PageLoadingIndicator />
        <div aria-hidden="true" className="space-y-5">
          <div className="h-7 w-48 rounded-lg bg-[var(--nx-border)]" />
          <div className="grid gap-3 sm:grid-cols-3">
            {[0, 1, 2].map((item) => <div key={item} className="h-24 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)]" />)}
          </div>
          <div className="h-72 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)]" />
        </div>
      </div>
    </div></RouteLoading>
  );
}
