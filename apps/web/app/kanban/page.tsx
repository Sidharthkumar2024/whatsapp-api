"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PortalLoading } from "../../src/components/PortalLoading";
import Link from "next/link";
import { ArrowUpRight, Plus, RefreshCw } from "lucide-react";
import { Permissions, RolePermissions, type Permission } from "@nexaflow/shared";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError, browserSessionIsCurrent, captureBrowserSession } from "../../src/lib/api";
import { platformAppHref } from "../../src/lib/platformOrigins";

interface Card {
  id: string;
  contactName: string;
  agentName: string | null;
  lastMessageAt: string | null;
  labels: string[];
}
interface Column {
  id: string;
  labelId: string | null;
  parentId: string | null;
  name: string;
  color: string;
  conversations: Card[];
}
interface LabelGroup { root: Column; children: Column[] }

const endpoint = "/api/v1/kanban/board";
const button = "nx-workspace-button min-h-10";
const unlabeled = "__unlabeled__";

function columnKey(column: Column) {
  return column.labelId ?? unlabeled;
}

export default function KanbanPage() {
  const { user, access, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD", "AGENT"],
  });
  if (loading || !user) return <PortalLoading />;
  const can = (permission: Permission) => RolePermissions[user.role].includes(permission) && (!access || access.permissions.includes(permission));
  const canRead = can(Permissions.CONVERSATION_READ) && features?.crm !== false;
  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-[var(--nx-text)]">Chats by label</h1>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">Apply labels in Inbox or use an Inbox rule to label matching chats.</p>
        </div>
        {canRead && can(Permissions.TEAM_MANAGE) && <div className="flex flex-wrap gap-2">
          <Link href="/settings/labels?new=1" className={button + " nx-workspace-button-primary"}><Plus size={16} aria-hidden="true" /> Add label</Link>
          <Link href="/settings/automation" className={button}>Inbox rules</Link>
        </div>}
      </header>
      {canRead
        ? <Board key={user.tenantId + ":" + user.id} canMove={can(Permissions.CONVERSATION_REPLY)} canManage={can(Permissions.TEAM_MANAGE)}
            inbox={user.role === "AGENT" ? "/agent/inbox" : "/dashboard/inbox"} />
        : <p role="status" className="nx-surface p-5 text-sm text-[var(--nx-muted)]">This board is unavailable for your role or plan.</p>}
    </DashboardShell>
  );
}

function Board({ canMove, canManage, inbox }: { canMove: boolean; canManage: boolean; inbox: string }) {
  const [session] = useState(captureBrowserSession);
  const [columns, setColumns] = useState<Column[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ id: string; from: Column } | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  const moveLock = useRef(false);
  const latest = useRef(0);

  const refresh = useCallback(async (signal?: AbortSignal) => {
    const request = ++latest.current;
    try {
      const data = await api.get<Column[]>(endpoint, { signal });
      if (request === latest.current && !signal?.aborted && browserSessionIsCurrent(session)) setColumns(data);
    } catch (err) {
      if (request === latest.current && !signal?.aborted && browserSessionIsCurrent(session)) {
        setError(err instanceof ApiClientError ? err.message : "Unable to load the board.");
      }
    }
  }, [session]);

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => controller.abort();
  }, [refresh]);

  const labels = columns?.filter(column => column.labelId !== null) ?? [];
  const childrenByParent = new Map<string, Column[]>();
  const labelIds = new Set(labels.map(column => column.labelId));
  for (const column of labels) {
    if (column.parentId && labelIds.has(column.parentId)) {
      const children = childrenByParent.get(column.parentId) ?? [];
      children.push(column);
      childrenByParent.set(column.parentId, children);
    }
  }
  const groups: LabelGroup[] = (columns ?? [])
    .filter(column => !column.parentId || !labelIds.has(column.parentId))
    .map(root => ({ root, children: childrenByParent.get(columnKey(root)) ?? [] }));

  async function move(id: string, from: Column, to: Column) {
    if (!canMove || moveLock.current || from.labelId === to.labelId || !browserSessionIsCurrent(session)) return;
    moveLock.current = true;
    setMoving(true);
    setError(null);
    setNotice(null);
    try {
      await api.patch(endpoint + "/" + encodeURIComponent(id), { fromLabelId: from.labelId, toLabelId: to.labelId });
      if (!browserSessionIsCurrent(session)) return;
      setNotice(to.labelId ? "Chat moved to " + to.name + "." : from.name + " removed from the chat.");
    } catch (error) {
      if (browserSessionIsCurrent(session)) setError(error instanceof ApiClientError ? error.message : "Move failed.");
    } finally {
      if (browserSessionIsCurrent(session)) {
        await refresh();
        setMoving(false);
      }
      moveLock.current = false;
    }
  }

  function renderColumn(column: Column) {
    const key = columnKey(column);
    return (
      <section key={key} aria-label={column.name + " chats"} className={"flex min-w-0 flex-col rounded-xl border bg-[var(--nx-surface)] sm:w-72 sm:shrink-0 " +
        (dropTarget === key ? "border-[var(--nx-control-selected-border)] ring-2 ring-[var(--nx-control-selected-border)]" : "border-[var(--nx-border)]")}
        onDragOver={event => {
          if (!drag || !canMove || moving) return;
          event.preventDefault();
          setDropTarget(key);
        }}
        onDragLeave={event => {
          if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
          setDropTarget(target => target === key ? null : target);
        }}
        onDrop={event => {
          event.preventDefault();
          if (drag) void move(drag.id, drag.from, column);
          setDrag(null);
          setDropTarget(null);
        }}>
        <div className="flex items-center justify-between gap-2 border-b border-[var(--nx-border)] p-3">
          <h2 className="flex min-w-0 items-center gap-2 break-words text-sm font-semibold text-[var(--nx-text)]">
            <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: column.color }} />
            {column.name}
          </h2>
          <span aria-label={column.conversations.length + " chats"} className="rounded-md bg-[var(--nx-surface-raised)] px-2 py-0.5 text-xs text-[var(--nx-muted)]">
            {column.conversations.length}
          </span>
        </div>
        <div className="space-y-2 p-2">
          {column.conversations.map(card => (
            <article key={card.id} draggable={canMove && !moving} className="min-w-0 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3"
              onDragStart={() => setDrag({ id: card.id, from: column })}
              onDragEnd={() => { setDrag(null); setDropTarget(null); }}>
              <p className="break-words text-sm font-semibold text-[var(--nx-text)]">{card.contactName}</p>
              <p className="mt-1 text-xs text-[var(--nx-muted)]">
                {card.agentName && "Assigned to " + card.agentName}
                {card.agentName && card.lastMessageAt && " · "}
                {card.lastMessageAt && <time dateTime={card.lastMessageAt}>{new Date(card.lastMessageAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</time>}
              </p>
              {card.labels.length > 0 && <ul aria-label="Chat labels" className="mt-2 flex flex-wrap gap-1.5">
                {[...new Set(card.labels)].map(name => <li key={name} className="break-all rounded-md border border-[var(--nx-border)] px-1.5 py-0.5 text-xs text-[var(--nx-muted)]">{name}</li>)}
              </ul>}
              <Link href={platformAppHref(inbox + "?conversation=" + encodeURIComponent(card.id))}
                aria-label={"Open chat with " + card.contactName} className={button + " mt-2 text-xs"}>Open chat <ArrowUpRight size={13} aria-hidden="true" /></Link>
              {canMove && <select className="nx-workspace-field nx-workspace-select mt-2 min-h-11 w-full" disabled={moving} value=""
                aria-label={"Move chat with " + card.contactName + " from " + column.name} onChange={event => {
                  const target = columns?.find(item => columnKey(item) === event.target.value);
                  if (target) void move(card.id, column, target);
                }}>
                <option value="">Move chat…</option>
                {column.labelId && <option value={unlabeled}>Remove {column.name}</option>}
                {groups.filter(group => group.root.labelId).map(({ root, children }) => children.length > 0 ? (
                  <optgroup label={root.name} key={columnKey(root)}>
                    {[root, ...children].filter(item => item.labelId !== column.labelId).map(item =>
                      <option value={columnKey(item)} key={columnKey(item)}>{item.name}</option>)}
                  </optgroup>
                ) : root.labelId !== column.labelId
                  ? <option value={columnKey(root)} key={columnKey(root)}>{root.name}</option> : null)}
              </select>}
            </article>
          ))}
          {column.conversations.length === 0 && <p className="p-3 text-xs text-[var(--nx-muted)]">No chats with this label.</p>}
        </div>
      </section>
    );
  }

  return (
    <>
      {error && <div role="alert" className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-[var(--nx-border)] p-3 text-sm text-[var(--nx-text)]">
        <span>{error}</span><button type="button" className={button} onClick={() => { setError(null); void refresh(); }}><RefreshCw size={15} aria-hidden="true" /> Refresh board</button>
      </div>}
      {notice && <p role="status" className="mb-3 text-sm text-[var(--nx-muted)]">{notice}</p>}
      {!columns && !error && <p role="status" className="text-sm text-[var(--nx-muted)]">Loading chats…</p>}
      <div className="grid min-w-0 gap-3 pb-4 sm:flex sm:items-start sm:overflow-x-auto">
        {groups.map(({ root, children }) => children.length ? (
          <div key={columnKey(root)} role="group" aria-label={root.name + " label group"} className="min-w-0 self-start rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-2 sm:shrink-0">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1">
              <p className="text-xs font-semibold text-[var(--nx-muted)]">{root.name} · {children.length} {children.length === 1 ? "sublabel" : "sublabels"}</p>
              {canManage && <Link href={"/settings/labels?new=1&parent=" + encodeURIComponent(columnKey(root))}
                aria-label={"Add sublabel under " + root.name} className={button + " text-xs"}>Add sublabel</Link>}
            </div>
            <div className="grid gap-2 sm:flex">{[root, ...children].map(renderColumn)}</div>
          </div>
        ) : renderColumn(root))}
      </div>
    </>
  );
}
