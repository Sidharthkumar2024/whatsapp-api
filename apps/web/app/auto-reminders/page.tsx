"use client";

// Automation → Auto reminders. Rules start from a recipe, send an approved
// template on time, and stop when the customer acts (stop tag, reply, status).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Plus, Settings2, X } from "lucide-react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";

type Kind = "appointment" | "date_field" | "monthly_tag" | "no_reply" | "tag_repeat";
interface Recipe { id: string; name: string; description: string; kind: Kind; config: Record<string, unknown>; bodyParams: string[] }
interface Rule {
  id: string; name: string; kind: Kind; recipe: string | null; enabled: boolean; config: Record<string, unknown>;
  templateName: string; languageCode: string; bodyParams: string[];
  last30Days: { sent: number; skipped: number; failed: number };
}
interface Settings {
  enabled: boolean; timezone: string; sendFrom: string; sendUntil: string; maxPerContactPerDay: number;
  skipIfLateMinutes: number; testMode: boolean; testNumber: string | null;
}
interface LogRow { id: string; dueAt: string; status: string; reason: string | null; testMode: boolean; createdAt: string; rule: { name: string } }
interface Template { id: string; name: string; language: string; status: string; bodyText?: string }

const field = "mt-1 block min-h-9 w-full min-w-0 rounded-lg border border-[var(--nx-border-strong)] bg-[var(--nx-surface)] px-2 py-1.5 text-sm text-[var(--nx-text)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ag-green-strong)]";
const control = "inline-flex min-h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-[var(--nx-border-strong)] bg-[var(--nx-surface)] px-3 text-sm font-medium text-[var(--nx-text)] transition-colors hover:bg-[var(--nx-surface-raised)] active:bg-[var(--nx-control-selected)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ag-green-strong)] disabled:opacity-50";
const primary = "inline-flex min-h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-emerald-700 px-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 active:bg-emerald-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ag-green-strong)] disabled:opacity-50";
const dialogSurface = "m-auto max-h-[90dvh] w-[calc(100%-1.5rem)] overflow-y-auto rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-3.5 text-[var(--nx-text)] shadow-xl backdrop:bg-slate-950/55 sm:p-5";
const errorBox = "rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-[var(--nx-text)]";
const errText = (e: unknown, fallback: string) => (e instanceof ApiClientError ? e.message : fallback);
const list = (v: unknown) => (Array.isArray(v) ? v.join(", ") : "");
const nums = (v: string) => v.split(",").map((x) => Number(x.trim())).filter((n) => Number.isFinite(n) && String(n) !== "");

function describe(rule: Pick<Rule, "kind" | "config">): string {
  const c = rule.config;
  switch (rule.kind) {
    case "appointment": {
      const offsets = (c.offsetsMinutes as number[] | undefined) ?? [];
      return `${offsets.map((m) => (m < 0 ? `${Math.abs(m) >= 60 ? `${Math.abs(m) / 60} h` : `${Math.abs(m)} min`} before` : `${m >= 60 ? `${m / 60} h` : `${m} min`} after`)).join(", ")} the appointment`;
    }
    case "date_field": return `Contact date ${String(c.field)}: ${list(c.offsetsDays)} days (− before, + after) at ${String(c.time)}${c.repeat === "yearly" ? ", every year" : ""}`;
    case "monthly_tag": return `Every month on day ${String(c.dayOfMonth)} at ${String(c.time)} to tag ${String(c.tag)}`;
    case "no_reply": return `${list(c.hours)} hours after your message if no reply`;
    case "tag_repeat": return `While tagged ${String(c.tag)}: after ${String(c.firstAfterDays)} day(s), then every ${String(c.everyDays)} days, up to ${String(c.maxTimes)} times`;
  }
}

function useModal(open: boolean) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return ref;
}

function KindFields({ kind, config, set }: { kind: Kind; config: Record<string, unknown>; set: (c: Record<string, unknown>) => void }) {
  const str = (k: string) => (config[k] === undefined || config[k] === null ? "" : String(config[k]));
  const patch = (p: Record<string, unknown>) => set({ ...config, ...p });
  const stop = (
    <label className="text-xs font-medium text-slate-600">Stop if the contact is tagged (optional)
      <input value={str("stopIfTag")} onChange={(e) => patch({ stopIfTag: e.target.value || undefined })} placeholder="paid" className={field} />
    </label>
  );
  if (kind === "appointment") return (
    <div className="grid grid-cols-2 gap-2">
      <label className="col-span-2 text-xs font-medium text-slate-600">Minutes from the start (− before, + after), comma-separated
        <input value={list(config.offsetsMinutes)} onChange={(e) => patch({ offsetsMinutes: nums(e.target.value) })} placeholder="-1440, -120" className={field} />
      </label>
      <label className="text-xs font-medium text-slate-600">For appointments that are
        <select value={((config.statuses as string[]) ?? []).join(",")} onChange={(e) => patch({ statuses: e.target.value.split(",") })} className={field}>
          <option value="PENDING,CONFIRMED">Pending or confirmed</option>
          <option value="CONFIRMED">Confirmed</option>
          <option value="COMPLETED">Completed</option>
        </select>
      </label>
      {stop}
    </div>
  );
  if (kind === "date_field") return (
    <div className="grid grid-cols-2 gap-2">
      <label className="text-xs font-medium text-slate-600">Contact field with the date
        <input value={str("field")} onChange={(e) => patch({ field: e.target.value.replace(/[^A-Za-z0-9_]/g, "") })} className={field} />
      </label>
      <label className="text-xs font-medium text-slate-600">Days (− before, + after)
        <input value={list(config.offsetsDays)} onChange={(e) => patch({ offsetsDays: nums(e.target.value) })} placeholder="-3, 0, 3" className={field} />
      </label>
      <label className="text-xs font-medium text-slate-600">At
        <input type="time" value={str("time")} onChange={(e) => patch({ time: e.target.value })} className={field} />
      </label>
      <label className="text-xs font-medium text-slate-600">Repeat
        <select value={str("repeat")} onChange={(e) => patch({ repeat: e.target.value })} className={field}>
          <option value="once">Once</option><option value="yearly">Every year</option>
        </select>
      </label>
      {stop}
    </div>
  );
  if (kind === "monthly_tag") return (
    <div className="grid grid-cols-2 gap-2">
      <label className="text-xs font-medium text-slate-600">Contacts tagged
        <input value={str("tag")} onChange={(e) => patch({ tag: e.target.value })} className={field} />
      </label>
      <label className="text-xs font-medium text-slate-600">Day of the month (1–28)
        <input type="number" min={1} max={28} value={str("dayOfMonth")} onChange={(e) => patch({ dayOfMonth: Number(e.target.value) })} className={field} />
      </label>
      <label className="text-xs font-medium text-slate-600">At
        <input type="time" value={str("time")} onChange={(e) => patch({ time: e.target.value })} className={field} />
      </label>
      {stop}
    </div>
  );
  if (kind === "no_reply") return (
    <div className="grid grid-cols-2 gap-2">
      <label className="text-xs font-medium text-slate-600">Hours after your message
        <input value={list(config.hours)} onChange={(e) => patch({ hours: nums(e.target.value) })} placeholder="24, 72" className={field} />
      </label>
      {stop}
    </div>
  );
  return (
    <div className="grid grid-cols-2 gap-2">
      <label className="text-xs font-medium text-slate-600">While contacts are tagged
        <input value={str("tag")} onChange={(e) => patch({ tag: e.target.value })} className={field} />
      </label>
      <label className="text-xs font-medium text-slate-600">At
        <input type="time" value={str("time")} onChange={(e) => patch({ time: e.target.value })} className={field} />
      </label>
      <label className="text-xs font-medium text-slate-600">First after (days)
        <input type="number" min={0} max={60} value={str("firstAfterDays")} onChange={(e) => patch({ firstAfterDays: Number(e.target.value) })} className={field} />
      </label>
      <label className="text-xs font-medium text-slate-600">Then every (days)
        <input type="number" min={1} max={60} value={str("everyDays")} onChange={(e) => patch({ everyDays: Number(e.target.value) })} className={field} />
      </label>
      <label className="text-xs font-medium text-slate-600">At most (times)
        <input type="number" min={1} max={20} value={str("maxTimes")} onChange={(e) => patch({ maxTimes: Number(e.target.value) })} className={field} />
      </label>
    </div>
  );
}

export default function AutoRemindersPage() {
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN"] });
  const [tab, setTab] = useState<"rules" | "log">("rules");
  const [rules, setRules] = useState<Rule[]>([]);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [log, setLog] = useState<LogRow[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"settings" | "new" | null>(null);
  const [draft, setDraft] = useState<{ recipe: string | null; name: string; kind: Kind; config: Record<string, unknown>; templateKey: string; bodyParams: string[] } | null>(null);
  const [settingsDraft, setSettingsDraft] = useState<Settings | null>(null);
  const newRef = useModal(dialog === "new");
  const settingsRef = useModal(dialog === "settings");

  const approved = useMemo(() => templates.filter((t) => t.status === "APPROVED"), [templates]);

  const load = useCallback(async () => {
    try {
      setErr(null);
      const [r, s] = await Promise.all([
        api.get<Rule[]>("/api/v1/auto-reminders/rules"),
        api.get<Settings>("/api/v1/auto-reminders/settings"),
      ]);
      setRules(r);
      setSettings(s);
    } catch (e) {
      setErr(errText(e, "Unable to load auto reminders."));
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    void load();
    void api.get<Recipe[]>("/api/v1/auto-reminders/recipes").then(setRecipes).catch(() => setRecipes([]));
    void api.get<Template[]>("/api/v1/templates").then(setTemplates).catch(() => setTemplates([]));
  }, [user, load]);

  useEffect(() => {
    if (user && tab === "log") void api.get<LogRow[]>("/api/v1/auto-reminders/log?limit=100").then(setLog).catch((e) => setErr(errText(e, "Unable to load the log.")));
  }, [user, tab]);

  function openNewReminder() {
    setErr(null);
    setDraft(null);
    setDialog("new");
  }

  function startFrom(recipe: Recipe | null) {
    const first = approved[0];
    setDraft(recipe
      ? { recipe: recipe.id, name: recipe.name, kind: recipe.kind, config: { ...recipe.config }, templateKey: first ? `${first.name}|${first.language}` : "", bodyParams: [...recipe.bodyParams] }
      : { recipe: null, name: "New reminder", kind: "no_reply", config: { hours: [24] }, templateKey: first ? `${first.name}|${first.language}` : "", bodyParams: ["{{first_name}}"] });
  }

  async function createRule() {
    if (!draft) return;
    const [templateName, languageCode] = draft.templateKey.split("|");
    if (!templateName) return setErr("Choose an approved template.");
    try {
      setErr(null);
      await api.post("/api/v1/auto-reminders/rules", {
        name: draft.name, kind: draft.kind, recipe: draft.recipe, config: draft.config, templateName, languageCode,
        bodyParams: draft.bodyParams.filter((p) => p.trim()),
      });
      setDialog(null);
      setDraft(null);
      setNotice("Reminder created.");
      void load();
    } catch (e) {
      setErr(errText(e, "Unable to create the reminder."));
    }
  }

  async function toggle(rule: Rule) {
    try {
      await api.patch(`/api/v1/auto-reminders/rules/${rule.id}`, { enabled: !rule.enabled });
      void load();
    } catch (e) {
      setErr(errText(e, "Unable to update the reminder."));
    }
  }

  async function remove(rule: Rule) {
    if (!window.confirm(`Delete "${rule.name}"? Its history is deleted too.`)) return;
    try {
      await api.delete(`/api/v1/auto-reminders/rules/${rule.id}`);
      void load();
    } catch (e) {
      setErr(errText(e, "Unable to delete the reminder."));
    }
  }

  async function saveSettings() {
    if (!settingsDraft) return;
    try {
      setErr(null);
      const saved = await api.put<Settings>("/api/v1/auto-reminders/settings", settingsDraft);
      setSettings(saved);
      setDialog(null);
      setNotice("Settings saved.");
    } catch (e) {
      setErr(errText(e, "Unable to save settings."));
    }
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-3">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <h1 className="text-xl font-semibold text-[var(--nx-text)] sm:text-2xl">Auto reminders</h1>
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={() => { setErr(null); setSettingsDraft(settings); setDialog("settings"); }} disabled={!settings} className={control}>
              <Settings2 aria-hidden="true" className="size-4" /> Settings
            </button>
            <button type="button" onClick={openNewReminder} className={primary}>
              <Plus aria-hidden="true" className="size-4" /> New reminder
            </button>
          </div>
        </div>
        <p className="mt-1.5 max-w-2xl text-sm text-[var(--nx-muted)]">Schedule WhatsApp reminders with an approved template and stop them when the customer acts.</p>
      </header>

      {settings && (
        <p className={`mb-3 break-words rounded-xl border px-3 py-2 text-sm text-[var(--nx-text)] ${settings.testMode ? "border-amber-500/40 bg-amber-500/10" : settings.enabled ? "border-[var(--nx-control-selected-border)] bg-[var(--nx-control-selected)]" : "border-[var(--nx-border)] bg-[var(--nx-surface-raised)]"}`}>
          {!settings.enabled ? "Reminders are paused." : settings.testMode
            ? `Test mode: every reminder goes to ${settings.testNumber} instead of the customer.`
            : `Reminders are running · sent ${settings.sendFrom}–${settings.sendUntil} (${settings.timezone})${settings.maxPerContactPerDay ? ` · max ${settings.maxPerContactPerDay} per contact per day` : ""}`}
        </p>
      )}
      {err && !dialog && <p role="alert" className={`mb-3 ${errorBox}`}>{err}</p>}
      {notice && <p role="status" className="mb-3 rounded-xl border border-[var(--nx-control-selected-border)] bg-[var(--nx-control-selected)] px-3 py-2 text-sm text-[var(--nx-text)]">{notice}</p>}

      <div className="mb-3 inline-flex max-w-full flex-wrap gap-0.5 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-0.5 text-sm" role="tablist" aria-label="Auto reminders views">
        {(["rules", "log"] as const).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
            className={`min-h-9 whitespace-nowrap rounded-lg px-2.5 font-medium transition-colors active:bg-[var(--nx-control-selected)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ag-green-strong)] ${tab === t ? "bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]" : "text-[var(--nx-muted)] hover:bg-[var(--nx-surface-raised)] hover:text-[var(--nx-text)]"}`}>
            {t === "rules" ? `Reminders ${rules.length}` : "Log"}
          </button>
        ))}
      </div>

      {tab === "rules" && (
        rules.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--nx-border-strong)] bg-[var(--nx-surface)] px-3 py-5 text-center text-sm text-[var(--nx-muted)]">
            No reminders yet. <button type="button" className="min-h-9 font-semibold text-[var(--ag-green-strong)] underline underline-offset-2" onClick={openNewReminder}>Start from a recipe</button>
          </div>
        ) : (
          <ul className="space-y-2">
            {rules.map((rule) => (
              <li key={rule.id} className="flex flex-col gap-2 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 break-words">
                  <p className="font-semibold text-[var(--nx-text)]">{rule.name} <span className={`ms-2 rounded-full px-1.5 py-0.5 text-[11px] ${rule.enabled ? "bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]" : "bg-[var(--nx-surface-raised)] text-[var(--nx-muted)]"}`}>{rule.enabled ? "On" : "Off"}</span></p>
                  <p className="text-sm text-[var(--nx-muted)]">{describe(rule)}</p>
                  <p className="text-xs text-[var(--nx-muted)]">Template {rule.templateName} ({rule.languageCode}) · last 30 days: {rule.last30Days.sent} sent, {rule.last30Days.skipped} skipped, {rule.last30Days.failed} failed</p>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <button type="button" onClick={() => void toggle(rule)} className={control}>{rule.enabled ? "Turn off" : "Turn on"}</button>
                  <button type="button" onClick={() => void remove(rule)} className={`${control} hover:border-red-500/50`}>Delete</button>
                </div>
              </li>
            ))}
          </ul>
        )
      )}

      {tab === "log" && (
        <div role="region" aria-label="Scrollable reminder log" tabIndex={0} className="overflow-x-auto rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] text-[var(--nx-text)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ag-green-strong)]">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-[var(--nx-surface-raised)] text-left text-xs text-[var(--nx-muted)]"><tr><th className="px-3 py-2">When</th><th className="px-3 py-2">Reminder</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Detail</th></tr></thead>
            <tbody>
              {log.length === 0 && <tr><td colSpan={4} className="px-3 py-6 text-center text-slate-500">Nothing sent yet.</td></tr>}
              {log.map((row) => (
                <tr key={row.id} className="border-t border-[var(--nx-border)]">
                  <td className="px-3 py-2">{new Date(row.createdAt).toLocaleString()}</td>
                  <td className="px-3 py-2">{row.rule.name}{row.testMode ? " (test)" : ""}</td>
                  <td className="px-3 py-2">{row.status}</td>
                  <td className="px-3 py-2 text-slate-600">{row.reason ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <dialog ref={newRef} onClose={() => setDialog(null)} aria-label="New auto reminder"
        className={`${dialogSurface} max-w-2xl`}>
        <div className="mb-2 flex items-center justify-between gap-3 border-b border-[var(--nx-border)] pb-2">
          <h2 className="text-lg font-semibold">New auto reminder</h2>
          <button type="button" onClick={() => newRef.current?.close()} aria-label="Close" className={control}><X aria-hidden="true" className="size-4" /></button>
        </div>
        {dialog === "new" && err && <p role="alert" className={`mb-2 ${errorBox}`}>{err}</p>}
        {!draft ? (
          <>
            <p className="mb-2 text-sm text-[var(--nx-muted)]">Start from a recipe. Every value can be changed.</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {recipes.map((recipe) => (
                <button key={recipe.id} type="button" onClick={() => startFrom(recipe)} className="rounded-xl border border-[var(--nx-border)] p-2.5 text-left hover:border-[var(--ag-green-strong)] active:bg-[var(--nx-control-selected)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ag-green-strong)]">
                  <span className="block font-semibold">{recipe.name}</span>
                  <span className="text-xs text-[var(--nx-muted)]">{recipe.description}</span>
                </button>
              ))}
              <button type="button" onClick={() => startFrom(null)} className="rounded-xl border border-dashed border-[var(--nx-border-strong)] p-2.5 text-left hover:border-[var(--ag-green-strong)] active:bg-[var(--nx-control-selected)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ag-green-strong)]">
                <span className="block font-semibold">Start from scratch</span>
              </button>
            </div>
          </>
        ) : (
          <div className="space-y-2.5">
            <label className="block text-xs font-medium text-slate-600">Name
              <input value={draft.name} maxLength={80} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className={field} />
            </label>
            {draft.recipe === null && (
              <label className="block text-xs font-medium text-slate-600">Type
                <select value={draft.kind} onChange={(e) => {
                  const kind = e.target.value as Kind;
                  setDraft({ ...draft, kind, config: recipes.find((r) => r.kind === kind)?.config ?? {} });
                }} className={field}>
                  <option value="appointment">Before or after an appointment</option>
                  <option value="date_field">Before or after a date on the contact</option>
                  <option value="monthly_tag">Every month, to a tag</option>
                  <option value="no_reply">When the customer has not replied</option>
                  <option value="tag_repeat">Repeat while a tag is on the contact</option>
                </select>
              </label>
            )}
            <KindFields kind={draft.kind} config={draft.config} set={(config) => setDraft({ ...draft, config })} />
            <label className="block text-xs font-medium text-slate-600">Approved template
              <select value={draft.templateKey} onChange={(e) => setDraft({ ...draft, templateKey: e.target.value })} className={field}>
                {approved.length === 0 && <option value="">No approved templates yet</option>}
                {approved.map((t) => <option key={t.id} value={`${t.name}|${t.language}`}>{t.name} ({t.language})</option>)}
              </select>
            </label>
            <div>
              <p className="text-xs font-medium text-slate-600">Template variables, in order ({"{{name}}"}, {"{{first_name}}"}, {"{{date}}"}, {"{{time}}"}, {"{{service}}"})</p>
              {draft.bodyParams.map((p, i) => (
                <input key={i} aria-label={`Variable ${i + 1}`} value={p} onChange={(e) => setDraft({ ...draft, bodyParams: draft.bodyParams.map((x, xi) => (xi === i ? e.target.value : x)) })} className={field} />
              ))}
              <div className="mt-1 flex gap-3">
                {draft.bodyParams.length < 10 && <button type="button" className="text-xs font-semibold text-emerald-700 underline" onClick={() => setDraft({ ...draft, bodyParams: [...draft.bodyParams, ""] })}>Add variable</button>}
                {draft.bodyParams.length > 0 && <button type="button" className="text-xs text-red-700 underline" onClick={() => setDraft({ ...draft, bodyParams: draft.bodyParams.slice(0, -1) })}>Remove last</button>}
              </div>
            </div>
            <div className="flex flex-wrap justify-end gap-1.5 border-t border-[var(--nx-border)] pt-2">
              <button type="button" onClick={() => { setErr(null); setDraft(null); }} className={control}>Back</button>
              <button type="button" onClick={() => void createRule()} className={primary}>Create reminder</button>
            </div>
          </div>
        )}
      </dialog>

      <dialog ref={settingsRef} onClose={() => setDialog(null)} aria-label="Reminder settings"
        className={`${dialogSurface} max-w-lg`}>
        <h2 className="mb-1 text-lg font-semibold">Reminder settings</h2>
        <p className="mb-2 text-sm text-[var(--nx-muted)]">These apply to every auto reminder.</p>
        {dialog === "settings" && err && <p role="alert" className={`mb-2 ${errorBox}`}>{err}</p>}
        {settingsDraft && (
          <div className="space-y-2.5">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={settingsDraft.enabled} onChange={(e) => setSettingsDraft({ ...settingsDraft, enabled: e.target.checked })} /> Reminders are running</label>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs font-medium text-slate-600">Send from<input type="time" value={settingsDraft.sendFrom} onChange={(e) => setSettingsDraft({ ...settingsDraft, sendFrom: e.target.value })} className={field} /></label>
              <label className="text-xs font-medium text-slate-600">Send until<input type="time" value={settingsDraft.sendUntil} onChange={(e) => setSettingsDraft({ ...settingsDraft, sendUntil: e.target.value })} className={field} /></label>
              <label className="text-xs font-medium text-slate-600">Max per contact per day (0 = no limit)<input type="number" min={0} max={20} value={settingsDraft.maxPerContactPerDay} onChange={(e) => setSettingsDraft({ ...settingsDraft, maxPerContactPerDay: Number(e.target.value) })} className={field} /></label>
              <label className="text-xs font-medium text-slate-600">Skip if more than (minutes) late (0 = never)<input type="number" min={0} max={10080} value={settingsDraft.skipIfLateMinutes} onChange={(e) => setSettingsDraft({ ...settingsDraft, skipIfLateMinutes: Number(e.target.value) })} className={field} /></label>
              <label className="col-span-2 text-xs font-medium text-slate-600">Time zone<input value={settingsDraft.timezone} onChange={(e) => setSettingsDraft({ ...settingsDraft, timezone: e.target.value })} className={field} /></label>
            </div>
            <p className="text-xs text-slate-500">Outside these hours a reminder waits for the next morning, or is skipped if that would be too late.</p>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={settingsDraft.testMode} onChange={(e) => setSettingsDraft({ ...settingsDraft, testMode: e.target.checked })} /> Test mode: send every reminder to my number instead</label>
            {settingsDraft.testMode && (
              <label className="block text-xs font-medium text-slate-600">Your WhatsApp number (with country code)
                <input value={settingsDraft.testNumber ?? ""} onChange={(e) => setSettingsDraft({ ...settingsDraft, testNumber: e.target.value })} placeholder="+91 98765 43210" className={field} />
              </label>
            )}
            <div className="flex flex-wrap justify-end gap-1.5 border-t border-[var(--nx-border)] pt-2">
              <button type="button" onClick={() => settingsRef.current?.close()} className={control}>Cancel</button>
              <button type="button" onClick={() => void saveSettings()} className={primary}>Save</button>
            </div>
          </div>
        )}
      </dialog>
    </DashboardShell>
  );
}
