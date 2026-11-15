import { useRef, useState } from "react";
import { History } from "lucide-react";
import { api } from "../lib/api";
import type { FlowDefinition } from "./FlowEditor";

export interface VersionContent {
  definition: FlowDefinition | null;
  trigger: string;
  triggerKeywords: string[];
  timeoutMinutes: number;
  fallbackMessage: string | null;
}

interface Version {
  version: number;
  kind: "BASELINE" | "PUBLISH" | "UPDATE" | "ROLLBACK";
  note: string | null;
  authorName: string | null;
  sourceVersion: number | null;
  createdAt: string;
}

interface VersionPage {
  items: Version[];
  before: number | null;
}

const kindLabel = { BASELINE: "Existing configuration", PUBLISH: "Published", UPDATE: "Direct update", ROLLBACK: "Rollback" };

function comparable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(comparable).join(",")}]`;
  if (typeof value !== "object" || value === null) return JSON.stringify(value) ?? "undefined";
  return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b))
    .map(([key, entry]) => `${JSON.stringify(key)}:${comparable(entry)}`).join(",")}}`;
}

function differences(base: VersionContent, current: VersionContent) {
  const before = new Map((base.definition?.nodes ?? []).map((node) => [node.id, node]));
  const after = new Map((current.definition?.nodes ?? []).map((node) => [node.id, node]));
  const compareNode = (node: NonNullable<VersionContent["definition"]>["nodes"][number]) => {
    const config = Object.fromEntries(Object.entries(node.config).filter(([key]) => key !== "_editor"));
    return comparable({ ...node, config });
  };
  const changes = [...after.values()].flatMap((node) => {
    const older = before.get(node.id);
    if (!older) return [`Added step ${node.id} (${node.type})`];
    return compareNode(node) !== compareNode(older) ? [`Changed step ${node.id} (${node.type})`] : [];
  });
  for (const node of before.values()) {
    if (!after.has(node.id)) changes.push(`Removed step ${node.id} (${node.type})`);
  }
  const connections = (content: VersionContent) => new Set((content.definition?.edges ?? []).map(({ from, to, label }) => `${from} → ${to}${label ? ` (${label})` : ""}`));
  const olderConnections = connections(base);
  const draftConnections = connections(current);
  for (const edge of draftConnections) if (!olderConnections.has(edge)) changes.push(`Added connection ${edge}`);
  for (const edge of olderConnections) if (!draftConnections.has(edge)) changes.push(`Removed connection ${edge}`);
  if (base.trigger !== current.trigger || comparable(base.triggerKeywords) !== comparable(current.triggerKeywords)) changes.push("Changed trigger settings");
  if (base.timeoutMinutes !== current.timeoutMinutes) changes.push("Changed session timeout");
  if ((base.fallbackMessage ?? "") !== (current.fallbackMessage ?? "")) changes.push("Changed fallback message");
  return changes;
}

export function FlowVersionsPanel({ flowId, runtimeVersion, isPublished, isActive, draftPending, getDraft, onApply }: {
  flowId: string;
  runtimeVersion?: number | null;
  isPublished: boolean;
  isActive: boolean;
  draftPending: boolean;
  getDraft: () => VersionContent;
  onApply: (version: number, action: "load" | "rollback") => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const request = useRef(false);
  const [versions, setVersions] = useState<Version[]>([]);
  const [before, setBefore] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [comparison, setComparison] = useState<{ version: number; changes: string[] } | null>(null);

  async function run(action: () => Promise<void>) {
    if (request.current) return;
    request.current = true;
    setBusy(true);
    setError(null);
    try { await action(); }
    catch (err) { setError(err instanceof Error ? err.message : "Unable to load chatbot versions."); }
    finally { request.current = false; setBusy(false); }
  }

  async function load(cursor?: number) {
    const result = await api.get<VersionPage>(`/api/v1/flows/${flowId}/versions${cursor ? `?before=${cursor}` : ""}`);
    setVersions((previous) => cursor ? [...previous, ...result.items] : result.items);
    setBefore(result.before);
  }

  function open() {
    setVersions([]);
    setBefore(null);
    setComparison(null);
    dialog.current?.showModal();
    void run(() => load());
  }

  function apply(version: number, action: "load" | "rollback") {
    const message = action === "load"
      ? `Replace the saved draft with version ${version}?`
      : `Restore version ${version} for future runs and replace the saved draft?`;
    if (draftPending || !window.confirm(message)) return;
    void run(async () => {
      await onApply(version, action);
      dialog.current?.close();
    });
  }

  return (
    <>
      <button type="button" onClick={open} className="nx-workspace-button">
        <History aria-hidden="true" className="h-4 w-4" /> Versions
      </button>
      <dialog ref={dialog} aria-labelledby="chatbot-versions-title" onCancel={(event) => { if (busy) event.preventDefault(); }}
        className="m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-3xl overflow-y-auto rounded-xl bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-950/40">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="chatbot-versions-title" className="text-base font-semibold">Chatbot versions</h2>
            <p className="mt-1 text-sm text-slate-600">New runs use the published version. Conversations already in progress keep their starting version.</p>
          </div>
          <button type="button" disabled={busy} onClick={() => dialog.current?.close()} className="nx-workspace-button">Close</button>
        </div>
        {error && <p role="alert" className="my-3 rounded-md bg-red-50 p-2 text-sm text-red-800">{error}</p>}
        {busy && <p role="status" className="my-3 text-sm text-slate-600">Working…</p>}
        {!busy && versions.length === 0 && !error && <p className="my-3 text-sm text-slate-600">No versions yet. Publish the draft to create the first version.</p>}
        {error && versions.length === 0 && <button type="button" disabled={busy} onClick={() => void run(() => load())} className="nx-workspace-button mt-3">Retry</button>}
        {draftPending && <p className="my-3 text-sm text-amber-800">Save current edits before loading or restoring a version.</p>}
        <ul className="mt-3 divide-y divide-slate-200">
          {versions.map((row) => (
            <li key={row.version} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>
                <p className="text-sm font-semibold">
                  Version {row.version}
                  {isPublished && row.version === runtimeVersion && <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-xs text-emerald-800">{isActive ? "Live" : "Paused"}</span>}
                </p>
                <p className="text-xs text-slate-600">{kindLabel[row.kind]}{row.sourceVersion !== null ? ` from version ${row.sourceVersion}` : ""} · {new Date(row.createdAt).toLocaleString()}{row.authorName ? ` · ${row.authorName}` : ""}</p>
                {row.note && <p className="mt-1 break-words text-sm text-slate-700">{row.note}</p>}
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy} onClick={() => void run(async () => {
                  const selected = await api.get<VersionContent>(`/api/v1/flows/${flowId}/versions/${row.version}`);
                  setComparison({ version: row.version, changes: differences(selected, getDraft()) });
                })} aria-label={`Compare version ${row.version}`} className="nx-workspace-button">Compare</button>
                <button type="button" disabled={busy || draftPending} onClick={() => apply(row.version, "load")}
                  aria-label={`Load version ${row.version} as draft`} className="nx-workspace-button">Load as draft</button>
                <button type="button" disabled={busy || draftPending || (isPublished && row.version === runtimeVersion)}
                  onClick={() => apply(row.version, "rollback")} aria-label={`Roll back to version ${row.version}`} className="nx-workspace-button">Roll back</button>
              </div>
            </li>
          ))}
        </ul>
        {before !== null && <button type="button" disabled={busy} onClick={() => void run(() => load(before))} className="nx-workspace-button my-2">Older versions</button>}
        {comparison && (
          <section aria-label="Version comparison" className="mt-3 rounded-lg border border-slate-200 p-3">
            <h3 className="text-sm font-semibold">Changes in the current draft compared with version {comparison.version}</h3>
            {comparison.changes.length ? <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700">
              {comparison.changes.map((change) => <li key={change}>{change}</li>)}
            </ul> : <p className="mt-2 text-sm text-slate-600">No step, connection, or trigger changes.</p>}
          </section>
        )}
      </dialog>
    </>
  );
}
