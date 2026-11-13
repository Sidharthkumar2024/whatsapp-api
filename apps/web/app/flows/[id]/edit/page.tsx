"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, CalendarClock, PlayCircle, Link2, Rocket, ShoppingBag, Users, Zap } from "lucide-react";
import { useAuth } from "../../../../src/hooks/useAuth";
import { DashboardShell } from "../../../../src/components/DashboardShell";
import { FlowSchedulePanel } from "../../../../src/components/FlowSchedulePanel";
import { FlowVersionsPanel, type VersionContent } from "../../../../src/components/FlowVersionsPanel";
import { api, ApiClientError } from "../../../../src/lib/api";
import {
  ConditionGroupFields,
  FlowEditor,
  type FlowDefinition,
  type FlowPreview,
  type NexaEdge,
  type NexaNode,
} from "../../../../src/components/FlowEditor";

interface FlowDetail extends VersionContent {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  isPublished: boolean;
  draft: VersionContent | null;
  editRevision: number;
  runtimeVersion: number | null;
  runLimits?: { maxSteps?: number; maxStepVisits?: number | null; maxJumps?: number } | null;
}

interface NodeTypeMeta {
  type: string;
  label: string;
}

const FLOW_TRIGGERS = [
  { value: "message_received", label: "New message" },
  { value: "keyword", label: "Match keyword" },
  { value: "ad_referral", label: "Message from Click-to-WhatsApp ad" },
  { value: "first_message", label: "Contact’s first message to this number" },
  { value: "outside_business_hours", label: "Message outside business hours" },
  { value: "unmatched_message", label: "Unmatched inbound message" },
  { value: "lead_created", label: "Lead created" },
  { value: "lead_stage_changed", label: "Lead stage changed" },
  { value: "tag_added", label: "Tag added to contact" },
  { value: "form_submitted", label: "WhatsApp form submitted" },
  { value: "opt_in", label: "WhatsApp opt-in restored" },
  { value: "order_created", label: "Order created for a contact" },
  { value: "order_status_changed", label: "Order status changed" },
  { value: "payment_confirmed", label: "Razorpay payment confirmed" },
  { value: "shopify_order_created", label: "Shopify order created" },
  { value: "shopify_order_paid", label: "Shopify order paid" },
  { value: "shopify_order_fulfilled", label: "Shopify order fulfilled" },
  { value: "shopify_payment_failed", label: "Shopify payment failed" },
  { value: "woo_order_created", label: "WooCommerce new order" },
  { value: "woo_order_completed", label: "WooCommerce order completed" },
  { value: "incoming_webhook", label: "Incoming webhook" },
  { value: "scheduled_date", label: "Scheduled date and time" },
  { value: "appointment_booked", label: "Appointment booked" },
  { value: "contact_date", label: "Date on a contact (birthday, renewal…)" },
  { value: "no_reply", label: "Customer has not replied" },
  { value: "payment_failed", label: "Razorpay payment link failed or expired" },
  { value: "manual", label: "Manual / API only" },
] as const;
const TRIGGER_GROUPS = [
  { label: "Contacts & deals", icon: Users, values: ["lead_created", "lead_stage_changed", "tag_added", "opt_in"] },
  { label: "Orders & payments", icon: ShoppingBag, values: ["order_created", "order_status_changed", "payment_confirmed", "payment_failed", "shopify_order_created", "shopify_order_paid", "shopify_order_fulfilled", "shopify_payment_failed", "woo_order_created", "woo_order_completed"] },
  { label: "Dates & appointments", icon: CalendarClock, values: ["scheduled_date", "appointment_booked", "contact_date", "no_reply"] },
  { label: "Forms & webhooks", icon: Link2, values: ["form_submitted", "incoming_webhook"] },
  { label: "Manual", icon: PlayCircle, values: ["manual"] },
];
const triggerLabels = new Map<string, string>(FLOW_TRIGGERS.map(({ value, label }) => [value, label]));
const inboundTriggers = new Set<string>(["keyword", "message_received", "ad_referral", "first_message", "outside_business_hours", "unmatched_message"]);
const triggerField = "mt-1 block w-full rounded-lg border border-[var(--nx-border-strong)] bg-[var(--nx-surface)] px-2 py-1.5 text-sm text-[var(--nx-text)] outline-none focus:border-[var(--ag-green-strong)] focus:ring-1 focus:ring-[var(--ag-green-strong)]";

function regexMode(definition: FlowDefinition | null) {
  const starts = definition?.nodes.filter((node) => node.type === "START") ?? [];
  const options = (starts.find((node) => node.isEntry) ?? starts[0])?.config.triggerOptions as { keywordMatch?: unknown } | undefined;
  return options?.keywordMatch === "regex";
}

function formatTriggerKeywords(content: VersionContent) {
  return content.triggerKeywords.join(content.trigger === "keyword" && regexMode(content.definition) ? "\n" : ", ");
}

function readTriggerKeywords(trigger: string, keywords: string, definition: FlowDefinition | null) {
  if (!["keyword", "tag_added", "contact_date", "no_reply", "incoming_webhook"].includes(trigger)) return [];
  return keywords.split(trigger === "keyword" && regexMode(definition) ? "\n" : ",").map((value) => value.trim()).filter(Boolean);
}

export default function FlowEditPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id;
  const { user, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN"],
  });
  const [flow, setFlow] = useState<FlowDetail | null>(null);
  const [nodeTypes, setNodeTypes] = useState<NodeTypeMeta[]>([]);
  const [stepStats, setStepStats] = useState<Record<string, { reached: number; stopped: number }> | undefined>();
  const [err, setErr] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [timeoutMinutes, setTimeoutMinutes] = useState(5);
  // Loop limits (ADR-085): a live setting, saved straight away.
  const [limits, setLimits] = useState({ maxSteps: 50, maxStepVisits: "" as string, maxJumps: 5 });
  const [limitsNote, setLimitsNote] = useState<string | null>(null);
  const [fallbackMessage, setFallbackMessage] = useState("");
  const [trigger, setTrigger] = useState("keyword");
  const [triggerGroup, setTriggerGroup] = useState<string | null>(null);
  const [keywords, setKeywords] = useState("");
  const [changingStatus, setChangingStatus] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [canvasRevision, setCanvasRevision] = useState(0);
  const [publishNote, setPublishNote] = useState("");
  const publishDialog = useRef<HTMLDialogElement>(null);

  function setSettings(content: VersionContent) {
    setTimeoutMinutes(content.timeoutMinutes);
    setFallbackMessage(content.fallbackMessage ?? "");
    setTrigger(content.trigger);
    setKeywords(formatTriggerKeywords(content));
  }

  useEffect(() => {
    if (!user || !id) return;
    Promise.all([
      api.get<FlowDetail>(`/api/v1/flows/${id}`),
      api.get<NodeTypeMeta[]>("/api/v1/flows/node-types"),
    ])
      .then(([f, nt]) => {
        setFlow(f);
        setNodeTypes(nt);
        setLimits({
          maxSteps: f.runLimits?.maxSteps ?? 50,
          maxStepVisits: f.runLimits?.maxStepVisits == null ? "" : String(f.runLimits.maxStepVisits),
          maxJumps: f.runLimits?.maxJumps ?? 5,
        });
        setSettings(f.draft ?? f);
      })
      .catch((e) => setErr(e instanceof ApiClientError ? e.message : "Load failed"));
    // Stats are optional: the builder works without them.
    api.get<{ summary?: { stepStats?: Record<string, { reached: number; stopped: number }> }; stepStats?: Record<string, { reached: number; stopped: number }> }>(`/api/v1/flows/${id}/analytics`)
      .then((a) => setStepStats(a.summary?.stepStats ?? a.stepStats))
      .catch(() => setStepStats(undefined));
  }, [user, id]);

  if (loading || !user) return <div className="p-10 text-sm text-[var(--nx-muted)]">Loading…</div>;

  if (err) {
    return (
      <DashboardShell user={user} signOut={signOut}>
        <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {err}
        </div>
      </DashboardShell>
    );
  }

  if (!flow) {
    return (
      <DashboardShell user={user} signOut={signOut}>
        <div className="p-10 text-sm text-[var(--nx-muted)]">Loading flow…</div>
      </DashboardShell>
    );
  }

  const { isPublished } = flow;
  const draft = flow.draft ?? flow;
  const settingsDirty = trigger !== draft.trigger || keywords !== formatTriggerKeywords(draft) ||
    timeoutMinutes !== draft.timeoutMinutes || fallbackMessage !== (draft.fallbackMessage ?? "");

  const handleSave = async (nodes: NexaNode[], edges: NexaEdge[]) => {
    const definition = { nodes, edges };
    const updated = await api.patch<FlowDetail>(`/api/v1/flows/${flow.id}/draft`, {
      definition,
      ...(settingsDirty ? { timeoutMinutes, fallbackMessage: fallbackMessage || null, trigger, triggerKeywords: readTriggerKeywords(trigger, keywords, definition) } : {}),
      expectedRevision: flow.editRevision,
    });
    setFlow(updated);
    if (!settingsDirty) return;
    const saved = updated.draft ?? updated;
    setTimeoutMinutes((current) => current === timeoutMinutes ? saved.timeoutMinutes : current);
    setFallbackMessage((current) => current === fallbackMessage ? saved.fallbackMessage ?? "" : current);
    setTrigger((current) => current === trigger ? saved.trigger : current);
    setKeywords((current) => current === keywords ? formatTriggerKeywords(saved) : current);
    setNotice("Draft settings saved.");
  };

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!flow || changingStatus) return;
    setChangingStatus(true);
    setNotice(null);
    setActionError(null);
    try {
      const updated = await api.post<FlowDetail>(`/api/v1/flows/${flow.id}/publish`, {
        note: publishNote, expectedRevision: flow.editRevision,
      });
      setFlow(updated);
      setSettings(updated.draft ?? updated);
      publishDialog.current?.close();
      setNotice(`Version ${updated.runtimeVersion} published.`);
    } catch (e) {
      setActionError(e instanceof ApiClientError ? e.message : "Publish failed");
    } finally {
      setChangingStatus(false);
    }
  }

  const unpublish = async () => {
    setChangingStatus(true);
    setNotice(null);
    setActionError(null);
    try {
      const updated = await api.patch<Pick<FlowDetail, "isActive" | "isPublished" | "editRevision">>(`/api/v1/flows/${flow.id}`, {
        isPublished: false, isActive: false, expectedRevision: flow.editRevision,
      });
      setFlow((current) => current ? { ...current, isPublished: updated.isPublished, isActive: updated.isActive, editRevision: updated.editRevision } : current);
      setNotice("Chatbot unpublished.");
    } catch (e) {
      setActionError(e instanceof ApiClientError ? e.message : "Unpublish failed");
    } finally {
      setChangingStatus(false);
    }
  };

  const toggleActive = async () => {
    const isActive = !flow.isActive;
    setChangingStatus(true);
    setNotice(null);
    setActionError(null);
    try {
      const updated = await api.patch<Pick<FlowDetail, "editRevision">>(`/api/v1/flows/${flow.id}`, { isActive, expectedRevision: flow.editRevision });
      setFlow((current) => current ? { ...current, isActive, editRevision: updated.editRevision } : current);
      setNotice(isActive ? "Flow activated." : "Flow paused.");
    } catch (e) {
      setActionError(e instanceof ApiClientError ? e.message : "Unable to update flow activation.");
    } finally {
      setChangingStatus(false);
    }
  };

  async function applyVersion(version: number, action: "load" | "rollback") {
    if (!flow) return;
    const updated = await api.post<FlowDetail>(`/api/v1/flows/${flow.id}/versions/${version}/${action}`, { expectedRevision: flow.editRevision });
    setFlow(updated);
    setSettings(updated.draft ?? updated);
    setCanvasRevision((value) => value + 1);
    setNotice(action === "load" ? `Version ${version} loaded as a draft.` : `Version ${version} restored as version ${updated.runtimeVersion}.`);
  }

  const initialNodes = draft.definition?.nodes ?? [];
  const initialEdges = draft.definition?.edges ?? [];

  return (
    <DashboardShell user={user} signOut={signOut}>
      <header className="mb-2 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-2.5">
        <div className="flex min-w-0 items-center gap-3">
          <Link href="/chatbot" aria-label="Back to Automation" className="nx-workspace-button w-8 px-0">
            <ArrowLeft aria-hidden="true" className="h-4 w-4" />
          </Link>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
            <h1 className="break-words text-base font-semibold text-[var(--nx-text)]">{flow.name}</h1>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                isPublished
                  ? "bg-emerald-100 text-emerald-700"
                  : "bg-amber-100 text-amber-800"
              }`}
            >
              {isPublished ? `Published${flow.runtimeVersion ? ` · v${flow.runtimeVersion}` : ""}` : "Draft"}
            </span>
            {isPublished && flow.draft && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-800">Unpublished draft changes</span>}
            </div>
            <p className="text-xs text-[var(--nx-muted)]">
            Trigger: <b>{flow.trigger}</b>
            {flow.triggerKeywords.length > 0 &&
              ` · keywords: ${flow.triggerKeywords.join(", ")}`}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
        {isPublished && (
          <button type="button" onClick={() => void unpublish()} disabled={changingStatus} className="nx-workspace-button">Unpublish</button>
        )}
        {isPublished && (
          <button type="button" role="switch" aria-label="Flow active" aria-checked={flow.isActive} onClick={() => void toggleActive()} disabled={changingStatus}
            className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] px-2.5 text-sm font-medium text-[var(--nx-text)] hover:bg-[var(--nx-surface-raised)] aria-checked:border-[var(--ag-green-strong)] aria-checked:bg-[var(--nx-live-soft)] aria-checked:text-[var(--ag-green-strong)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ag-green-strong)] disabled:opacity-50">
            <span aria-hidden="true" className={`h-2 w-2 rounded-full ${flow.isActive ? "bg-[var(--nx-live)]" : "bg-[var(--nx-muted)]"}`} />
            {flow.isActive ? "On" : "Off"}
          </button>
        )}
        </div>
      </header>

      {notice && (
        <div role="status" className="mb-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs text-emerald-800">
          {notice}
        </div>
      )}
      {actionError && (
        <p role="alert" className="mb-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{actionError}</p>
      )}


      <details className="mt-3 rounded-md border border-slate-200 bg-white p-3">
        <summary className="cursor-pointer text-sm font-semibold text-[var(--nx-text)]">Loop limits</summary>
        <p className="mt-2 text-xs text-[var(--nx-muted)]">
          Stop a chat that keeps going round in circles. Applies right away to this chatbot, without publishing.
        </p>
        <div className="mt-2 flex flex-wrap items-end gap-3">
          <label className="text-xs font-medium text-[var(--nx-muted)]">Steps per run (max 50)
            <input type="number" min={1} max={50} value={limits.maxSteps} onChange={(e) => setLimits({ ...limits, maxSteps: Number(e.target.value) })} className="mt-1 block w-24 rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
          </label>
          <label className="text-xs font-medium text-[var(--nx-muted)]">Same step without a reply
            <input type="number" min={1} max={20} value={limits.maxStepVisits} placeholder="No limit" onChange={(e) => setLimits({ ...limits, maxStepVisits: e.target.value })} className="mt-1 block w-28 rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
          </label>
          <label className="text-xs font-medium text-[var(--nx-muted)]">Jumps to other chatbots (max 5)
            <input type="number" min={0} max={5} value={limits.maxJumps} onChange={(e) => setLimits({ ...limits, maxJumps: Number(e.target.value) })} className="mt-1 block w-24 rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
          </label>
          <button
            type="button"
            onClick={async () => {
              setLimitsNote(null);
              try {
                await api.patch(`/api/v1/flows/${id}`, {
                  runLimits: {
                    maxSteps: Math.min(Math.max(Math.floor(limits.maxSteps) || 50, 1), 50),
                    maxStepVisits: limits.maxStepVisits.trim() === "" ? null : Math.min(Math.max(Math.floor(Number(limits.maxStepVisits)) || 3, 1), 20),
                    maxJumps: Math.min(Math.max(Math.floor(limits.maxJumps) || 0, 0), 5),
                  },
                });
                setLimitsNote("Loop limits saved.");
              } catch (e) {
                setLimitsNote(e instanceof ApiClientError ? e.message : "Unable to save loop limits.");
              }
            }}
            className="nx-workspace-button"
          >
            Save loop limits
          </button>
        </div>
        <p className="mt-2 text-xs text-[var(--nx-muted)]">&quot;Same step without a reply&quot; counts how often one step runs before the customer answers; a menu the customer keeps using is fine. Suggested: 3.</p>
        {limitsNote && <p role="status" className="mt-1 text-xs text-[var(--nx-text)]">{limitsNote}</p>}
      </details>

      <FlowSchedulePanel key={flow.id} flowId={flow.id} configured={flow.trigger === "scheduled_date"}
        enabled={flow.trigger === "scheduled_date" && isPublished && flow.isActive} />

      <FlowEditor
        key={`${flow.id}:${canvasRevision}`}
        initialNodes={initialNodes}
        initialEdges={initialEdges}
        nodeTypes={nodeTypes}
        stepStats={stepStats}
        onSave={handleSave}
        triggerDirty={settingsDirty}
        triggerSummary={FLOW_TRIGGERS.find(({ value }) => value === trigger)?.label}
        triggerSettings={({ start, update, save, dirty, disabled }) => {
          const options = start?.config.triggerOptions && typeof start.config.triggerOptions === "object"
            ? start.config.triggerOptions as Record<string, unknown> : {};
          const chooseTrigger = (next: string) => {
            if (next === trigger) return;
            const groups = (options.conditions as { groups?: unknown[] } | undefined)?.groups;
            if (!inboundTriggers.has(next) && groups?.length) {
              if (!window.confirm("This trigger does not use inbound message conditions. Remove those conditions and switch triggers?")) return;
              const { conditions, ...remainingOptions } = options;
              update(remainingOptions);
            }
            setTrigger(next);
            if (next === "contact_date") setKeywords("birthday, 0, 10:00, yearly");
            else if (next === "no_reply") setKeywords("24");
            else setKeywords("");
          };
          return <div className="space-y-3">
            <div className="flex items-center gap-2 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] px-3 py-2.5">
              <Zap size={16} aria-hidden="true" className="shrink-0 text-[var(--ag-green-strong)]" />
              <div className="min-w-0">
                <p className="text-[11px] text-[var(--nx-muted)]">Starts when</p>
                <p className="break-words text-sm font-semibold text-[var(--nx-text)]">{triggerLabels.get(trigger) ?? trigger}</p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Message triggers">
              {FLOW_TRIGGERS.filter(({ value }) => inboundTriggers.has(value)).map(({ value, label }) => (
                <button key={value} type="button" aria-pressed={trigger === value} onClick={() => { chooseTrigger(value); setTriggerGroup(null); }}
                  className="nx-workspace-button min-h-9 min-w-0 justify-start px-2 text-start text-xs">
                  {label}
                </button>
              ))}
            </div>
            <details
              className="rounded-lg border border-[var(--nx-border)] px-2.5 py-2">
              <summary className="cursor-pointer text-xs font-medium text-[var(--nx-text)]">More triggers</summary>
              <div className="mt-2 grid grid-cols-2 gap-1.5" role="group" aria-label="Trigger categories">
                {TRIGGER_GROUPS.map(({ label, icon: Icon, values }) => {
                  const expanded = (triggerGroup ?? TRIGGER_GROUPS.find((group) => group.values.includes(trigger))?.label) === label;
                  return (
                    <button key={label} type="button" aria-pressed={expanded} onClick={() => setTriggerGroup(label)}
                      className="nx-workspace-button min-w-0 justify-start px-2 py-1.5 text-start text-xs">
                      <Icon size={14} aria-hidden="true" className="shrink-0" />
                      <span className="min-w-0 break-words">{label}</span>
                    </button>
                  );
                })}
              </div>
              <div role="group" aria-label="Triggers in this category" className="mt-2 grid gap-1.5">
                {(TRIGGER_GROUPS.find((group) => group.label === triggerGroup) ?? TRIGGER_GROUPS.find((group) => group.values.includes(trigger)))?.values.map((value) => (
                  <button key={value} type="button" aria-pressed={trigger === value} onClick={() => chooseTrigger(value)}
                    className="nx-workspace-button min-h-9 justify-start px-2 text-start text-xs">
                    {triggerLabels.get(value)}
                  </button>
                ))}
              </div>
            </details>
            {trigger === "keyword" && start && <label className="block text-xs font-medium text-[var(--nx-text)]">
              Keyword match
              <select className={triggerField} value={typeof options.keywordMatch === "string" ? options.keywordMatch : "legacy"}
                onChange={(event) => {
                  const next = event.target.value;
                  if ((options.keywordMatch === "regex") !== (next === "regex")) {
                    setKeywords((value) => value.split(options.keywordMatch === "regex" ? "\n" : ",").map((item) => item.trim()).filter(Boolean).join(next === "regex" ? "\n" : ", "));
                  }
                  update({ ...options, keywordMatch: next === "legacy" ? undefined : next });
                }}>
                <option value="legacy">Existing keyword behavior</option>
                <option value="exact">Exactly</option>
                <option value="contains">Contains</option>
                <option value="startsWith">Starts with</option>
                <option value="regex">Regex</option>
              </select>
            </label>}
            {trigger === "outside_business_hours" && (
              <p className="max-w-48 self-center text-xs text-[var(--nx-muted)]">
                {user.role === "BUSINESS_ADMIN" ? (
                  <>
                    Enable and set your weekly schedule in{" "}
                    <Link className="font-medium text-[var(--ag-green-strong)] underline" href="/settings/business-hours">Business Hours</Link>.
                  </>
                ) : "This trigger uses the weekly schedule set by your account admin."}
              </p>
            )}
            {trigger === "keyword" && options.keywordMatch === "regex" ? (
              <label className="block text-xs font-medium text-[var(--nx-text)]">Regex patterns, one per line
                <textarea rows={3} className={triggerField} value={keywords} onChange={(event) => setKeywords(event.target.value)} placeholder="^book\b" />
                <span className="mt-1 block text-[var(--nx-muted)]">Up to 20 patterns, 40 characters each. Backreferences and lookaround are unavailable in RE2.</span>
              </label>
            ) : (trigger === "keyword" || trigger === "tag_added") && (
              <label className="min-w-[12rem] flex-1 text-xs font-medium text-[var(--nx-muted)]">
                {trigger === "tag_added" ? "Tags (comma-separated)" : "Keywords (comma-separated)"}
                <input
                  value={keywords}
                  onChange={(e) => setKeywords(e.target.value)}
                  placeholder="book, price, vip"
                  className={triggerField}
                />
              </label>
            )}
            {trigger === "contact_date" && (() => {
              const [field = "", offset = "0", time = "10:00", repeat = "yearly"] = keywords.split(",").map((k) => k.trim());
              const write = (next: Partial<{ field: string; offset: string; time: string; repeat: string }>) => {
                const v = { field, offset, time, repeat, ...next };
                setKeywords([v.field, v.offset, v.time, v.repeat].join(", "));
              };
              const cls = triggerField;
              return (
                <div className="flex flex-1 flex-wrap items-end gap-2">
                  <label className="min-w-[9rem] flex-1 text-xs font-medium text-[var(--nx-muted)]">Contact field with the date
                    <input value={field} onChange={(e) => write({ field: e.target.value.replace(/[^A-Za-z0-9_]/g, "") })} placeholder="birthday" className={cls} />
                  </label>
                  <label className="w-28 text-xs font-medium text-[var(--nx-muted)]">Days before (−) / after (+)
                    <input type="number" min={-365} max={365} value={offset} onChange={(e) => write({ offset: e.target.value || "0" })} className={cls} />
                  </label>
                  <label className="w-24 text-xs font-medium text-[var(--nx-muted)]">At
                    <input type="time" value={time} onChange={(e) => write({ time: e.target.value })} className={cls} />
                  </label>
                  <label className="w-28 text-xs font-medium text-[var(--nx-muted)]">Repeat
                    <select value={repeat} onChange={(e) => write({ repeat: e.target.value })} className={cls}>
                      <option value="yearly">Every year</option>
                      <option value="once">Once</option>
                    </select>
                  </label>
                  <p className="basis-full text-xs text-[var(--nx-muted)]">
                    Dates as YYYY-MM-DD or DD/MM/YYYY in the contact field. Time uses your business hours time zone. Outside the 24-hour window, start with a template step.
                  </p>
                </div>
              );
            })()}
            {trigger === "no_reply" && (
              <label className="w-48 text-xs font-medium text-[var(--nx-muted)]">
                Hours without a reply
                <input type="number" min={1} max={720} value={keywords.split(",")[0]?.trim() || "24"}
                  onChange={(e) => setKeywords(String(Math.min(720, Math.max(1, Number(e.target.value) || 1))))}
                  className={triggerField} />
                <span className="mt-1 block font-normal text-[var(--nx-muted)]">Runs once per silence, after our last message. After 24 hours, start with a template step.</span>
              </label>
            )}
            {trigger === "payment_failed" && (
              <p className="max-w-64 self-center text-xs text-[var(--nx-muted)]">
                Runs when a live Razorpay payment link sent in a chat is cancelled or expires. Use it to resend the link or hand over to your team.
              </p>
            )}
            {trigger === "incoming_webhook" && (
              <label className="min-w-[12rem] flex-1 text-xs font-medium text-[var(--nx-muted)]">
                Webhook name
                <input
                  value={keywords}
                  onChange={(e) => setKeywords(e.target.value)}
                  placeholder="new_booking"
                  maxLength={40}
                  className={triggerField}
                />
                <span className="mt-1 block">
                  Use a name unique among your active flows. <Link href="/integrations/zapier" className="underline">Webhook setup</Link>
                </span>
              </label>
            )}
            {start && inboundTriggers.has(trigger) && <ConditionGroupFields value={options.conditions} onChange={(conditions) => update({ ...options, conditions })} />}
            <label className="block text-xs font-medium text-[var(--nx-muted)]">
              Bot timeout (minutes)
              <input
                type="number"
                min={1}
                max={1440}
                value={timeoutMinutes}
                onChange={(e) => setTimeoutMinutes(Number(e.target.value))}
                className={triggerField}
              />
            </label>
            <label className="min-w-[16rem] flex-1 text-xs font-medium text-[var(--nx-muted)]">
              Fallback message (sent when no node matches)
              <input
                value={fallbackMessage}
                onChange={(e) => setFallbackMessage(e.target.value)}
                placeholder="Sorry, I didn't get that. Type 'menu' to start over."
                className={triggerField}
              />
            </label>
            <button type="button" onClick={() => void save()} disabled={disabled || (!dirty && !settingsDirty)}
              className="nx-workspace-button nx-workspace-button-primary">Save settings</button>
          </div>;
        }}
        publishAction={(draftPending, getDefinition) => {
          const unsaved = draftPending || settingsDirty || changingStatus;
          return <>
            <FlowVersionsPanel flowId={flow.id} runtimeVersion={flow.runtimeVersion} isPublished={isPublished}
              isActive={flow.isActive} draftPending={unsaved} onApply={applyVersion}
              getDraft={() => {
                const definition = getDefinition();
                return { definition, trigger, timeoutMinutes, fallbackMessage, triggerKeywords: readTriggerKeywords(trigger, keywords, definition) };
              }} />
            <button type="button" aria-haspopup="dialog" onClick={() => { setPublishNote(""); setActionError(null); publishDialog.current?.showModal(); }}
              disabled={unsaved || (isPublished && !flow.draft)}
              title={unsaved ? "Save the draft and settings before publishing" : undefined}
              className="nx-workspace-button nx-workspace-button-primary">
              <Rocket aria-hidden="true" className="h-4 w-4" /> {isPublished ? "Publish changes" : "Publish"}
            </button>
          </>;
        }}
        onTest={(triggerText, definition, replies) => api.post<FlowPreview>(
          `/api/v1/flows/${flow.id}/test-run`,
          { triggerText, definition, replies },
        )}
      />
      <dialog ref={publishDialog} aria-labelledby="publish-chatbot-title" onCancel={(event) => { if (changingStatus) event.preventDefault(); }}
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 text-[var(--nx-text)] shadow-xl backdrop:bg-slate-950/55">
        <form onSubmit={publish}>
          <h2 id="publish-chatbot-title" className="text-base font-semibold">{isPublished ? "Publish chatbot changes" : "Publish chatbot"}</h2>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">Publishing saves a version for new runs. Conversations in progress keep their starting version.</p>
          <label className="mt-3 block text-sm font-medium">
            What changed? (optional)
            <textarea value={publishNote} onChange={(event) => setPublishNote(event.target.value)} maxLength={500} rows={3}
              className="nx-workspace-field mt-1 block w-full" />
          </label>
          {actionError && <p role="alert" className="mt-2 text-sm text-red-800">{actionError}</p>}
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" disabled={changingStatus} onClick={() => publishDialog.current?.close()} className="nx-workspace-button">Cancel</button>
            <button type="submit" disabled={changingStatus} className="nx-workspace-button nx-workspace-button-primary">{changingStatus ? "Publishing…" : "Publish version"}</button>
          </div>
        </form>
      </dialog>
    </DashboardShell>
  );
}
