"use client";

// Team tasks use the existing tenant-scoped task API. Agents progress their
// own work; managers can create and delete tasks for active team members.
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { PortalLoading } from "../../src/components/PortalLoading";
import { ClipboardList, RefreshCw, Search } from "lucide-react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { AgentShell } from "../../src/components/AgentShell";
import { api, ApiClientError } from "../../src/lib/api";
import { Permissions } from "@nexaflow/shared";
import { TaskDetail, type TeamTask } from "../../src/components/crm/TaskDetail";
import type { WorkType } from "../../src/components/crm/TaskComposer";

const STATUSES = ["TODO", "IN_PROGRESS", "DONE"] as const;
const PRIORITIES = ["LOW", "MEDIUM", "HIGH"] as const;
type Status = typeof STATUSES[number];
type Priority = typeof PRIORITIES[number];
const STATUS_LABEL: Record<Status, string> = { TODO: "To do", IN_PROGRESS: "In progress", DONE: "Done" };
const PRIORITY_STYLE: Record<Priority, string> = {
  LOW: "bg-slate-100 text-slate-600", MEDIUM: "bg-amber-100 text-amber-800", HIGH: "bg-red-100 text-red-700",
};
const field = "nx-workspace-field min-h-11 w-full min-w-0";
const endpoint = "/api/v1/agent-tasks";
type Task = TeamTask;
interface Member { id: string; name: string; email?: string; role: string; status: string }
const failure = (error: unknown, fallback: string) => error instanceof ApiClientError ? error.message : fallback;

export default function AgentTasksPage() {
  const { user, access, features, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN", "TEAM_LEAD", "AGENT"] });
  const canManage = !!user && user.role !== "AGENT" && (!access || access.permissions.includes(Permissions.WORKFORCE_MANAGE));
  const [tasks, setTasks] = useState<Task[]>([]);
  const [agents, setAgents] = useState<Member[]>([]);
  const [filter, setFilter] = useState<"ALL" | Status>("ALL");
  const [search, setSearch] = useState("");
  const [revision, setRevision] = useState(0);
  const [membersRevision, setMembersRevision] = useState(0);
  const [listLoading, setListLoading] = useState(true);
  const [membersLoading, setMembersLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [membersError, setMembersError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const createLock = useRef(false);
  const taskLocks = useRef(new Set<string>());
  const [pending, setPending] = useState<Record<string, "status" | "delete">>({});
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const [workTypes, setWorkTypes] = useState<WorkType[]>([]);
  const [workTypeId, setWorkTypeId] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [openTask, setOpenTask] = useState<string | null>(null);
  const [priority, setPriority] = useState<Priority>("MEDIUM");
  const [dueAt, setDueAt] = useState("");
  const userId = user?.id;
  const tenantId = user?.tenantId;
  const refresh = useCallback(() => setRevision(value => value + 1), []);

  useEffect(() => {
    if (!userId || !tenantId) return;
    const controller = new AbortController();
    setListLoading(true); setListError(null); setTasks([]);
    const query = filter === "ALL" ? "" : `?${new URLSearchParams({ status: filter })}`;
    void api.get<Task[]>(`${endpoint}${query}`, { signal: controller.signal, cache: "no-store" }).then(rows => {
      if (!controller.signal.aborted) setTasks(rows);
    }).catch(error => {
      if (!controller.signal.aborted) setListError(failure(error, "Unable to load tasks."));
    }).finally(() => { if (!controller.signal.aborted) setListLoading(false); });
    return () => controller.abort();
  }, [userId, tenantId, filter, revision]);

  useEffect(() => {
    if (!userId || !tenantId) return;
    // Notifications link to one task.
    setOpenTask(new URLSearchParams(window.location.search).get("task"));
    api.get<WorkType[]>("/api/v1/crm/work-types").then(setWorkTypes).catch(() => setWorkTypes([]));
  }, [userId, tenantId]);

  useEffect(() => {
    if (!userId || !tenantId || !canManage) return;
    const controller = new AbortController();
    setMembersLoading(true); setMembersError(null); setAgents([]);
    void api.get<{ members: Member[] }>("/api/v1/teams/members", { signal: controller.signal }).then(result => {
      if (controller.signal.aborted) return;
      const eligible = result.members.filter(member => member.status === "ACTIVE" && ["AGENT", "TEAM_LEAD"].includes(member.role));
      setAgents(eligible);
      setAssigneeId(current => eligible.some(member => member.id === current) ? current : "");
    }).catch(error => {
      if (!controller.signal.aborted) setMembersError(failure(error, "Unable to load the team."));
    }).finally(() => { if (!controller.signal.aborted) setMembersLoading(false); });
    return () => controller.abort();
  }, [userId, tenantId, canManage, membersRevision]);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManage || createLock.current) return;
    setActionError(null); setNotice(null);
    if (!title.trim()) { setActionError("Task title is required."); return; }
    if (assigneeId && !agents.some(agent => agent.id === assigneeId)) {
      setActionError("Choose an active agent or team lead, or leave the task unassigned."); return;
    }
    const date = dueAt ? new Date(`${dueAt}T00:00:00.000Z`) : null;
    if (date && !Number.isFinite(date.getTime())) { setActionError("Choose a valid due date."); return; }
    createLock.current = true; setCreating(true);
    try {
      const saved = await api.post<Task>(endpoint, {
        title: title.trim(), description: description.trim() || undefined,
        workTypeId: workTypeId || undefined,
        // No person named: the kind of work decides, if it has one.
        assigneeId: assigneeId || undefined, priority, dueAt: date?.toISOString(),
      });
      setTitle(""); setDescription(""); setAssigneeId(""); setWorkTypeId(""); setPriority("MEDIUM"); setDueAt("");
      setNotice(filter === "ALL" || filter === saved.status ? saved.assigneeName ? `Task created for ${saved.assigneeName}.` : "Task created. Nobody has it yet." : `Task created. Choose ${STATUS_LABEL[saved.status]} to view it.`);
      refresh();
    } catch (error) { setActionError(failure(error, "Unable to create the task.")); }
    finally { createLock.current = false; setCreating(false); }
  }

  async function changeStatus(task: Task, status: Status) {
    if (taskLocks.current.has(task.id) || status === task.status) return;
    taskLocks.current.add(task.id); setPending(current => ({ ...current, [task.id]: "status" }));
    setActionError(null); setNotice(null);
    try {
      await api.patch<Task>(`${endpoint}/${encodeURIComponent(task.id)}/status`, { status });
      setNotice(`${task.title}: ${STATUS_LABEL[status]}.`);
      refresh();
    } catch (error) { setActionError(failure(error, "Unable to update status.")); }
    finally {
      taskLocks.current.delete(task.id);
      setPending(current => { const next = { ...current }; delete next[task.id]; return next; });
    }
  }

  async function remove(task: Task) {
    if (!canManage || taskLocks.current.has(task.id) || !window.confirm(`Delete “${task.title}”? This removes the task.`)) return;
    taskLocks.current.add(task.id); setPending(current => ({ ...current, [task.id]: "delete" }));
    setActionError(null); setNotice(null);
    try {
      await api.delete(`${endpoint}/${encodeURIComponent(task.id)}`);
      setNotice("Task deleted."); refresh();
    } catch (error) { setActionError(failure(error, "Unable to delete the task.")); }
    finally {
      taskLocks.current.delete(task.id);
      setPending(current => { const next = { ...current }; delete next[task.id]; return next; });
    }
  }

  if (loading || !user) return <PortalLoading label="Loading tasks…" />;
  const query = search.trim().toLowerCase();
  const visibleTasks = tasks.filter(task => (!typeFilter || task.workTypeId === typeFilter) && [task.title, task.description, task.assigneeName, task.contactName, task.workTypeName].some(value => value?.toLowerCase().includes(query)));
  const content = (
    <div className="min-w-0 space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[var(--nx-live-soft)] text-[var(--ag-green-strong)]"><ClipboardList aria-hidden="true" className="size-5" /></span>
          <div className="min-w-0"><h1 className="text-2xl font-semibold text-[var(--nx-text)]">Team tasks</h1>
            <p className="mt-1 text-sm text-[var(--nx-muted)]">{canManage ? "Give work to the right person and follow it to the end." : "Your work, and what you asked others to do."}</p></div>
        </div>
        <button type="button" onClick={refresh} disabled={listLoading} className="nx-workspace-button min-h-10 gap-2 disabled:opacity-60"><RefreshCw aria-hidden="true" className={`size-4 ${listLoading ? "motion-safe:animate-spin" : ""}`} />{listLoading ? "Refreshing…" : "Refresh tasks"}</button>
      </header>
      {actionError && <p role="alert" className="rounded-xl border border-[var(--nx-danger-border)] bg-[var(--nx-danger-surface)] p-4 text-sm text-[var(--nx-danger-text)]">{actionError}</p>}
      {notice && <p role="status" className="rounded-xl border border-[var(--nx-success-border)] bg-[var(--nx-success-surface)] p-4 text-sm text-[var(--nx-success-text)]">{notice}</p>}
      {canManage && <form onSubmit={create} noValidate aria-labelledby="new-task-heading" className="nx-card min-w-0 p-4 sm:p-5">
        <h2 id="new-task-heading" className="mb-4 font-semibold text-[var(--nx-text)]">New task</h2>
        <fieldset disabled={creating} className="grid min-w-0 gap-4 sm:grid-cols-2">
          <label className="grid min-w-0 gap-1.5 text-sm font-medium sm:col-span-2">Task title<input required maxLength={200} value={title} onChange={event => setTitle(event.target.value)} className={field} placeholder="What needs to be done?" /></label>
          <label className="grid min-w-0 gap-1.5 text-sm font-medium sm:col-span-2">Description (optional)<textarea maxLength={2000} rows={2} value={description} onChange={event => setDescription(event.target.value)} className={`${field} py-2.5`} /></label>
          <label className="grid min-w-0 gap-1.5 text-sm font-medium">Kind of work<select value={workTypeId} onChange={event => setWorkTypeId(event.target.value)} className={`${field} nx-workspace-select`}>
            <option value="">Not set</option>
            {workTypes.map(row => <option key={row.id} value={row.id}>{row.name}{row.team ? ` · ${row.team.name}` : ""}</option>)}
          </select></label>
          <label className="grid min-w-0 gap-1.5 text-sm font-medium">Assignee<select value={assigneeId} disabled={membersLoading || creating} onChange={event => setAssigneeId(event.target.value)} className={field} aria-describedby="task-assignee-help">
            <option value="">{membersLoading ? "Loading team…" : workTypes.find(row => row.id === workTypeId)?.autoAssign ? "Automatic: least busy person" : "Unassigned"}</option>
            {agents.map(agent => <option key={agent.id} value={agent.id}>{agent.name || agent.email || "Team member"}</option>)}
          </select></label>
          <label className="grid min-w-0 gap-1.5 text-sm font-medium">Priority<select value={priority} onChange={event => setPriority(event.target.value as Priority)} className={field}>{PRIORITIES.map(value => <option key={value} value={value}>{value[0]}{value.slice(1).toLowerCase()}</option>)}</select></label>
          <p id="task-assignee-help" className="text-xs text-[var(--nx-muted)] sm:col-span-2">Only active agents and team leads can be assigned. Unassigned tasks stay available to managers.</p>
          {membersError && <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-[var(--nx-danger-text)] sm:col-span-2"><p>{membersError} You can still create an unassigned task.</p><button type="button" onClick={() => setMembersRevision(value => value + 1)} className="nx-workspace-button min-h-10">Retry team</button></div>}
          {!membersLoading && !membersError && agents.length === 0 && <p className="text-xs text-[var(--nx-muted)] sm:col-span-2">No active agents or team leads are available.</p>}
          <label className="grid min-w-0 gap-1.5 text-sm font-medium">Due date (optional)<input type="date" value={dueAt} onChange={event => setDueAt(event.target.value)} className={field} /></label>
          <button type="submit" disabled={creating} className="nx-workspace-button nx-workspace-button-primary min-h-10 self-end disabled:opacity-60">{creating ? "Creating…" : "Create task"}</button>
        </fieldset>
      </form>}
      <section aria-label="Task filters" className="flex min-w-0 flex-wrap items-end gap-3">
        <label className="grid min-w-0 flex-1 basis-60 gap-1.5 text-sm font-medium">Search tasks<span className="relative block"><Search aria-hidden="true" className="pointer-events-none absolute left-3 top-3.5 size-4 text-[var(--nx-muted)]" /><input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Title, description or assignee" className={`${field} pl-9`} /></span></label>
        <label className="grid min-w-0 gap-1.5 text-sm font-medium">Status<select value={filter} aria-label="Filter tasks by status" onChange={event => setFilter(event.target.value as "ALL" | Status)} className={`${field} min-w-40`}><option value="ALL">All statuses</option>{STATUSES.map(value => <option key={value} value={value}>{STATUS_LABEL[value]}</option>)}</select></label>
        {workTypes.length > 0 && <label className="grid min-w-0 gap-1.5 text-sm font-medium">Kind of work<select value={typeFilter} aria-label="Filter tasks by kind of work" onChange={event => setTypeFilter(event.target.value)} className={`${field} nx-workspace-select`}><option value="">All</option>{workTypes.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>}
        {(search || typeFilter || filter !== "ALL") && <button type="button" onClick={() => { setSearch(""); setFilter("ALL"); setTypeFilter(""); }} className="nx-workspace-button min-h-10">Clear filters</button>}
      </section>
      {listError && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--nx-danger-border)] bg-[var(--nx-danger-surface)] p-4 text-sm text-[var(--nx-danger-text)]"><p>{listError}</p><button type="button" onClick={refresh} className="nx-workspace-button min-h-10">Retry tasks</button></div>}
      <section aria-label="Team task list" aria-busy={listLoading} className="nx-card min-w-0 overflow-hidden">
        {listLoading ? <p role="status" className="p-6 text-sm text-[var(--nx-muted)]">Loading tasks…</p> : listError ? <p className="p-6 text-sm text-[var(--nx-muted)]">The task list is unavailable. Retry to load it.</p> : <>
          <p className="border-b border-[var(--nx-border)] px-4 py-3 text-xs text-[var(--nx-muted)]">{visibleTasks.length} task{visibleTasks.length === 1 ? "" : "s"}{query ? " matching your search" : " in this view"}</p>
          <ul className="divide-y divide-[var(--nx-border)]">
            {visibleTasks.map(task => <li key={task.id} className="flex min-w-0 flex-wrap items-start justify-between gap-4 p-4">
              <div className="min-w-0 flex-1 basis-48">
                <div className="flex flex-wrap items-start gap-2"><h2 className={`min-w-0 break-words font-semibold text-[var(--nx-text)] ${task.status === "DONE" ? "line-through" : ""}`}><button type="button" onClick={() => setOpenTask(task.id)} className="text-start underline-offset-4 hover:underline">{task.title}</button></h2>{task.workTypeName && <span className="rounded-full border border-[var(--nx-border)] px-2 py-0.5 text-xs text-[var(--nx-muted)]">{task.workTypeName}</span>}<span className={`shrink-0 rounded-full px-2 py-1 text-[11px] font-medium ${PRIORITY_STYLE[task.priority]}`}>{task.priority[0]}{task.priority.slice(1).toLowerCase()}</span></div>
                {task.description && <p className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere] text-sm text-[var(--nx-muted)]">{task.description}</p>}
                <p className="mt-2 text-xs text-[var(--nx-muted)]">{task.assigneeName ? `Assigned to ${task.assigneeName}` : "Unassigned"}{task.contactName && <> · {task.contactName}</>}{task.dueAt && <> · Due <time dateTime={task.dueAt}>{new Date(task.dueAt).toLocaleDateString(undefined, { timeZone: "UTC" })}</time></>}</p>
              </div>
              <div className="flex max-w-full flex-wrap items-end gap-2">
                <label className="grid min-w-0 gap-1 text-xs font-medium text-[var(--nx-muted)]">Status<select aria-label={`Status for ${task.title}`} value={task.status} disabled={Boolean(pending[task.id])} onChange={event => void changeStatus(task, event.target.value as Status)} className={`${field} w-44 text-sm`}>{STATUSES.map(value => <option key={value} value={value}>{STATUS_LABEL[value]}</option>)}</select></label>
                {canManage && <button type="button" aria-label={`Delete ${task.title}`} disabled={Boolean(pending[task.id])} onClick={() => void remove(task)} className="nx-workspace-button nx-action-danger min-h-10 disabled:opacity-60">{pending[task.id] === "delete" ? "Deleting…" : "Delete"}</button>}
                {pending[task.id] === "status" && <span role="status" className="self-center text-xs text-[var(--nx-muted)]">Updating…</span>}
              </div>
            </li>)}
          </ul>
          {visibleTasks.length === 0 && !listError && <p className="p-8 text-center text-sm text-[var(--nx-muted)]">{query || filter !== "ALL" ? "No tasks match these filters." : canManage ? "No tasks yet. Create a task to get started." : "No tasks are assigned to you."}</p>}
        </>}
      </section>
      {openTask && <TaskDetail id={openTask} members={agents} canManage={canManage} onClose={() => setOpenTask(null)} onChanged={refresh} />}
    </div>
  );
  return user.role === "AGENT" ? <AgentShell user={user} features={features} signOut={signOut}>{content}</AgentShell> : <DashboardShell user={user} features={features} signOut={signOut}>{content}</DashboardShell>;
}
