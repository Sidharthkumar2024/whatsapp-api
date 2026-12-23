import Link from "next/link";

export function CustomerAiSetupNotice({ available, checking, reason, retry, canManage }: {
  available: boolean; checking: boolean; reason: string; retry: () => void; canManage: boolean;
}) {
  return <div role="note" aria-label="AI provider connection" className={`space-y-2 rounded-xl border p-3 text-sm ${available || checking ? "border-[var(--nx-border)] text-[var(--nx-muted)]" : "nx-status-danger"}`}>
    <p role="status">{reason}</p>
    <div className="flex flex-wrap items-center gap-2">
      {canManage ? <Link href="/ai-providers" target="_blank" rel="noopener noreferrer" className="nx-workspace-button min-h-10 px-3">Open AI providers</Link> : <span>Ask your workspace administrator to manage AI provider connections.</span>}
      <button type="button" disabled={checking} onClick={retry} className="nx-workspace-button min-h-10 px-3">{checking ? "Checking AI connection…" : "Recheck AI connection"}</button>
    </div>
  </div>;
}
