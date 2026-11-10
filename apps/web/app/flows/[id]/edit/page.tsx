"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Rocket, Settings2 } from "lucide-react";
import { useAuth } from "../../../../src/hooks/useAuth";
import { DashboardShell } from "../../../../src/components/DashboardShell";
import { FlowSchedulePanel } from "../../../../src/components/FlowSchedulePanel";
import { api, ApiClientError } from "../../../../src/lib/api";
import {
  FlowEditor,
  type FlowPreview,
  type NexaEdge,
  type NexaNode,
} from "../../../../src/components/FlowEditor";

interface FlowDetail {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  isPublished: boolean;
  timeoutMinutes: number;
  fallbackMessage: string | null;
  trigger: string;
  triggerKeywords: string[];
  definition: { nodes: NexaNode[]; edges?: NexaEdge[] } | null;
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
  { value: "payment_confirmed", label: "Razorpay payment confirmed on status refresh" },
  { value: "shopify_order_created", label: "Shopify order created" },
  { value: "shopify_order_paid", label: "Shopify order paid" },
  { value: "incoming_webhook", label: "Incoming webhook" },
  { value: "scheduled_date", label: "Scheduled date and time" },
  { value: "appointment_booked", label: "Appointment booked" },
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
  const [err, setErr] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [timeoutMinutes, setTimeoutMinutes] = useState(5);
  const [fallbackMessage, setFallbackMessage] = useState("");
  const [isPublished, setIsPublished] = useState(false);
  const [trigger, setTrigger] = useState("keyword");
  const [keywords, setKeywords] = useState("");
  const [savingSettings, setSavingSettings] = useState(false);
  const [changingStatus, setChangingStatus] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!user || !id) return;
    Promise.all([
      api.get<FlowDetail>(`/api/v1/flows/${id}`),
      api.get<NodeTypeMeta[]>("/api/v1/flows/node-types"),
    ])
      .then(([f, nt]) => {
        setFlow(f);
        setNodeTypes(nt);
        setTimeoutMinutes(f.timeoutMinutes ?? 5);
        setFallbackMessage(f.fallbackMessage ?? "");
        setIsPublished(f.isPublished ?? false);
        setTrigger(f.trigger ?? "keyword");
        setKeywords(f.triggerKeywords.join(", "));
      })
      .catch((e) => setErr(e instanceof ApiClientError ? e.message : "Load failed"));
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

  const handleSave = async (nodes: NexaNode[], edges: NexaEdge[]) => {
    await api.patch(`/api/v1/flows/${flow.id}`, {
      definition: { nodes, edges },
    });
  };

  const saveSettings = async () => {
    if (!flow) return;
    setSavingSettings(true);
    setNotice(null);
    setActionError(null);
    try {
      const triggerKeywords = trigger === "scheduled_date" ? [] : keywords.split(",").map((k) => k.trim()).filter(Boolean);
      await api.patch(`/api/v1/flows/${flow.id}`, {
        timeoutMinutes,
        fallbackMessage,
        trigger,
        triggerKeywords,
      });
      setFlow((current) => current ? { ...current, trigger, triggerKeywords } : current);
      setNotice("Settings saved.");
    } catch (e) {
      setActionError(e instanceof ApiClientError ? e.message : "Save failed");
    } finally {
      setSavingSettings(false);
    }
  };

  const togglePublish = async () => {
    if (!flow) return;
    const next = !isPublished;
    setChangingStatus(true);
    setNotice(null);
    setActionError(null);
    try {
      await api.patch(`/api/v1/flows/${flow.id}`, { isPublished: next });
      setIsPublished(next);
      setNotice(next ? "Published." : "Moved back to draft.");
    } catch (e) {
      setActionError(e instanceof ApiClientError ? e.message : "Publish failed");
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
      await api.patch(`/api/v1/flows/${flow.id}`, { isActive });
      setFlow((current) => current ? { ...current, isActive } : current);
      setNotice(isActive ? "Flow activated." : "Flow paused.");
    } catch (e) {
      setActionError(e instanceof ApiClientError ? e.message : "Unable to update flow activation.");
    } finally {
      setChangingStatus(false);
    }
  };

  const initialNodes = flow.definition?.nodes ?? [];
  const initialEdges = flow.definition?.edges ?? [];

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
              {isPublished ? "Published" : "Draft"}
            </span>
            </div>
            <p className="text-xs text-[#536760]">
            Trigger: <b>{flow.trigger}</b>
            {flow.triggerKeywords.length > 0 &&
              ` · keywords: ${flow.triggerKeywords.join(", ")}`}
            {flow.isActive ? " · active" : " · paused"}
            </p>
          </div>
        </div>
        {flow.trigger === "scheduled_date" && (
          <button type="button" onClick={() => void toggleActive()} disabled={changingStatus} className="nx-workspace-button">
            {flow.isActive ? "Pause flow" : "Activate flow"}
          </button>
        )}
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
            onChange={(e) => setTrigger(e.target.value)}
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
            ) : "This trigger uses the weekly schedule set by your workspace admin."}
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

      <FlowSchedulePanel key={flow.id} flowId={flow.id} configured={flow.trigger === "scheduled_date"}
        enabled={flow.trigger === "scheduled_date" && isPublished && flow.isActive} />

      <FlowEditor
        key={flow.id}
        initialNodes={initialNodes}
        initialEdges={initialEdges}
        nodeTypes={nodeTypes}
        isPublished={isPublished}
        onSave={handleSave}
        publishAction={(draftPending) => (
          <button
            type="button"
            onClick={() => void togglePublish()}
            disabled={changingStatus || (!isPublished && draftPending)}
            title={!isPublished && draftPending ? "Save the draft before publishing" : undefined}
            className={`nx-workspace-button ${isPublished ? "" : "nx-workspace-button-primary"}`}
          >
            <Rocket aria-hidden="true" className="h-4 w-4" /> {isPublished ? "Unpublish" : "Publish"}
          </button>
        )}
        onTest={(triggerText, definition) => api.post<FlowPreview>(
          `/api/v1/flows/${flow.id}/test-run`,
          { triggerText, definition },
        )}
      />
    </DashboardShell>
  );
}
