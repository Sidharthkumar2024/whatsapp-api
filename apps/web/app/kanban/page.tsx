"use client";

// Kanban board — conversations laid out in label columns. Drag a chat card to
// another column to move it across labels (reuses the conversation label API).

import { useEffect, useState } from "react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";

const UNLABELED = "__unlabeled__";

interface Card {
  id: string;
  contactName: string;
  agentName: string | null;
  lastMessageAt: string | null;
  labels: string[];
}
interface Column {
  id: string;
  name: string;
  color: string;
  conversations: Card[];
}

function when(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export default function KanbanPage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD", "AGENT"],
  });
  const [columns, setColumns] = useState<Column[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ id: string; from: string } | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);

  async function refresh() {
    try {
      setErr(null);
      setColumns(await api.get<Column[]>("/api/v1/kanban/board"));
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load the board.");
    }
  }
  useEffect(() => {
    if (user) void refresh();
  }, [user]);

  async function move(id: string, from: string, to: string) {
    if (from === to) return;
    // optimistic: relocate the card locally
    setColumns((cols) => {
      const card = cols.flatMap((c) => c.conversations).find((x) => x.id === id);
      if (!card) return cols;
      return cols.map((c) => {
        if (c.id === from) return { ...c, conversations: c.conversations.filter((x) => x.id !== id) };
        if (c.id === to) return { ...c, conversations: [card, ...c.conversations.filter((x) => x.id !== id)] };
        return c;
      });
    });
    try {
      if (from !== UNLABELED) {
        await api.delete(`/api/v1/conversations/${id}/labels/${encodeURIComponent(from)}`);
      }
      if (to !== UNLABELED) {
        await api.post(`/api/v1/conversations/${id}/labels`, { label: to });
      }
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Move failed; refreshing.");
      await refresh();
    }
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-4">
        <h1 className="text-2xl font-semibold text-slate-950">Chats by label</h1>
        <p className="text-sm text-slate-500">
          Organize conversations by label. Dragging a chat changes its label; sales deals and their stages remain in Sales pipeline.
        </p>
      </header>

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</div>
      )}

      <div className="flex gap-4 overflow-x-auto pb-4">
        {columns.map((col) => (
          <div
            key={col.id}
            onDragOver={(e) => {
              e.preventDefault();
              if (dropTarget !== col.id) setDropTarget(col.id);
            }}
            onDragLeave={() => setDropTarget((t) => (t === col.id ? null : t))}
            onDrop={() => {
              if (drag) void move(drag.id, drag.from, col.id);
              setDrag(null);
              setDropTarget(null);
            }}
            className={`flex w-72 shrink-0 flex-col rounded-lg border bg-slate-50 ${
              dropTarget === col.id ? "border-emerald-400 ring-2 ring-emerald-200" : "border-slate-200"
            }`}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2">
              <div className="flex items-center gap-2">
                <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: col.color }} />
                <span className="text-sm font-medium text-slate-800">{col.name}</span>
              </div>
              <span className="rounded-full bg-slate-200 px-2 py-0.5 text-xs text-slate-600">
                {col.conversations.length}
              </span>
            </div>
            <div className="flex-1 space-y-2 p-2">
              {col.conversations.map((card) => (
                <div
                  key={card.id}
                  draggable
                  onDragStart={() => setDrag({ id: card.id, from: col.id })}
                  onDragEnd={() => {
                    setDrag(null);
                    setDropTarget(null);
                  }}
                  className="cursor-grab rounded-md border border-slate-200 bg-white p-3 shadow-sm hover:border-slate-300 active:cursor-grabbing"
                >
                  <div className="flex items-center justify-between">
                    <p className="truncate text-sm font-medium text-slate-900">{card.contactName}</p>
                    <span className="ml-2 shrink-0 text-[11px] text-slate-400">{when(card.lastMessageAt)}</span>
                  </div>
                  {card.agentName && (
                    <p className="mt-1 text-xs text-slate-500">Assigned to {card.agentName}</p>
                  )}
                  {card.labels.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {card.labels.map((l) => (
                        <span key={l} className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
                          {l}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              {col.conversations.length === 0 && (
                <div className="rounded-md border border-dashed border-slate-200 py-6 text-center text-xs text-slate-400">
                  Drop here
                </div>
              )}
            </div>
          </div>
        ))}
        {columns.length === 0 && (
          <div className="rounded-lg border border-dashed border-slate-200 bg-white p-8 text-sm text-slate-400">
            No labels yet — create labels to build your board columns.
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
