"use client";

// Agent Tasks — internal to-do board for support agents. Managers create/assign;
// agents progress status. Reuses /api/v1/agent-performance for the assignee list.

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { AgentShell } from "../../src/components/AgentShell";
import { api, ApiClientError } from "../../src/lib/api";

const STATUSES = ["TODO", "IN_PROGRESS", "DONE"];
const PRIORITIES = ["LOW", "MEDIUM", "HIGH"];
const STATUS_LABEL: Record<string, string> = {
  TODO: "To do",
  IN_PROGRESS: "In progress",
  DONE: "Done",
};
const PRIORITY_STYLE: Record<string, string> = {
  LOW: "bg-slate-100 text-slate-600",
  MEDIUM: "bg-amber-100 text-amber-700",
  HIGH: "bg-red-100 text-red-700",
};

interface Task {
  id: string;
  title: string;
  description: string | null;
  assigneeId: string | null;
  assigneeName: string | null;
  status: string;
  priority: string;
  dueAt: string | null;
}
interface Agent {
  id: string;
  name: string;
}

export default function AgentTasksPage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD", "AGENT"],
  });
  const canManage = !!user && user.role !== "AGENT";

  const [tasks, setTasks] = useState<Task[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [filter, setFilter] = useState("ALL");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // create form
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const [priority, setPriority] = useState("MEDIUM");
  const [dueAt, setDueAt] = useState("");

  const loadTasks = useCallback(async () => {
    try {
      setErr(null);
      const q = filter === "ALL" ? "" : `?status=${filter}`;
      setTasks(await api.get<Task[]>(`/api/v1/agent-tasks${q}`));
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load tasks.");
    }
  }, [filter]);
  useEffect(() => {
    if (user) void loadTasks();
  }, [loadTasks, user]);
  useEffect(() => {
    if (!user || user.role === "AGENT") return;
    api
      .get<{ members: Agent[] }>("/api/v1/teams/members")
      .then((s) => setAgents(s.members ?? []))
      .catch(() => setAgents([]));
  }, [user]);

  async function create() {
    if (!title.trim()) {
      setErr("Task title is required.");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await api.post("/api/v1/agent-tasks", {
        title: title.trim(),
        description: description.trim() || undefined,
        assigneeId: assigneeId || undefined,
        priority,
        dueAt: dueAt ? new Date(dueAt).toISOString() : undefined,
      });
      setTitle("");
      setDescription("");
      setAssigneeId("");
      setPriority("MEDIUM");
      setDueAt("");
      await loadTasks();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to create the task.");
    } finally {
      setBusy(false);
    }
  }

  async function changeStatus(id: string, status: string) {
    setTasks((ts) => ts.map((t) => (t.id === id ? { ...t, status } : t)));
    try {
      await api.patch(`/api/v1/agent-tasks/${id}/status`, { status });
      if (filter !== "ALL") await loadTasks();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to update status.");
      await loadTasks();
    }
  }

  async function remove(id: string) {
    if (!confirm("Delete this task?")) return;
    try {
      await api.delete(`/api/v1/agent-tasks/${id}`);
      await loadTasks();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to delete the task.");
    }
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;

  const content = (
    <>
      <header className="mb-6">
        <h1 className="text-2xl font-semibold text-slate-950">Agent Tasks</h1>
        <p className="text-sm text-slate-500">Assign and track internal to-dos for your support team.</p>
      </header>

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</div>
      )}

      {canManage && (
        <div className="mb-6 rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="mb-3 font-medium text-slate-900">New task</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Task title"
              className="rounded-md border border-slate-300 px-3 py-2 text-sm sm:col-span-2"
            />
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Description (optional)"
              rows={2}
              className="rounded-md border border-slate-300 px-3 py-2 text-sm sm:col-span-2"
            />
            <select
              value={assigneeId}
              onChange={(e) => setAssigneeId(e.target.value)}
              className="rounded-md border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="">Unassigned</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value)}
              className="rounded-md border border-slate-300 px-3 py-2 text-sm"
            >
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
            <input
              type="date"
              value={dueAt}
              onChange={(e) => setDueAt(e.target.value)}
              className="rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              onClick={create}
              disabled={busy}
              className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60 sm:col-start-2"
            >
              Create task
            </button>
          </div>
        </div>
      )}

      <div className="mb-3 flex gap-2">
        {["ALL", ...STATUSES].map((s) => (
          <button
            key={s}
            onClick={() => setFilter(s)}
            className={`rounded-full px-3 py-1 text-xs font-medium ${
              filter === s ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
          >
            {s === "ALL" ? "All" : STATUS_LABEL[s]}
          </button>
        ))}
      </div>

      <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
        {tasks.map((task) => (
          <div key={task.id} className="flex items-start justify-between gap-3 p-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className={`font-medium text-slate-900 ${task.status === "DONE" ? "line-through opacity-60" : ""}`}>
                  {task.title}
                </p>
                <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${PRIORITY_STYLE[task.priority]}`}>
                  {task.priority}
                </span>
              </div>
              {task.description && <p className="mt-0.5 text-sm text-slate-500">{task.description}</p>}
              <p className="mt-1 text-xs text-slate-400">
                {task.assigneeName ? `Assigned to ${task.assigneeName}` : "Unassigned"}
                {task.dueAt && ` · due ${new Date(task.dueAt).toLocaleDateString()}`}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <select
                value={task.status}
                onChange={(e) => changeStatus(task.id, e.target.value)}
                className="rounded-md border border-slate-300 px-2 py-1 text-xs"
              >
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {STATUS_LABEL[s]}
                  </option>
                ))}
              </select>
              {canManage && (
                <button onClick={() => remove(task.id)} className="text-xs text-red-600 hover:underline">
                  Delete
                </button>
              )}
            </div>
          </div>
        ))}
        {tasks.length === 0 && (
          <div className="p-8 text-center text-sm text-slate-400">No tasks here.</div>
        )}
      </div>
    </>
  );

  return user.role === "AGENT" ? (
    <AgentShell user={user} features={features} signOut={signOut}>
      {content}
    </AgentShell>
  ) : (
    <DashboardShell user={user} features={features} signOut={signOut}>
      {content}
    </DashboardShell>
  );
}
