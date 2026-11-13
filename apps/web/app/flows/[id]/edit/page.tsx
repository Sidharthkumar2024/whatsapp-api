"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Rocket, Settings2 } from "lucide-react";
import { useAuth } from "../../../../src/hooks/useAuth";
import { DashboardShell } from "../../../../src/components/DashboardShell";
import { FlowSchedulePanel } from "../../../../src/components/FlowSchedulePanel";
import { FlowVersionsPanel, type VersionContent } from "../../../../src/components/FlowVersionsPanel";
import { api, ApiClientError } from "../../../../src/lib/api";
import {
  FlowEditor,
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
  { value: "keyword", label: "Keyword (WhatsApp)" },
  { value: "message_received", label: "Any inbound message" },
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
  const [keywords, setKeywords] = useState("");
  const [savingSettings, setSavingSettings] = useState(false);
  const [changingStatus, setChangingStatus] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [canvasRevision, setCanvasRevision] = useState(0);
  const [publishNote, setPublishNote] = useState("");
  const publishDialog = useRef<HTMLDialogElement>(null);

  function setSettings(content: VersionContent) {
    setTimeoutMinutes(content.timeoutMinutes);
    setFallbackMessage(content.fallbackMessage ?? "");
    setTrigger(content.trigger);
    setKeywords(content.triggerKeywords.join(", "));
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

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;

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
        <div className="p-10 text-sm text-slate-500">Loading flow…</div>
      </DashboardShell>
    );
  }

  const { isPublished } = flow;
  const draft = flow.draft ?? flow;
  const settingsDirty = trigger !== draft.trigger || keywords !== draft.triggerKeywords.join(", ") ||
    timeoutMinutes !== draft.timeoutMinutes || fallbackMessage !== (draft.fallbackMessage ?? "");

  const handleSave = async (nodes: NexaNode[], edges: NexaEdge[]) => {
    const updated = await api.patch<FlowDetail>(`/api/v1/flows/${flow.id}/draft`, {
      definition: { nodes, edges },
      expectedRevision: flow.editRevision,
    });
    setFlow(updated);
  };

  const saveSettings = async () => {
    if (!flow) return;
    setSavingSettings(true);
    setNotice(null);
    setActionError(null);
    try {
      const triggerKeywords = trigger === "scheduled_date" ? [] : keywords.split(",").map((k) => k.trim()).filter(Boolean);
      const updated = await api.patch<FlowDetail>(`/api/v1/flows/${flow.id}/draft`, {
        timeoutMinutes,
        fallbackMessage: fallbackMessage || null,
        trigger,
        triggerKeywords,
        expectedRevision: flow.editRevision,
      });
      setFlow(updated);
      const saved = updated.draft ?? updated;
      setTimeoutMinutes((current) => current === timeoutMinutes ? saved.timeoutMinutes : current);
      setFallbackMessage((current) => current === fallbackMessage ? saved.fallbackMessage ?? "" : current);
      setTrigger((current) => current === trigger ? saved.trigger : current);
      setKeywords((current) => current === keywords ? saved.triggerKeywords.join(", ") : current);
      setNotice("Draft settings saved.");
    } catch (e) {
      setActionError(e instanceof ApiClientError ? e.message : "Save failed");
    } finally {
      setSavingSettings(false);
    }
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
      <header className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Link href="/flows" aria-label="Back to flows" className="nx-workspace-button w-8 px-0">
            <ArrowLeft aria-hidden="true" className="h-4 w-4" />
          </Link>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
            <h1 className="break-words text-xl font-bold text-[#0f1f1a]">{flow.name}</h1>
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
            <p className="text-xs text-[#536760]">
            Trigger: <b>{flow.trigger}</b>
            {flow.triggerKeywords.length > 0 &&
              ` · keywords: ${flow.triggerKeywords.join(", ")}`}
            {flow.isActive ? " · active" : " · paused"}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
        {isPublished && (
          <button type="button" onClick={() => void unpublish()} disabled={changingStatus} className="nx-workspace-button">Unpublish</button>
        )}
        {isPublished && (
          <button type="button" onClick={() => void toggleActive()} disabled={changingStatus} className="nx-workspace-button">
            {flow.isActive ? "Pause flow" : "Activate flow"}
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

      <details className="mb-3">
        <summary className="nx-workspace-button w-fit cursor-pointer list-none [&::-webkit-details-marker]:hidden">
          <Settings2 aria-hidden="true" className="h-4 w-4" /> Trigger settings
        </summary>
        <div className="mt-2 flex flex-wrap items-end gap-3 rounded-[14px] border border-[#e3e8e6] bg-white p-3">
        <label className="text-xs font-medium text-slate-600">
          Trigger
          <select
            aria-label="Trigger"
            value={trigger}
            onChange={(e) => {
              const next = e.target.value;
              setTrigger(next);
              // Time triggers store their settings in the keyword list; start from valid defaults.
              if (next === "contact_date" && trigger !== "contact_date") setKeywords("birthday, 0, 10:00, yearly");
              if (next === "no_reply" && trigger !== "no_reply") setKeywords("24");
            }}
            className="mt-1 block w-48 rounded-md border border-slate-300 px-2 py-1.5 text-sm focus:border-emerald-500 focus:outline-none"
          >
            {FLOW_TRIGGERS.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        {trigger === "outside_business_hours" && (
          <p className="max-w-48 self-center text-xs text-slate-600">
            {user.role === "BUSINESS_ADMIN" ? (
              <>
                Enable and set your weekly schedule in{" "}
                <Link className="font-medium text-emerald-700 underline" href="/settings/business-hours">Business Hours</Link>.
              </>
            ) : "This trigger uses the weekly schedule set by your account admin."}
          </p>
        )}
        {(trigger === "keyword" || trigger === "tag_added") && (
          <label className="min-w-[12rem] flex-1 text-xs font-medium text-slate-600">
            {trigger === "tag_added" ? "Tags (comma-separated)" : "Keywords (comma-separated)"}
            <input
              value={keywords}
              onChange={(e) => setKeywords(e.target.value)}
              placeholder="book, price, vip"
              className="mt-1 block w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm focus:border-emerald-500 focus:outline-none"
            />
          </label>
        )}
        {trigger === "contact_date" && (() => {
          const [field = "", offset = "0", time = "10:00", repeat = "yearly"] = keywords.split(",").map((k) => k.trim());
          const write = (next: Partial<{ field: string; offset: string; time: string; repeat: string }>) => {
            const v = { field, offset, time, repeat, ...next };
            setKeywords([v.field, v.offset, v.time, v.repeat].join(", "));
          };
          const cls = "mt-1 block w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm";
          return (
            <div className="flex flex-1 flex-wrap items-end gap-2">
              <label className="min-w-[9rem] flex-1 text-xs font-medium text-slate-600">Contact field with the date
                <input value={field} onChange={(e) => write({ field: e.target.value.replace(/[^A-Za-z0-9_]/g, "") })} placeholder="birthday" className={cls} />
              </label>
              <label className="w-28 text-xs font-medium text-slate-600">Days before (−) / after (+)
                <input type="number" min={-365} max={365} value={offset} onChange={(e) => write({ offset: e.target.value || "0" })} className={cls} />
              </label>
              <label className="w-24 text-xs font-medium text-slate-600">At
                <input type="time" value={time} onChange={(e) => write({ time: e.target.value })} className={cls} />
              </label>
              <label className="w-28 text-xs font-medium text-slate-600">Repeat
                <select value={repeat} onChange={(e) => write({ repeat: e.target.value })} className={cls}>
                  <option value="yearly">Every year</option>
                  <option value="once">Once</option>
                </select>
              </label>
              <p className="basis-full text-xs text-slate-500">
                Dates as YYYY-MM-DD or DD/MM/YYYY in the contact field. Time uses your business hours time zone. Outside the 24-hour window, start with a template step.
              </p>
            </div>
          );
        })()}
        {trigger === "no_reply" && (
          <label className="w-48 text-xs font-medium text-slate-600">
            Hours without a reply
            <input type="number" min={1} max={720} value={keywords.split(",")[0]?.trim() || "24"}
              onChange={(e) => setKeywords(String(Math.min(720, Math.max(1, Number(e.target.value) || 1))))}
              className="mt-1 block w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
            <span className="mt-1 block font-normal text-slate-500">Runs once per silence, after our last message. After 24 hours, start with a template step.</span>
          </label>
        )}
        {trigger === "payment_failed" && (
          <p className="max-w-64 self-center text-xs text-slate-600">
            Runs when a live Razorpay payment link sent in a chat is cancelled or expires. Use it to resend the link or hand over to your team.
          </p>
        )}
        {trigger === "incoming_webhook" && (
          <label className="min-w-[12rem] flex-1 text-xs font-medium text-slate-600">
            Webhook name
            <input
              value={keywords}
              onChange={(e) => setKeywords(e.target.value)}
              placeholder="new_booking"
              maxLength={40}
              className="mt-1 block w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
            />
            <span className="mt-1 block">
              Use a name unique among your active flows. <Link href="/integrations/zapier" className="underline">Webhook setup</Link>
            </span>
          </label>
        )}
        <label className="text-xs font-medium text-slate-600">
          Bot timeout (minutes)
          <input
            type="number"
            min={1}
            max={1440}
            value={timeoutMinutes}
            onChange={(e) => setTimeoutMinutes(Number(e.target.value))}
            className="mt-1 block w-28 rounded-md border border-slate-300 px-2 py-1.5 text-sm focus:border-emerald-500 focus:outline-none"
          />
        </label>
        <label className="min-w-[16rem] flex-1 text-xs font-medium text-slate-600">
          Fallback message (sent when no node matches)
          <input
            value={fallbackMessage}
            onChange={(e) => setFallbackMessage(e.target.value)}
            placeholder="Sorry, I didn't get that. Type 'menu' to start over."
            className="mt-1 block w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm focus:border-emerald-500 focus:outline-none"
          />
        </label>
        <button
          onClick={() => void saveSettings()}
          disabled={savingSettings}
          className="nx-workspace-button nx-workspace-button-primary"
        >
          {savingSettings ? "Saving…" : "Save settings"}
        </button>
        </div>
      </details>
      <details className="mt-3 rounded-md border border-slate-200 bg-white p-3">
        <summary className="cursor-pointer text-sm font-semibold text-slate-800">Loop limits</summary>
        <p className="mt-2 text-xs text-slate-500">
          Stop a chat that keeps going round in circles. Applies right away to this chatbot, without publishing.
        </p>
        <div className="mt-2 flex flex-wrap items-end gap-3">
          <label className="text-xs font-medium text-slate-600">Steps per run (max 50)
            <input type="number" min={1} max={50} value={limits.maxSteps} onChange={(e) => setLimits({ ...limits, maxSteps: Number(e.target.value) })} className="mt-1 block w-24 rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
          </label>
          <label className="text-xs font-medium text-slate-600">Same step without a reply
            <input type="number" min={1} max={20} value={limits.maxStepVisits} placeholder="No limit" onChange={(e) => setLimits({ ...limits, maxStepVisits: e.target.value })} className="mt-1 block w-28 rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
          </label>
          <label className="text-xs font-medium text-slate-600">Jumps to other chatbots (max 5)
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
        <p className="mt-2 text-xs text-slate-500">&quot;Same step without a reply&quot; counts how often one step runs before the customer answers; a menu the customer keeps using is fine. Suggested: 3.</p>
        {limitsNote && <p role="status" className="mt-1 text-xs text-slate-700">{limitsNote}</p>}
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
        publishAction={(draftPending, getDefinition) => {
          const unsaved = draftPending || settingsDirty || savingSettings || changingStatus;
          return <>
            <FlowVersionsPanel flowId={flow.id} runtimeVersion={flow.runtimeVersion} isPublished={isPublished}
              isActive={flow.isActive} draftPending={unsaved} onApply={applyVersion}
              getDraft={() => ({ definition: getDefinition(), trigger, timeoutMinutes, fallbackMessage,
                triggerKeywords: keywords.split(",").map((value) => value.trim()).filter(Boolean) })} />
            <button type="button" onClick={() => { setPublishNote(""); setActionError(null); publishDialog.current?.showModal(); }}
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
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-950/40">
        <form onSubmit={publish}>
          <h2 id="publish-chatbot-title" className="text-base font-semibold">{isPublished ? "Publish chatbot changes" : "Publish chatbot"}</h2>
          <p className="mt-1 text-sm text-slate-600">Publishing saves a version for new runs. Conversations in progress keep their starting version.</p>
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
