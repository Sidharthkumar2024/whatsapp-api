"use client";

// Call-flow (IVR) editor — edit each node's prompt/message, menu options and
// routing, then save. The server re-validates the graph (callFlowGraphCore) so a
// saved flow is always runnable.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useAuth } from "../../../../src/hooks/useAuth";
import { DashboardShell } from "../../../../src/components/DashboardShell";
import { api, ApiClientError } from "../../../../src/lib/api";

interface MenuOption {
  digit: string;
  to: string;
}
interface CallNode {
  id: string;
  type: string;
  isEntry?: boolean;
  config?: Record<string, unknown>;
  next?: string;
  options?: MenuOption[];
}
interface FlowDetail {
  id: string;
  name: string;
  isActive: boolean;
  nodes: CallNode[];
}

const TYPE_LABELS: Record<string, string> = {
  GREETING: "Greeting",
  MENU: "Menu",
  FORWARD: "Forward",
  VOICEMAIL: "Voicemail",
  ASSISTANT: "AI assistant",
  HANGUP: "Hang up",
};

export default function CallFlowEditorPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id ?? "";
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const [name, setName] = useState("");
  const [nodes, setNodes] = useState<CallNode[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setErr(null);
      const f = await api.get<FlowDetail>(`/api/v1/calling/flows/${id}`);
      setName(f.name);
      setNodes(f.nodes);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load the call flow.");
    }
  }, [id]);
  useEffect(() => {
    if (user) void load();
  }, [user, load]);

  function setConfig(nodeId: string, key: string, value: string) {
    setNodes((prev) =>
      prev.map((n) =>
        n.id === nodeId ? { ...n, config: { ...(n.config ?? {}), [key]: value } } : n,
      ),
    );
  }
  function setOption(nodeId: string, idx: number, patch: Partial<MenuOption>) {
    setNodes((prev) =>
      prev.map((n) =>
        n.id === nodeId
          ? { ...n, options: (n.options ?? []).map((o, i) => (i === idx ? { ...o, ...patch } : o)) }
          : n,
      ),
    );
  }

  async function save() {
    setBusy(true);
    setErr(null);
    setNotice(null);
    try {
      await api.patch(`/api/v1/calling/flows/${id}`, { name: name.trim(), nodes });
      setNotice("Saved.");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to save — check the routing targets.");
    } finally {
      setBusy(false);
    }
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;

  const cfg = (n: CallNode, k: string) =>
    typeof n.config?.[k] === "string" ? (n.config[k] as string) : "";

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-4">
        <p className="text-sm text-slate-500">
          <Link href="/calling" className="text-emerald-700 underline">
            ← Back to calling
          </Link>
        </p>
        <h1 className="mt-1 text-2xl font-semibold text-slate-950">Edit call flow</h1>
      </header>

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</div>
      )}
      {notice && (
        <div className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">
          {notice}
        </div>
      )}

      <label className="mb-4 block text-sm font-medium text-slate-700">
        Flow name
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="mt-1 block w-full max-w-md rounded-md border border-slate-300 px-3 py-2 text-sm"
        />
      </label>

      <div className="space-y-3">
        {nodes.map((n) => (
          <div key={n.id} className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="mb-2 flex items-center gap-2">
              <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                {TYPE_LABELS[n.type] ?? n.type}
              </span>
              {n.isEntry && (
                <span className="rounded bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700">entry</span>
              )}
              <span className="font-mono text-xs text-slate-400">{n.id}</span>
            </div>

            {(n.type === "GREETING") && (
              <textarea
                value={cfg(n, "text")}
                onChange={(e) => setConfig(n.id, "text", e.target.value)}
                rows={2}
                placeholder="Spoken greeting"
                className="block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            )}
            {n.type === "VOICEMAIL" && (
              <input
                value={cfg(n, "prompt")}
                onChange={(e) => setConfig(n.id, "prompt", e.target.value)}
                placeholder="Voicemail prompt"
                className="block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            )}
            {n.type === "FORWARD" && (
              <input
                value={cfg(n, "to")}
                onChange={(e) => setConfig(n.id, "to", e.target.value)}
                placeholder="Forward to (agent / number)"
                className="block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            )}
            {n.type === "ASSISTANT" && (
              <input
                value={cfg(n, "assistantId")}
                onChange={(e) => setConfig(n.id, "assistantId", e.target.value)}
                placeholder="Call assistant id"
                className="block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            )}
            {n.type === "MENU" && (
              <div className="space-y-2">
                <input
                  value={cfg(n, "prompt")}
                  onChange={(e) => setConfig(n.id, "prompt", e.target.value)}
                  placeholder="Menu prompt (e.g. Press 1 for sales…)"
                  className="block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
                <p className="text-xs font-medium uppercase tracking-wide text-slate-400">Options</p>
                {(n.options ?? []).map((o, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <input
                      value={o.digit}
                      onChange={(e) => setOption(n.id, i, { digit: e.target.value })}
                      className="w-16 rounded-md border border-slate-300 px-2 py-1 text-sm"
                      placeholder="key"
                    />
                    <span className="text-xs text-slate-400">→</span>
                    <select
                      value={o.to}
                      onChange={(e) => setOption(n.id, i, { to: e.target.value })}
                      className="flex-1 rounded-md border border-slate-300 px-2 py-1 text-sm"
                    >
                      {nodes
                        .filter((t) => t.id !== n.id)
                        .map((t) => (
                          <option key={t.id} value={t.id}>
                            {TYPE_LABELS[t.type] ?? t.type} ({t.id})
                          </option>
                        ))}
                    </select>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="mt-4">
        <button
          onClick={save}
          disabled={busy}
          className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
        >
          Save flow
        </button>
      </div>
    </DashboardShell>
  );
}
