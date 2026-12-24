"use client";

import { useEffect, useState } from "react";
import { PortalLoading } from "../../src/components/PortalLoading";
import Link from "next/link";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";
import { plainWords } from "../../src/lib/utils";

interface FlowSummary {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  isPublished: boolean;
  whatsappEnabled?: boolean;
  nativeBindings?: Array<{ channel: "INSTAGRAM" | "FACEBOOK" | "WEBCHAT" }>;
  timeoutMinutes: number;
  interactions: number;
  trigger: string;
  triggerKeywords: string[];
  updatedAt: string;
}

interface FlowTemplate {
  slug: string;
  name: string;
  industry: string;
  description: string | null;
}

interface FlowDetail extends FlowSummary {
  definition: { nodes: unknown[]; edges?: unknown[] } | null;
  nodes: string;
}

interface FlowRun {
  id: string;
  status: string;
  startedAt: string;
  completedAt: string | null;
  resumeAt: string | null;
  currentNodeId: string | null;
  contactId: string | null;
  context: string;
  trail: string;
  error: string | null;
}

interface FlowPreview {
  status: "COMPLETED" | "PAUSED" | "FAILED";
  steps: Array<{ nodeId: string; label: string; detail?: string }>;
  error?: string;
}

interface GeneratedFlowResult extends FlowSummary {
  aiUsed: boolean;
  aiFallbackReason?: string;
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
  { value: "shopify_order_fulfilled", label: "Shopify order fulfilled" },
  { value: "shopify_payment_failed", label: "Shopify payment failed" },
  { value: "woo_order_created", label: "WooCommerce new order" },
  { value: "woo_order_completed", label: "WooCommerce order completed" },
  { value: "woo_order_cancelled", label: "WooCommerce order cancelled" },
  { value: "shopify_order_cancelled", label: "Shopify order cancelled" },
  { value: "cod_order_created", label: "Cash on delivery order" },
  { value: "calendly_booked", label: "Calendly booking" },
  { value: "calendly_cancelled", label: "Calendly cancellation" },
  { value: "incoming_webhook", label: "Incoming webhook" },
  { value: "scheduled_date", label: "Scheduled date and time" },
  { value: "appointment_booked", label: "Appointment booked" },
  { value: "contact_date", label: "Date on a contact (birthday, renewal…)" },
  { value: "no_reply", label: "Customer has not replied" },
  { value: "payment_failed", label: "Razorpay payment link failed or expired" },
  { value: "manual", label: "Manual / API only" },
] as const;

const STARTER_FLOW = {
  name: "Price inquiry auto-reply",
  description: "Replies when a customer asks about prices.",
  trigger: "keyword" as const,
  triggerKeywords: ["prices", "price", "pricing"],
  isActive: false,
  definition: {
    nodes: [
      { id: "start", type: "START", isEntry: true, config: {}, next: "reply" },
      {
        id: "reply",
        type: "MESSAGE",
        config: {
          text:
            "Hi! Our service prices: Haircut Rs 800, Spa Rs 1500. Reply BOOK to schedule.",
        },
        next: "tag",
      },
      { id: "tag", type: "ADD_TAG", config: { tag: "price_inquiry" }, next: "done" },
      { id: "done", type: "END", config: {} },
    ],
  },
};

export default function FlowsPage() {
  const { user, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN"],
  });
  const [flows, setFlows] = useState<FlowSummary[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<FlowDetail | null>(null);
  const [runs, setRuns] = useState<FlowRun[]>([]);
  const [busy, setBusy] = useState(false);
  const [testRunStatus, setTestRunStatus] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ flowId: string; result: FlowPreview } | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [sampleMessage, setSampleMessage] = useState("");
  const [templates, setTemplates] = useState<FlowTemplate[]>([]);
  const [installing, setInstalling] = useState<string | null>(null);
  const [triggerDraft, setTriggerDraft] = useState("");
  const [keywordsDraft, setKeywordsDraft] = useState("");
  const [savingTrigger, setSavingTrigger] = useState(false);
  const [promptDraft, setPromptDraft] = useState(
    "When someone asks for pricing, reply with a helpful message, tag them, and create a lead",
  );
  const [generating, setGenerating] = useState(false);

  async function refresh() {
    try {
      const list = await api.get<FlowSummary[]>("/api/v1/flows");
      setFlows(list);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Load failed");
    }
  }

  async function loadTemplates() {
    try {
      const list = await api.get<FlowTemplate[]>("/api/v1/flow-templates");
      setTemplates(list);
    } catch {
      setTemplates([]);
    }
  }

  async function installTemplate(slug: string) {
    setInstalling(slug);
    setErr(null);
    try {
      const res = await api.post<{ flowId: string; name: string }>(
        `/api/v1/flow-templates/${slug}/install`,
        {},
      );
      await refresh();
      setSelectedId(res.flowId);
      setTestRunStatus(`Installed “${res.name}” (inactive — activate when ready).`);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Install failed");
    } finally {
      setInstalling(null);
    }
  }

  async function loadDetail(id: string, signal?: AbortSignal) {
    try {
      const [d, r] = await Promise.all([
        api.get<FlowDetail>(`/api/v1/flows/${id}`, { signal }),
        api.get<FlowRun[]>(`/api/v1/flows/${id}/runs`, { signal }),
      ]);
      if (signal?.aborted) return;
      setDetail(d);
      setRuns(r);
      setTriggerDraft(d.trigger);
      setKeywordsDraft(d.triggerKeywords.join(", "));
    } catch (e) {
      if (signal?.aborted) return;
      setErr(e instanceof ApiClientError ? e.message : "Detail load failed");
    }
  }

  useEffect(() => {
    if (user) {
      void refresh();
      void loadTemplates();
    }
  }, [user]);

  useEffect(() => {
    if (!selectedId) return;
    const controller = new AbortController();
    void loadDetail(selectedId, controller.signal);
    return () => controller.abort();
  }, [selectedId]);

  async function saveTriggerSettings() {
    if (!detail) return;
    setSavingTrigger(true);
    setErr(null);
    try {
      const triggerKeywords = keywordsDraft
        .split(",")
        .map((k) => k.trim())
        .filter(Boolean);
      await api.patch(`/api/v1/flows/${detail.id}`, {
        trigger: triggerDraft,
        triggerKeywords,
      });
      await refresh();
      await loadDetail(detail.id);
      setTestRunStatus("Trigger settings saved.");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Save failed");
    } finally {
      setSavingTrigger(false);
    }
  }

  async function toggleActive(f: FlowSummary) {
    try {
      await api.patch(`/api/v1/flows/${f.id}`, { isActive: !f.isActive });
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Toggle failed");
    }
  }

  async function createStarter() {
    setBusy(true);
    setErr(null);
    try {
      const created = await api.post<{ id: string }>("/api/v1/flows", STARTER_FLOW);
      await refresh();
      setSelectedId(created.id);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Create failed");
    } finally {
      setBusy(false);
    }
  }

  async function generateFromPrompt() {
    if (promptDraft.trim().length < 10) return;
    setGenerating(true);
    setErr(null);
    setTestRunStatus(null);
    try {
      const created = await api.post<GeneratedFlowResult>("/api/v1/flows/generate", {
        prompt: promptDraft.trim(),
        useAi: true,
      });
      await refresh();
      setSelectedId(created.id);
      setTestRunStatus(
        created.aiUsed
          ? `Generated “${created.name}” with AI.`
          : `Generated “${created.name}” with rules${created.aiFallbackReason ? ` (${created.aiFallbackReason})` : ""}.`,
      );
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Generate failed");
    } finally {
      setGenerating(false);
    }
  }

  async function remove(id: string) {
    if (!confirm("Delete this flow? Running flow instances will not be affected."))
      return;
    try {
      await api.delete(`/api/v1/flows/${id}`);
      if (selectedId === id) {
        setSelectedId(null);
        setDetail(null);
      }
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Delete failed");
    }
  }

  async function testRun() {
    const flowId = detail?.id;
    if (!flowId || flowId !== selectedId) return;
    setPreviewing(true);
    setPreview(null);
    setTestRunStatus(null);
    try {
      const result = await api.post<FlowPreview>(
        `/api/v1/flows/${flowId}/test-run`,
        { triggerText: sampleMessage },
      );
      setPreview({ flowId, result });
    } catch (e) {
      setPreview({ flowId, result: {
        status: "FAILED",
        steps: [],
        error: e instanceof ApiClientError ? e.message : "Could not preview this flow.",
      } });
    } finally {
      setPreviewing(false);
    }
  }

  const selectedPreview = preview && preview.flowId === detail?.id ? preview.result : null;

  if (loading || !user) return <PortalLoading />;

  return (
    <DashboardShell user={user} signOut={signOut}>
      <header className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Flows</h1>
          <p className="text-sm text-slate-500">
            Trigger automations when customers send WhatsApp messages. Inbound
            keyword → message reply, tag, AI response, agent transfer, webhook.
          </p>
        </div>
        <button
          onClick={createStarter}
          disabled={busy}
          className="nx-workspace-button nx-workspace-button-primary min-h-10 rounded-xl px-4"
        >
          {busy ? "Creating…" : "+ Starter flow"}
        </button>
      </header>

      {err && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {err}
        </div>
      )}

      <section className="mb-8 rounded-xl border border-emerald-200 bg-emerald-50/60 p-5">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
          <div className="max-w-2xl">
            <h2 className="text-sm font-semibold text-slate-900">
              Build a flow from plain English
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Describe the WhatsApp automation. Nexadly will create an inactive
              draft you can open in the visual editor.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void generateFromPrompt()}
            disabled={generating || promptDraft.trim().length < 10}
            className="nx-workspace-button nx-workspace-button-primary min-h-10 rounded-xl px-4"
          >
            {generating ? "Generating..." : "Generate flow"}
          </button>
        </div>
        <textarea
          value={promptDraft}
          onChange={(e) => setPromptDraft(e.target.value)}
          rows={3}
          className="mt-4 w-full resize-none rounded-xl border border-emerald-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
          placeholder="Example: When someone says BOOK, ask for date and time, tag booking_interest, then create a lead."
        />
      </section>

      {templates.length > 0 && (
        <section className="mb-8 rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">Marketplace templates</h2>
          <p className="mt-1 text-xs text-slate-500">
            Install a pre-built flow, then edit and activate it.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {templates.map((t) => (
              <div
                key={t.slug}
                className="rounded-xl border border-slate-100 p-3 text-sm"
              >
                <div className="font-medium">{t.name}</div>
                <div className="text-xs capitalize text-slate-500">{t.industry.replaceAll("-", " ")}</div>
                {t.description && (
                  <p className="mt-1 line-clamp-2 text-xs text-slate-600">{t.description}</p>
                )}
                <button
                  type="button"
                  disabled={installing === t.slug}
                  onClick={() => installTemplate(t.slug)}
                  className="nx-workspace-button mt-2 min-h-8 rounded-lg px-3 text-xs"
                >
                  {installing === t.slug ? "Installing…" : "Install"}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="space-y-4">
        {/* Bots table — reference Bot list layout */}
        {flows.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-sm text-slate-500">
            No bots yet. Generate one above, install a template, or tap "+ Starter
            flow" to create a price-inquiry auto-reply you can edit.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-left text-xs uppercase tracking-wide text-slate-500">
                  <th className="px-4 py-3 font-medium">Bot Name</th>
                  <th className="px-4 py-3 font-medium">Interactions</th>
                  <th className="px-4 py-3 font-medium">Channels</th>
                  <th className="px-4 py-3 font-medium">Bot Timeout</th>
                  <th className="px-4 py-3 font-medium">State</th>
                  <th className="px-4 py-3 font-medium">Active</th>
                  <th className="px-4 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {flows.map((f) => (
                  <tr
                    key={f.id}
                    className={`border-b border-slate-50 last:border-0 ${
                      selectedId === f.id ? "bg-emerald-50/50" : "hover:bg-slate-50"
                    }`}
                  >
                    <td className="px-4 py-3">
                      <button
                        onClick={() => setSelectedId(f.id)}
                        className="font-medium text-emerald-700 hover:underline"
                      >
                        {f.name}
                      </button>
                      {f.triggerKeywords.length > 0 && (
                        <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                          /{f.triggerKeywords.slice(0, 3).join(", /")}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{f.interactions ?? 0}</td>
                    <td className="px-4 py-3 text-slate-600">{[
                      ...(f.whatsappEnabled !== false ? ["WhatsApp"] : []),
                      ...Array.from(new Set((f.nativeBindings ?? []).map(row => ({ INSTAGRAM: "Instagram", FACEBOOK: "Messenger", WEBCHAT: "Website chat" })[row.channel]))),
                    ].join(", ") || "None enabled"}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                      ⏱ {f.timeoutMinutes} Minutes
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                          f.isPublished
                            ? "bg-emerald-100 text-emerald-700"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {f.isPublished ? "PUBLISHED" : "DRAFT"}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={f.isActive}
                        onClick={() => toggleActive(f)}
                        title={f.isActive ? "Active" : "Inactive"}
                        className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                          f.isActive ? "bg-emerald-500" : "bg-slate-300"
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                            f.isActive ? "translate-x-4" : "translate-x-0.5"
                          }`}
                        />
                      </button>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <Link
                          href={`/flows/${f.id}/edit`}
                          className="rounded p-1 text-slate-500 hover:bg-slate-100"
                          title="Edit"
                        >
                          ✎
                        </Link>
                        <Link
                          href={`/flows/${f.id}/analytics`}
                          className="rounded p-1 text-slate-500 hover:bg-slate-100"
                          title="Analytics"
                        >
                          📊
                        </Link>
                        <button
                          onClick={() => setSelectedId(f.id)}
                          className="rounded p-1 text-slate-500 hover:bg-slate-100"
                          title="Details"
                        >
                          ⌄
                        </button>
                        <button
                          onClick={() => remove(f.id)}
                          className="rounded p-1 text-red-500 hover:bg-red-50"
                          title="Delete"
                        >
                          🗑
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Detail panel (selected bot) */}
        <div>
          {detail && detail.id === selectedId ? (
            <div className="space-y-4">
              <div className="rounded-lg border border-slate-200 bg-white p-5">
                <div className="flex items-start justify-between">
                  <div>
                    <h2 className="text-lg font-semibold">{detail.name}</h2>
                    <p className="text-sm text-slate-500">{detail.description}</p>
                  </div>
                  <div className="flex gap-2">
                    <Link
                      href={`/flows/${detail.id}/edit`}
                      className="nx-workspace-button nx-workspace-button-primary min-h-8 rounded-lg px-3 text-xs"
                    >
                      ✎ Edit
                    </Link>
                    <button
                      onClick={() => toggleActive(detail)}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                        detail.isActive
                          ? "border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                          : "bg-emerald-600 text-white hover:bg-emerald-700"
                      }`}
                    >
                      {detail.isActive ? "Deactivate" : "Activate"}
                    </button>
                    <button
                      onClick={() => remove(detail.id)}
                      className="rounded-md border border-red-300 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
                    >
                      Delete
                    </button>
                  </div>
                </div>
                {testRunStatus && (
                  <div className="mt-3 rounded-md border border-emerald-200 bg-emerald-50 p-2 text-xs text-emerald-800">
                    {testRunStatus}
                  </div>
                )}

                <div className="mt-4 rounded-md border border-slate-100 bg-slate-50 p-4">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Flow simulator</h3>
                  <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(event) => {
                    event.preventDefault();
                    void testRun();
                  }}>
                    <label className="min-w-40 flex-1 text-sm text-slate-600">
                      Sample incoming message
                      <input
                        className="mt-1 block w-full rounded border border-slate-200 px-2 py-1.5"
                        value={sampleMessage}
                        maxLength={2000}
                        onChange={(event) => setSampleMessage(event.target.value)}
                      />
                    </label>
                    <button disabled={previewing} className="nx-workspace-button min-h-8 rounded-lg px-3 text-xs">
                      {previewing ? "Previewing…" : "Preview flow"}
                    </button>
                  </form>
                  {selectedPreview && (
                    <div className="mt-3 text-sm" aria-live="polite">
                      <p className="font-medium text-slate-800">
                        {selectedPreview.status === "COMPLETED" ? "Preview completed" : selectedPreview.status === "PAUSED" ? "Preview paused" : "Preview failed"}
                      </p>
                      {selectedPreview.error && <p className="mt-1 text-red-700">{selectedPreview.error}</p>}
                      <ol className="mt-2 list-decimal space-y-2 pl-5">
                        {selectedPreview.steps.map((step, index) => (
                          <li key={`${step.nodeId}-${index}`}>
                            <span className="font-medium text-slate-800">{step.label}</span>
                            {step.detail && <p className="break-words text-slate-600">{step.detail}</p>}
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}
                </div>

                <div className="mt-4 rounded-md border border-slate-100 bg-slate-50 p-4">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Trigger settings
                  </h3>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <label className="block text-sm">
                      <span className="text-slate-600">When to start</span>
                      <select
                        className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 text-sm"
                        value={triggerDraft}
                        onChange={(e) => setTriggerDraft(e.target.value)}
                      >
                        {FLOW_TRIGGERS.map((t) => (
                          <option key={t.value} value={t.value}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    {triggerDraft === "outside_business_hours" && (
                      <p className="self-end text-sm text-slate-600">
                        {user.role === "BUSINESS_ADMIN" ? (
                          <>
                            Enable and set your weekly schedule in{" "}
                            <Link className="font-medium text-emerald-700 underline" href="/settings/business-hours">Business Hours</Link>.
                          </>
                        ) : "This trigger uses the weekly schedule set by your account admin."}
                      </p>
                    )}
                    {(triggerDraft === "keyword" || triggerDraft === "tag_added") && (
                      <label className="block text-sm sm:col-span-2">
                        <span className="text-slate-600">
                          {triggerDraft === "tag_added"
                            ? "Tags (comma-separated, empty = any tag)"
                            : "Keywords (comma-separated)"}
                        </span>
                        <input
                          className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 text-sm"
                          value={keywordsDraft}
                          onChange={(e) => setKeywordsDraft(e.target.value)}
                          placeholder="book, price, vip"
                        />
                      </label>
                    )}
                    {triggerDraft === "incoming_webhook" && (
                      <label className="block text-sm sm:col-span-2">
                        Webhook name
                        <input
                          className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 text-sm"
                          value={keywordsDraft}
                          onChange={(e) => setKeywordsDraft(e.target.value)}
                          placeholder="new_booking"
                          maxLength={40}
                        />
                        <span className="mt-1 block text-xs text-slate-600">
                          Use a name unique among your active flows. <Link href="/integrations/zapier" className="underline">Webhook setup</Link>
                        </span>
                      </label>
                    )}
                    {triggerDraft === "scheduled_date" ? (
                      <p className="self-end text-sm text-slate-600">Save the trigger, then open the flow editor to schedule a WhatsApp conversation.</p>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => void saveTriggerSettings()}
                    disabled={savingTrigger}
                    className="mt-3 nx-workspace-button nx-workspace-button-primary min-h-8 rounded-lg px-3 text-xs"
                  >
                    {savingTrigger ? "Saving…" : "Save trigger"}
                  </button>
                </div>

                <div className="mt-4">
                  <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">
                    Nodes
                  </h3>
                  {detail.definition ? (
                    <ol className="space-y-1.5 text-sm">
                      {(detail.definition.nodes as Array<{
                        id: string;
                        type: string;
                        next?: string;
                        config?: Record<string, unknown>;
                      }>).map((n) => (
                        <li
                          key={n.id}
                          className="flex items-center gap-2 rounded-md border border-slate-100 bg-slate-50 px-3 py-1.5"
                        >
                          <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px]">
                            {n.type}
                          </span>
                          <span className="font-mono text-[11px] text-slate-500">
                            {n.id}
                          </span>
                          <span className="ml-auto truncate text-[11px] text-slate-500">
                            {n.next ? `→ ${n.next}` : "(end)"}
                          </span>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="text-xs text-slate-500">JSON malformed.</p>
                  )}
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-5">
                <h3 className="mb-3 text-xs font-medium uppercase tracking-wide text-slate-500">
                  Recent runs
                </h3>
                {runs.length === 0 ? (
                  <p className="text-sm text-slate-500">
                    No live runs yet. Trigger the flow from its configured event.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {runs.slice(0, 8).map((r) => (
                      <details
                        key={r.id}
                        className="rounded-md border border-slate-100 bg-slate-50 p-2 text-xs"
                      >
                        <summary className="flex cursor-pointer items-center justify-between">
                          <span>
                            <b className="font-mono">{plainWords(r.status)}</b>
                            <span className="ml-2 text-slate-500">
                              {new Date(r.startedAt).toLocaleString()}
                            </span>
                          </span>
                          {r.error && (
                            <span className="rounded bg-red-50 px-1.5 py-0.5 text-[10px] text-red-700">
                              error
                            </span>
                          )}
                        </summary>
                        <div className="mt-2 space-y-1">
                          {(() => {
                            try {
                              const trail = JSON.parse(r.trail) as Array<{
                                nodeId: string;
                                type: string;
                                at: string;
                                result?: Record<string, unknown>;
                                error?: string;
                              }>;
                              return trail.map((t, i) => (
                                <div
                                  key={i}
                                  className="rounded bg-white p-1.5 font-mono text-[11px]"
                                >
                                  <span className="text-slate-400">
                                    {t.at.slice(11, 19)}
                                  </span>{" "}
                                  <b>{t.type}</b>{" "}
                                  <span className="text-slate-500">{t.nodeId}</span>
                                  {t.error ? (
                                    <span className="ml-2 text-red-600">
                                      {t.error}
                                    </span>
                                  ) : t.result && Object.keys(t.result).length > 0 ? (
                                    <span className="ml-2 text-slate-500">
                                      {JSON.stringify(t.result)}
                                    </span>
                                  ) : null}
                                </div>
                              ));
                            } catch {
                              return null;
                            }
                          })()}
                        </div>
                      </details>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-slate-200 p-10 text-center text-sm text-slate-500">
              Pick a flow from the list to see its nodes and recent runs.
            </div>
          )}
        </div>
      </div>
    </DashboardShell>
  );
}
