"use client";

import { useEffect } from "react";

export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-[var(--nx-canvas)] px-6 py-16 text-center text-[var(--nx-text)]">
      <div role="alert" className="max-w-md">
        <h1 className="text-2xl font-semibold tracking-tight">This page stopped working</h1>
        <p className="mt-3 text-base leading-7 text-[var(--nx-muted)]">Try again. If it keeps happening, tell support what you were doing{error.digest ? ` and share code ${error.digest}` : ""}.</p>
      </div>
      <div className="flex flex-wrap justify-center gap-3">
        <button type="button" onClick={reset} className="nx-workspace-button nx-workspace-button-primary max-sm:min-h-11">Try again</button>
        {/* A full load clears whatever state caused the failure. */}
        <button type="button" onClick={() => window.location.assign("/dashboard")} className="nx-workspace-button max-sm:min-h-11">Open my workspace</button>
      </div>
    </main>
  );
}
