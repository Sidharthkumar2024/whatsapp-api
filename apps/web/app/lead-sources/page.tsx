"use client";

// Lead sources (ADR-107): a private URL per portal or form, what happens when
// a lead arrives, and the leads received.

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { PortalLoading } from "../../src/components/PortalLoading";
import { ArrowLeft, Check, Copy, Magnet, Plus, RefreshCw, Trash2 } from "lucide-react";
import Link from "next/link";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { IntegrationLogo } from "../../src/components/IntegrationLogo";
import { api, ApiClientError } from "../../src/lib/api";

const KINDS: Record<string, { label: string; how: string }> = {
  "99ACRES": { label: "99acres", how: "Ask your 99acres account manager to send each new lead to this URL." },
  MAGICBRICKS: { label: "MagicBricks", how: "Ask your MagicBricks account manager to send each new lead to this URL." },
  HOUSING: { label: "Housing.com", how: "Ask your Housing.com account manager to send each new lead to this URL." },
  JUSTDIAL: { label: "JustDial", how: "Ask your JustDial account manager to call this URL for each lead." },
  INDIAMART: { label: "IndiaMART", how: "In IndiaMART Lead Manager, open Import/Export Leads, then Push API, and paste this URL. You can also save your CRM key below as a back-up." },
  SULEKHA: { label: "Sulekha", how: "Ask your Sulekha account manager to send each new lead to this URL." },
  COMMONFLOOR: { label: "CommonFloor", how: "Check with CommonFloor whether your account can send leads to a URL." },
  FACEBOOK_LEADS: { label: "Facebook Lead Ads", how: "In Zapier, Make or Pabbly, choose Facebook Lead Ads as the trigger and post each lead to this URL." },
  WEBSITE_FORM: { label: "Website form", how: "Post your form to this URL as JSON or form data, with name and phone fields." },
  OTHER: { label: "Other", how: "Any tool that can call a web address can send leads here as JSON, XML or form data." },
};
const PARAMS = [["name", "Lead name"], ["phone", "Lead phone"], ["email", "Email"], ["project", "Project or product"], ["city", "City"], ["budget", "Budget"], ["message", "Message"], ["source", "Source name"]] as const;
const PATHS = [["name", "Name"], ["phone", "Phone"], ["email", "Email"], ["project", "Project or product"], ["city", "City"], ["budget", "Budget"], ["message", "Message"], ["externalId", "Lead ID"]] as const;
const STATUS: Record<string, string> = { RECEIVED: "Waiting", PROCESSING: "Working", DONE: "Done", PARTIAL: "Needs attention", DUPLICATE: "Duplicate", UNUSABLE: "Not usable" };
const PULL: Record<string, string> = { WAITING: "First fetch is waiting to start.", OK: "Working. New leads are checked every five minutes.", KEY_REJECTED: "IndiaMART did not accept this key. Paste a new one.", SLOWED: "IndiaMART asked to slow down. The next try is in 15 minutes.", UNAVAILABLE: "IndiaMART did not answer. The next try is in 15 minutes." };

type TemplateAction = { templateId: string; params: string[] };
interface Actions {
  tag: string | null; template: (TemplateAction & { dailyLimit: number }) | null; agentIds: string[]; dealStageId: string | null; flowId: string | null;
  notify: boolean; remindHours: number | null; agentAlert: (TemplateAction & { phones: string[] }) | null;
}
interface Source {
  id: string; kind: string; name: string; wabaNumberId: string | null; enabled: boolean; fieldPaths: Record<string, string>; actions: Actions;
  dedupeDays: number; consent: boolean; lastLeadAt: string | null; pull: { keyHint: string | null; status: string | null };
}
interface Lead {
  id: string; status: string; isTest: boolean; name: string | null; phone: string | null; detail: string | null; createdAt: string; conversationId: string | null;
  fields: Record<string, string>; raw: unknown; results: Array<{ step: string; ok: boolean; detail: string }>; source: { name: string; kind: string };
}
interface Summary { sources: Array<{ sourceId: string; today: number; week: number; month: number; duplicates: number; unusable: number }>; response: { median: number | null; p90: number | null; waiting: number } }
interface Template { id: string; name: string; status: string; bodyText: string; category: string; templateType?: string | null }
interface Options {
  templates: Template[]; numbers: Array<{ id: string; label: string | null; displayPhoneNumber: string | null; isPrimary: boolean; status: string }>;
  members: Array<{ id: string; name: string | null; email: string; role: string }>; flows: Array<{ id: string; name: string; isActive: boolean; whatsappEnabled?: boolean }>;
  pipelines: Array<{ id: string; name: string; stages: Array<{ id: string; name: string; kind: string }> }>;
}
const NO_OPTIONS: Options = { templates: [], numbers: [], members: [], flows: [], pipelines: [] };

const button = "nx-workspace-button min-h-10";
const primary = "nx-workspace-button nx-workspace-button-primary min-h-10";
const field = "nx-workspace-field mt-1 block min-h-10 w-full";
const card = "nx-surface p-4 sm:p-5";
const muted = "text-sm leading-6 text-[var(--nx-muted)]";
const problem = (error: unknown, fallback: string) => error instanceof ApiClientError ? error.message : fallback;
const variables = (body: string) => new Set([...body.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((match) => match[1])).size;
const when = (value: string) => new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
const duration = (seconds: number | null) => seconds === null ? "—" : seconds < 60 ? `${seconds}s` : seconds < 3600 ? `${Math.round(seconds / 60)} min` : `${(seconds / 3600).toFixed(1)} h`;
const numberLabel = (number: Options["numbers"][number]) => [number.label, number.displayPhoneNumber].filter(Boolean).join(" · ") || "WhatsApp number";

function Toggle({ checked, onChange, title, help, children }: { checked: boolean; onChange: (on: boolean) => void; title: string; help: string; children?: ReactNode }) {
  return <div className="border-t border-[var(--nx-border)] py-4 first:border-t-0">
    <label className="flex cursor-pointer items-start gap-3">
      <input type="checkbox" className="mt-1 size-4 accent-emerald-700" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span><span className="block text-sm font-semibold text-[var(--nx-text)]">{title}</span><span className="block text-xs leading-5 text-[var(--nx-muted)]">{help}</span></span>
    </label>
    {checked && children && <div className="mt-3 space-y-3 pl-7">{children}</div>}
  </div>;
}

function TemplateFields({ label, value, templates, onChange }: { label: string; value: TemplateAction; templates: Template[]; onChange: (next: TemplateAction) => void }) {
  const chosen = templates.find((template) => template.id === value.templateId);
  return <>
    <label className="block text-sm font-medium">{label}
      <select required className={field} value={value.templateId} onChange={(event) => {
        const count = variables(templates.find((template) => template.id === event.target.value)?.bodyText ?? "");
        onChange({ templateId: event.target.value, params: Array.from({ length: count }, (_, index) => value.params[index] ?? (index === 0 ? "name" : "project")) });
      }}>
        <option value="">Choose an approved template</option>
        {templates.map((template) => <option key={template.id} value={template.id}>{template.name} ({template.category.toLowerCase()})</option>)}
      </select>
    </label>
    {!templates.length && <p className={muted}>No approved template yet. <Link className="font-semibold underline" href="/templates/create">Create one</Link></p>}
    {chosen && <p className="whitespace-pre-wrap rounded-lg bg-[var(--nx-surface-raised)] p-3 text-xs leading-5 text-[var(--nx-muted)]">{chosen.bodyText}</p>}
    {value.params.map((param, index) => <label key={index} className="block text-sm font-medium">Variable {index + 1}
      <select className={field} value={param} onChange={(event) => onChange({ ...value, params: value.params.map((old, at) => at === index ? event.target.value : old) })}>
        {PARAMS.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
      </select>
    </label>)}
  </>;
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState<"" | "copied" | "failed">("");
  return <button type="button" className={button} onClick={async () => {
    try { await navigator.clipboard.writeText(text); setState("copied"); } catch { setState("failed"); }
  }}>{state === "copied" ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}<span aria-live="polite">{state === "copied" ? "Copied" : state === "failed" ? "Copy failed. Select the text" : label}</span></button>;
}

function SourceEditor({ source, options, onBack, onSaved, onDeleted }: { source: Source; options: Options; onBack: () => void; onSaved: (next: Source) => void; onDeleted: () => void }) {
  const [draft, setDraft] = useState(source);
  const [url, setUrl] = useState("");
  const [phone, setPhone] = useState("");
  const [key, setKey] = useState("");
  const [preview, setPreview] = useState<{ fields: Record<string, string>; lead?: Lead | null } | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const kind = KINDS[source.kind] ?? KINDS.OTHER;
  const actions = draft.actions;
  const path = `/api/v1/lead-sources/${encodeURIComponent(source.id)}`;
  const act = (next: Partial<Actions>) => setDraft((old) => ({ ...old, actions: { ...old.actions, ...next } }));
  const agents = options.members.filter((member) => member.role === "AGENT" || member.role === "TEAM_LEAD");
  const stages = options.pipelines.flatMap((pipeline) => pipeline.stages.filter((stage) => stage.kind === "OPEN").map((stage) => ({ id: stage.id, label: `${pipeline.name} · ${stage.name}` })));
  const flows = options.flows.filter((flow) => flow.isActive && flow.whatsappEnabled !== false);
  const message = `Hello, please send each new lead for our account to the address below as soon as it arrives. It accepts JSON, XML, form data or a web address with the lead details, and answers 200 when a lead is received.\n\n${url}\n\nPlease keep this address private and send one test lead first.`;

  async function run(name: string, work: () => Promise<void>, fallback: string) {
    if (busy) return;
    setBusy(name); setError(""); setNotice("");
    try { await work(); } catch (cause) { setError(problem(cause, fallback)); } finally { setBusy(""); }
  }
  const save = (event: FormEvent) => {
    event.preventDefault();
    void run("save", async () => {
      const { name, wabaNumberId, enabled, dedupeDays, consent, fieldPaths } = draft;
      const saved = await api.put<Source>(path, { name, wabaNumberId, enabled, dedupeDays, consent, fieldPaths, actions });
      setDraft(saved); onSaved(saved); setNotice("Saved.");
    }, "Unable to save this lead source.");
  };

  return <div className="space-y-5">
    <button type="button" className={button} onClick={onBack}><ArrowLeft size={16} aria-hidden="true" /> All lead sources</button>
    <header><h1 className="text-2xl font-semibold text-[var(--nx-text)]">{source.name}</h1><p className={muted}>{kind.label}</p></header>
    {error && <p role="alert" className="rounded-lg border border-rose-300 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    {notice && <p role="status" className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</p>}

    <section className={`${card} space-y-3`} aria-labelledby="lead-url-heading">
      <h2 id="lead-url-heading" className="font-semibold">Private URL</h2>
      <p className={muted}>{kind.how} Treat it like a password: anyone who has it can add leads.</p>
      {url ? <>
        <code className="block break-all rounded-lg bg-[var(--nx-surface-raised)] p-3 text-sm">{url}</code>
        <div className="flex flex-wrap gap-2"><CopyButton text={url} label="Copy URL" /><CopyButton text={message} label="Copy message for the portal" /></div>
      </> : <button type="button" className={primary} disabled={Boolean(busy)} onClick={() => void run("url", async () => setUrl((await api.post<{ url: string }>(`${path}/url`, {})).url), "Unable to show the URL.")}>Show URL</button>}
      <button type="button" className={button} disabled={Boolean(busy)} onClick={() => {
        if (!window.confirm("Make a new URL? The current one stops working right away.")) return;
        void run("rotate", async () => { setUrl((await api.post<{ url: string }>(`${path}/rotate`, {})).url); setNotice("New URL ready. Give it to the portal; the old one no longer works."); }, "Unable to make a new URL.");
      }}><RefreshCw size={16} aria-hidden="true" /> New URL</button>
    </section>

    <section className={`${card} space-y-3`} aria-labelledby="lead-test-heading">
      <h2 id="lead-test-heading" className="font-semibold">Test lead</h2>
      <p className={muted}>Leave the phone empty to check how fields are read; nothing is saved or sent. Enter your own number to run the saved actions for real. Normal message charges apply.</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="block text-sm font-medium">Your WhatsApp number (optional)<input type="tel" className={field} value={phone} maxLength={30} placeholder="+91 98100 00000" onChange={(event) => setPhone(event.target.value)} /></label>
        <button type="button" className={button} disabled={Boolean(busy)} onClick={() => void run("test", async () => setPreview(await api.post(`${path}/test`, { phone: phone.trim() || null })), "The test lead could not run.")}>{busy === "test" ? "Testing…" : phone.trim() ? "Run test lead" : "Check fields"}</button>
      </div>
      {preview && <div role="status" className="rounded-lg bg-[var(--nx-surface-raised)] p-3 text-sm">
        <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-2">{PATHS.filter(([name]) => preview.fields[name]).map(([name, text]) => <div key={name}><dt className="inline text-[var(--nx-muted)]">{text}: </dt><dd className="inline">{preview.fields[name]}</dd></div>)}</dl>
        {preview.lead && <Steps results={preview.lead.results} />}
      </div>}
    </section>

    <form onSubmit={save} className="space-y-5">
      <section className={`${card} grid gap-4 sm:grid-cols-2`} aria-label="Basics">
        <label className="block text-sm font-medium">Name<input required maxLength={120} className={field} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></label>
        <label className="block text-sm font-medium">Leads land on
          <select className={field} value={draft.wabaNumberId ?? ""} onChange={(event) => setDraft({ ...draft, wabaNumberId: event.target.value || null })}>
            <option value="">Main WhatsApp number</option>
            {options.numbers.filter((number) => !number.isPrimary && number.status === "ACTIVE").map((number) => <option key={number.id} value={number.id}>{numberLabel(number)}</option>)}
          </select>
        </label>
        <label className="block text-sm font-medium">Ignore the same phone for (days)<input type="number" min={0} max={90} required className={field} value={draft.dedupeDays} onChange={(event) => setDraft({ ...draft, dedupeDays: Number(event.target.value) })} /></label>
        <label className="flex items-start gap-3 self-end text-sm"><input type="checkbox" className="mt-1 size-4 accent-emerald-700" checked={draft.enabled} onChange={(event) => setDraft({ ...draft, enabled: event.target.checked })} /><span className="font-medium">Accept leads from this source</span></label>
        <label className="flex items-start gap-3 text-sm sm:col-span-2"><input type="checkbox" className="mt-1 size-4 accent-emerald-700" checked={draft.consent} onChange={(event) => setDraft({ ...draft, consent: event.target.checked })} /><span><span className="font-medium">Leads agreed to WhatsApp messages</span><span className="block text-xs leading-5 text-[var(--nx-muted)]">Turn this on only if the form asks for that consent. It never changes someone who opted out.</span></span></label>
      </section>

      <section className={card} aria-labelledby="lead-actions-heading">
        <h2 id="lead-actions-heading" className="font-semibold">When a lead arrives</h2>
        <p className={`${muted} mb-2`}>The contact is saved and the lead details are added to the chat as a private note. Then:</p>
        <Toggle checked={actions.template !== null} onChange={(on) => act({ template: on ? { templateId: "", params: [], dailyLimit: 200 } : null })} title="Send a WhatsApp template" help="One approved message to the lead. Opted-out contacts are skipped.">
          {actions.template && <><TemplateFields label="Template for the lead" value={actions.template} templates={options.templates} onChange={(next) => act({ template: { ...actions.template!, ...next } })} />
            <label className="block text-sm font-medium">Most messages in 24 hours<input type="number" min={1} max={10000} required className={field} value={actions.template.dailyLimit} onChange={(event) => act({ template: { ...actions.template!, dailyLimit: Number(event.target.value) } })} /></label></>}
        </Toggle>
        <Toggle checked={actions.tag !== null} onChange={(on) => act({ tag: on ? kind.label : null })} title="Tag the contact" help="Chatbots and reminders that start on this tag also start.">
          <label className="block text-sm font-medium">Tag<input required maxLength={60} className={field} value={actions.tag ?? ""} onChange={(event) => act({ tag: event.target.value })} /></label>
        </Toggle>
        <fieldset className="border-t border-[var(--nx-border)] py-4">
          <legend className="float-left text-sm font-semibold">Give the chat to an agent</legend>
          <p className="clear-both text-xs leading-5 text-[var(--nx-muted)]">Tick one or more. Available agents take turns. Leave all empty to keep the chat unassigned.</p>
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2">{agents.map((agent) => <label key={agent.id} className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-emerald-700" checked={actions.agentIds.includes(agent.id)} onChange={(event) => act({ agentIds: event.target.checked ? [...actions.agentIds, agent.id] : actions.agentIds.filter((id) => id !== agent.id) })} />{agent.name || agent.email}</label>)}
            {!agents.length && <p className={muted}>No agents yet.</p>}</div>
        </fieldset>
        <Toggle checked={actions.dealStageId !== null} onChange={(on) => act({ dealStageId: on ? stages[0]?.id ?? "" : null })} title="Add a deal to the pipeline" help="Skipped when the contact already has an open deal there.">
          <label className="block text-sm font-medium">Stage<select required className={field} value={actions.dealStageId ?? ""} onChange={(event) => act({ dealStageId: event.target.value })}><option value="">Choose a stage</option>{stages.map((stage) => <option key={stage.id} value={stage.id}>{stage.label}</option>)}</select></label>
        </Toggle>
        <Toggle checked={actions.flowId !== null} onChange={(on) => act({ flowId: on ? "" : null })} title="Start a chatbot" help="The lead has not written to you yet, so the chatbot's first message must be a template.">
          <label className="block text-sm font-medium">Chatbot<select required className={field} value={actions.flowId ?? ""} onChange={(event) => act({ flowId: event.target.value })}><option value="">Choose a published chatbot</option>{flows.map((flow) => <option key={flow.id} value={flow.id}>{flow.name}</option>)}</select></label>
        </Toggle>
        <Toggle checked={actions.notify} onChange={(notify) => act({ notify })} title="Notify in the app" help="Goes to the assigned agent, or to admins when nobody is assigned." />
        <Toggle checked={actions.remindHours !== null} onChange={(on) => act({ remindHours: on ? 2 : null })} title="Remind if nobody replies" help="Only a reply written by your team counts.">
          <label className="block text-sm font-medium">Hours<input type="number" min={1} max={168} required className={field} value={actions.remindHours ?? 2} onChange={(event) => act({ remindHours: Number(event.target.value) })} /></label>
        </Toggle>
        <Toggle checked={actions.agentAlert !== null} onChange={(on) => act({ agentAlert: on ? { templateId: "", params: [], phones: [""] } : null })} title="WhatsApp alert to your team" help="Sends an approved template to the team numbers you enter. Normal message charges apply.">
          {actions.agentAlert && <><TemplateFields label="Template for your team" value={actions.agentAlert} templates={options.templates} onChange={(next) => act({ agentAlert: { ...actions.agentAlert!, ...next } })} />
            <label className="block text-sm font-medium">Team numbers, separated by commas (up to 5)<input required className={field} value={actions.agentAlert.phones.join(",")} placeholder="+91 98100 00000" onChange={(event) => act({ agentAlert: { ...actions.agentAlert!, phones: event.target.value.split(",") } })} /></label></>}
        </Toggle>
      </section>

      <details className={card}><summary className="cursor-pointer font-semibold">Fields: when one comes out empty</summary>
        <p className={`${muted} mt-2`}>The usual field names are read automatically. If one is missing, type where it is, with dots between levels, such as customer.mobile.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">{PATHS.map(([name, text]) => <label key={name} className="block text-sm font-medium">{text}<input maxLength={120} className={field} value={draft.fieldPaths[name] ?? ""} placeholder="Automatic" onChange={(event) => setDraft({ ...draft, fieldPaths: { ...draft.fieldPaths, [name]: event.target.value } })} /></label>)}</div>
      </details>
      <button type="submit" className={primary} disabled={Boolean(busy)}>{busy === "save" ? "Saving…" : "Save changes"}</button>
    </form>

    {source.kind === "INDIAMART" && <section className={`${card} space-y-3`} aria-labelledby="indiamart-heading">
      <h2 id="indiamart-heading" className="font-semibold">Fetch with your IndiaMART key</h2>
      <p className={muted}>A back-up for leads the push missed. In IndiaMART Lead Manager, open Import/Export Leads, then Pull API, and generate a key. A lead that arrives both ways is kept once.</p>
      {source.pull.keyHint && <p className="text-sm">Key ending {source.pull.keyHint}. {PULL[source.pull.status ?? "WAITING"]}</p>}
      <div className="flex flex-wrap items-end gap-2">
        <label className="block text-sm font-medium">CRM key<input type="password" autoComplete="off" className={field} value={key} onChange={(event) => setKey(event.target.value)} /></label>
        <button type="button" className={button} disabled={Boolean(busy) || key.trim().length < 8} onClick={() => void run("key", async () => { onSaved(await api.put<Source>(`${path}/indiamart-key`, { key: key.trim() })); setKey(""); setNotice("Key saved. The first fetch starts within a minute."); }, "Unable to save the key.")}>Save key</button>
        {source.pull.keyHint && <button type="button" className={button} disabled={Boolean(busy)} onClick={() => void run("key", async () => { onSaved(await api.put<Source>(`${path}/indiamart-key`, { key: null })); setNotice("Key removed."); }, "Unable to remove the key.")}>Remove key</button>}
      </div>
    </section>}

    <button type="button" className={`${button} text-rose-700`} disabled={Boolean(busy)} onClick={() => {
      if (!window.confirm(`Delete "${source.name}" and its lead log? Contacts and chats stay. This can't be undone.`)) return;
      void run("delete", async () => { await api.delete(path); onDeleted(); }, "Unable to delete this lead source.");
    }}><Trash2 size={16} aria-hidden="true" /> Delete lead source</button>
  </div>;
}

function Steps({ results }: { results: Lead["results"] }) {
  return <ul className="mt-2 space-y-1 text-sm">{results.map((result) => <li key={result.step} className={result.ok ? "" : "text-rose-700 dark:text-rose-300"}>{result.ok ? "Done" : "Not done"}: {result.detail}</li>)}</ul>;
}

function LeadSources() {
  const [sources, setSources] = useState<Source[] | null>(null);
  const [limit, setLimit] = useState(0);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [leads, setLeads] = useState<Lead[] | null>(null);
  const [options, setOptions] = useState<Options>(NO_OPTIONS);
  const [openId, setOpenId] = useState<string | null>(null);
  const [filter, setFilter] = useState({ sourceId: "", problems: false, days: 30 });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState({ kind: "", name: "", wabaNumberId: "" });
  const dialog = useRef<HTMLDialogElement>(null);

  const load = useCallback(async () => {
    try {
      const [list, totals] = await Promise.all([api.get<{ sources: Source[]; limit: number }>("/api/v1/lead-sources"), api.get<Summary>("/api/v1/lead-sources/summary")]);
      setSources(list.sources); setLimit(list.limit); setSummary(totals); setError("");
    } catch (cause) { setError(problem(cause, "Unable to load lead sources.")); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    // A missing permission or product hides that choice, never the whole page.
    const get = <T,>(path: string, empty: T) => api.get<T>(path).catch(() => empty);
    void Promise.all([
      get<Template[]>("/api/v1/templates", []), get<Options["numbers"]>("/api/v1/whatsapp/numbers", []), get<{ members: Options["members"] }>("/api/v1/teams/members", { members: [] }),
      get<Options["flows"]>("/api/v1/flows", []), get<Options["pipelines"]>("/api/v1/pipelines", []),
    ]).then(([templates, numbers, roster, flows, pipelines]) => setOptions({ templates: templates.filter((item) => item.status === "APPROVED" && item.templateType !== "LIMITED_TIME_OFFER"), numbers, members: roster.members, flows, pipelines }));
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ days: String(filter.days), problems: String(filter.problems), ...(filter.sourceId ? { sourceId: filter.sourceId } : {}) });
    void api.get<Lead[]>(`/api/v1/lead-sources/leads?${query}`, { signal: controller.signal }).then(setLeads)
      .catch((cause) => { if (!controller.signal.aborted) setError(problem(cause, "Unable to load leads.")); });
    return () => controller.abort();
  }, [filter, openId]);

  const open = sources?.find((source) => source.id === openId);
  if (open) return <SourceEditor key={open.id} source={open} options={options} onBack={() => { setOpenId(null); void load(); }}
    onSaved={(next) => setSources((old) => old?.map((source) => source.id === next.id ? next : source) ?? null)} onDeleted={() => { setOpenId(null); void load(); }} />;

  const full = Boolean(limit) && (sources?.length ?? 0) >= limit;
  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError("");
    try {
      const created = await api.post<Source>("/api/v1/lead-sources", { kind: adding.kind, name: adding.name.trim(), wabaNumberId: adding.wabaNumberId || null });
      setSources((old) => [...(old ?? []), created]); dialog.current?.close(); setAdding({ kind: "", name: "", wabaNumberId: "" }); setOpenId(created.id);
    } catch (cause) { dialog.current?.close(); setError(problem(cause, "Unable to add this lead source.")); } finally { setBusy(false); }
  };

  return <div className="space-y-6">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div><h1 className="text-2xl font-semibold text-[var(--nx-text)]">Lead sources</h1>
        <p className={`${muted} max-w-2xl`}>Bring enquiries from property portals, directories and forms into your contacts, then message, assign and follow up automatically.</p></div>
      <button type="button" className={primary} disabled={!sources || full} onClick={() => dialog.current?.showModal()}><Plus size={16} aria-hidden="true" /> Add lead source</button>
    </header>
    {error && <p role="alert" className="rounded-lg border border-rose-300 bg-rose-50 p-3 text-sm text-rose-800">{error} <button type="button" className="font-semibold underline" onClick={() => void load()}>Try again</button></p>}

    {!sources ? !error && <p role="status" className={muted}>Loading lead sources…</p> : !sources.length ? <section className={`${card} py-14 text-center`}>
      <Magnet className="mx-auto text-emerald-700" size={30} aria-hidden="true" /><h2 className="mt-3 font-semibold">Add your first lead source</h2>
      <p className={`${muted} mx-auto max-w-lg`}>You get a private URL to give the portal. It works with 99acres, MagicBricks, Housing.com, JustDial, IndiaMART, Sulekha, CommonFloor, Facebook Lead Ads and your own forms, when they can send leads for your account.</p>
    </section> : <>
      {summary && <dl className="grid gap-3 sm:grid-cols-3">{[["Typical first reply", duration(summary.response.median)], ["9 in 10 answered within", duration(summary.response.p90)], ["Waiting for a first message", String(summary.response.waiting)]].map(([label, value]) => <div key={label} className={card}><dt className="text-xs text-[var(--nx-muted)]">{label}</dt><dd className="mt-1 text-2xl font-semibold tabular-nums">{value}</dd><dd className="text-xs text-[var(--nx-muted)]">Last 30 days</dd></div>)}</dl>}
      <div className="nx-surface relative overflow-x-auto" tabIndex={0} role="region" aria-label="Lead sources"><table className="w-full min-w-[720px] text-left text-sm">
        <thead className="text-xs text-[var(--nx-muted)]"><tr>{["Source", "Today", "7 days", "30 days", "Duplicates", "Not usable", ""].map((title) => <th key={title} scope="col" className="px-4 py-3 font-medium">{title || <span className="sr-only">Actions</span>}</th>)}</tr></thead>
        <tbody>{sources.map((source) => { const row = summary?.sources.find((item) => item.sourceId === source.id); return <tr key={source.id} className="border-t border-[var(--nx-border)]">
          <th scope="row" className="px-4 py-3 font-medium"><span className="float-left mr-3"><IntegrationLogo name={source.kind} small /></span>{source.name}<span className="block text-xs font-normal text-[var(--nx-muted)]">{KINDS[source.kind]?.label ?? "Other"} · {source.enabled ? "On" : "Off"}</span></th>
          {[row?.today, row?.week, row?.month, row?.duplicates, row?.unusable].map((value, index) => <td key={index} className="px-4 py-3 tabular-nums">{value ?? 0}</td>)}
          <td className="px-4 py-3"><button type="button" className={button} aria-label={`Set up ${source.name}`} onClick={() => setOpenId(source.id)}>Set up</button></td>
        </tr>; })}</tbody></table></div>

      <section className={card} aria-labelledby="recent-leads-heading">
        <div className="flex flex-wrap items-end justify-between gap-3"><h2 id="recent-leads-heading" className="font-semibold">Recent leads</h2>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <select aria-label="Filter by source" className="nx-workspace-field min-h-10" value={filter.sourceId} onChange={(event) => setFilter({ ...filter, sourceId: event.target.value })}><option value="">All sources</option>{sources.map((source) => <option key={source.id} value={source.id}>{source.name}</option>)}</select>
            <select aria-label="Period" className="nx-workspace-field min-h-10" value={filter.days} onChange={(event) => setFilter({ ...filter, days: Number(event.target.value) })}>{[7, 30, 90].map((days) => <option key={days} value={days}>{days} days</option>)}</select>
            <label className="flex min-h-10 items-center gap-2"><input type="checkbox" className="size-4 accent-emerald-700" checked={filter.problems} onChange={(event) => setFilter({ ...filter, problems: event.target.checked })} />Problems only</label>
          </div></div>
        {!leads ? <p role="status" className={`${muted} mt-3`}>Loading leads…</p> : !leads.length ? <p className={`${muted} mt-3`}>No leads for this choice.</p> : <ul className="mt-3 divide-y divide-[var(--nx-border)]">{leads.map((lead) => <li key={lead.id}><details>
          <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 py-3 text-sm"><span><span className="font-medium">{lead.name || "Unnamed lead"}</span> <span className="text-[var(--nx-muted)]">{lead.phone ?? "No phone"} · {lead.source.name}{lead.isTest ? " · Test" : ""}</span></span><span className="text-[var(--nx-muted)]">{STATUS[lead.status] ?? lead.status} · {when(lead.createdAt)}</span></summary>
          <div className="space-y-2 pb-4 text-sm">{lead.detail && <p>{lead.detail}</p>}<Steps results={lead.results} />
            {lead.conversationId && <Link className={button} href={`/inbox?conversation=${encodeURIComponent(lead.conversationId)}`}>Open chat</Link>}
            {lead.raw ? <><p className="text-xs text-[var(--nx-muted)]">Lead as received, kept for 30 days</p><pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-[var(--nx-surface-raised)] p-3 text-xs">{JSON.stringify(lead.raw, null, 2)}</pre></> : null}</div>
        </details></li>)}</ul>}
      </section>
    </>}
    {full && <p className={muted}>You are using all {limit} lead sources.</p>}

    <dialog ref={dialog} aria-labelledby="add-lead-source-heading" className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 text-[var(--nx-text)] backdrop:bg-black/50">
      <form onSubmit={add} className="space-y-4"><h2 id="add-lead-source-heading" className="text-lg font-semibold">Add a lead source</h2>
        <fieldset><legend className="text-sm font-medium">Where do the leads come from?</legend><div className="mt-2 grid grid-cols-2 gap-2">{Object.entries(KINDS).map(([kind, { label }]) => <label key={kind} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-[var(--nx-border)] px-3 text-sm has-checked:border-emerald-700"><input type="radio" name="lead-kind" required className="accent-emerald-700" checked={adding.kind === kind} onChange={() => setAdding((old) => ({ ...old, kind, name: !old.name || old.name === KINDS[old.kind]?.label ? label : old.name }))} /><IntegrationLogo name={kind} small />{label}</label>)}</div></fieldset>
        <label className="block text-sm font-medium">Name<input required maxLength={120} className={field} value={adding.name} onChange={(event) => setAdding({ ...adding, name: event.target.value })} /></label>
        <label className="block text-sm font-medium">Leads land on<select className={field} value={adding.wabaNumberId} onChange={(event) => setAdding({ ...adding, wabaNumberId: event.target.value })}><option value="">Main WhatsApp number</option>{options.numbers.filter((number) => !number.isPrimary && number.status === "ACTIVE").map((number) => <option key={number.id} value={number.id}>{numberLabel(number)}</option>)}</select></label>
        <div className="flex justify-end gap-2"><button type="button" className={button} onClick={() => dialog.current?.close()}>Cancel</button><button type="submit" className={primary} disabled={busy}>{busy ? "Adding…" : "Add"}</button></div>
      </form>
    </dialog>
  </div>;
}

export default function LeadSourcesPage() {
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN"] });
  if (loading || !user) return <PortalLoading />;
  return <DashboardShell user={user} features={features} signOut={signOut}><LeadSources key={user.id} /></DashboardShell>;
}
