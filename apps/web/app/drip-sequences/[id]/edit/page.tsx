"use client";

// Drip Campaign visual builder — a real drag-and-drop canvas (React Flow /
// @xyflow/react, same stack as src/components/FlowEditor.tsx).
//
// Each node is a "Template Message" step (template + delay). The user drags
// nodes to position them and connects them bottom-dot -> top-dot to define the
// send order. A drip sequence is a LINEAR chain, so on save we derive the
// ordered steps[] by walking the connected chain from its root; if the graph
// isn't a single clean chain we fall back to top-to-bottom vertical order.
//
// Backend stores delay as integer HOURS, so units here are Hours / Days (both
// map cleanly). Finer (minutes) delays need a backend delaySeconds field.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PortalLoading } from "../../../../src/components/PortalLoading";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Clock3, MessageSquare, Plus, Trash2 } from "lucide-react";
import { Permissions, RolePermissions } from "@nexaflow/shared";
import {
  ReactFlow,
  Background,
  Controls,
  applyNodeChanges,
  applyEdgeChanges,
  addEdge,
  Handle,
  Position,
  MarkerType,
  type Node as RFNode,
  type Edge as RFEdge,
  type NodeChange,
  type EdgeChange,
  type Connection,
  type NodeTypes,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useAuth } from "../../../../src/hooks/useAuth";
import { DashboardShell } from "../../../../src/components/DashboardShell";
import { usePortalAppearance } from "../../../../src/components/PortalAppearance";
import { api, ApiClientError } from "../../../../src/lib/api";

type DelayUnit = "Hours" | "Days";

interface TemplateLite {
  id: string;
  name: string;
  language: string;
  status: string;
  bodyText?: string;
  category?: string;
  templateType?: string | null;
  headerType?: string | null;
  headerText?: string | null;
  buttons?: Array<{ type?: string; urlType?: string; url?: string }> | null;
  carousel?: unknown[] | null;
}

interface SequenceDetail {
  id: string;
  name: string;
  status: "DRAFT" | "ACTIVE" | "PAUSED" | "ARCHIVED";
  trigger: "MANUAL" | "CONTACT_CREATED" | "TAG_ADDED";
  triggerTag: string | null;
  steps: Array<{ delayHours: number; templateId: string; languageCode?: string; bodyParams?: string[] }>;
}

interface DripNodeData {
  templateId: string;
  templateName: string;
  templateLanguage: string;
  bodyParams: string[];
  delayValue: number;
  delayUnit: DelayUnit;
}

function fromHours(h: number): { value: number; unit: DelayUnit } {
  if (h > 0 && h % 24 === 0) return { value: h / 24, unit: "Days" };
  return { value: h, unit: "Hours" };
}
function toHours(value: number, unit: DelayUnit): number {
  const v = Math.max(0, Math.floor(Number.isFinite(value) ? value : 0));
  return unit === "Days" ? v * 24 : v;
}

const nodeData = (n: RFNode): DripNodeData => n.data as unknown as DripNodeData;

function bodyVariableCount(template: TemplateLite | undefined) {
  return new Set(Array.from((template?.bodyText ?? "").matchAll(/\{\{\s*(\d+)\s*\}\}/g), (match) => Number(match[1]))).size;
}

function isSupportedTemplate(template: TemplateLite | undefined) {
  if (!template || template.status !== "APPROVED") return false;
  const buttons = Array.isArray(template.buttons) ? template.buttons : [];
  return !["AUTHENTICATION", "OTP"].includes(template.category ?? "") &&
    (!template.templateType || template.templateType === "CUSTOM") &&
    (!template.headerType || ["NONE", "TEXT"].includes(template.headerType)) &&
    !/\{\{\s*\d+\s*\}\}/.test(template.headerText ?? "") && !template.carousel?.length &&
    !buttons.some((button) => ["COPY_CODE", "OTP", "FLOW"].includes(button?.type ?? "") ||
      (button?.type === "URL" && (button.urlType === "DYNAMIC" || button.url?.includes("{{"))));
}

// Derive the linear send order: walk the connected chain from its single root;
// fall back to top-to-bottom vertical position if it isn't one clean chain.
function orderedNodeIds(nodes: RFNode[], edges: RFEdge[]): string[] {
  if (nodes.length === 0) return [];
  const ids = new Set(nodes.map((n) => n.id));
  const valid = edges.filter((e) => ids.has(e.source) && ids.has(e.target));
  const targets = new Set(valid.map((e) => e.target));
  const nextOf = new Map<string, string>();
  for (const e of valid) if (!nextOf.has(e.source)) nextOf.set(e.source, e.target);
  const roots = nodes.filter((n) => !targets.has(n.id));
  if (roots.length === 1) {
    const order: string[] = [];
    const seen = new Set<string>();
    let cur: string | undefined = roots[0].id;
    while (cur && ids.has(cur) && !seen.has(cur)) {
      order.push(cur);
      seen.add(cur);
      cur = nextOf.get(cur);
    }
    if (order.length === nodes.length) return order;
  }
  return [...nodes].sort((a, b) => a.position.y - b.position.y).map((n) => n.id);
}

// ---------------------------------------------------------------------------
// Custom React Flow node
// ---------------------------------------------------------------------------

function DripStepNode({ data, selected }: { data: DripNodeData; selected: boolean }) {
  const hours = toHours(data.delayValue, data.delayUnit);
  return (
    <div
      className={`w-[235px] rounded-xl border bg-white shadow-sm transition-all ${
        selected ? "border-[#0b8560] ring-2 ring-[#0b8560]/30" : "border-slate-200"
      }`}
    >
      <Handle type="target" position={Position.Top} className="!h-2.5 !w-2.5 !bg-slate-400" />
      <div className="flex items-center gap-2 rounded-t-xl bg-slate-100 px-3 py-2 text-sm font-semibold text-slate-900">
        <MessageSquare size={15} aria-hidden="true" /> WhatsApp template
      </div>
      <div className="space-y-2 px-3 py-2 text-xs">
        <div>
          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Template</div>
          <div className={data.templateName ? "break-words font-medium text-slate-800" : "text-slate-500"}>
            {data.templateName
              ? `${data.templateName}${data.templateLanguage ? ` (${data.templateLanguage})` : ""}`
              : "No template selected"}
          </div>
        </div>
        <div>
          <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500"><Clock3 size={12} aria-hidden="true" /> Delay</div>
          <div className="text-slate-700">
            {hours === 0 ? "Immediately" : `${data.delayValue} ${data.delayUnit.toLowerCase()}`}
          </div>
        </div>
      </div>
      <Handle type="source" position={Position.Bottom} className="!h-2.5 !w-2.5 !bg-slate-400" />
    </div>
  );
}

const nodeTypes: NodeTypes = { dripStep: DripStepNode };

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function DripBuilderPage() {
  const { user, access, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const id = params?.id;
  const { dark } = usePortalAppearance();
  const canManage = Boolean(user && RolePermissions[user.role].includes(Permissions.DRIP_SEQUENCE_MANAGE) &&
    (!access || access.permissions.includes(Permissions.DRIP_SEQUENCE_MANAGE)));

  const [sequence, setSequence] = useState<SequenceDetail | null>(null);
  const [templates, setTemplates] = useState<TemplateLite[]>([]);
  const [rfNodes, setRfNodes] = useState<RFNode[]>([]);
  const [rfEdges, setRfEdges] = useState<RFEdge[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const counter = useRef(0);
  const submitting = useRef(false);

  useEffect(() => {
    if (!canManage || !id) return;
    let cancelled = false;
    void (async () => {
      try {
        const [seq, tmpls] = await Promise.all([
          api.get<SequenceDetail>(`/api/v1/drip-sequences/${id}`),
          api.get<TemplateLite[]>("/api/v1/templates"),
        ]);
        if (cancelled) return;
        setSequence(seq);
        setTemplates(tmpls);
        const list = seq.steps?.length ? seq.steps : [{ delayHours: 0, templateId: "" }];
        const nodes: RFNode[] = [];
        const edges: RFEdge[] = [];
        list.forEach((s, i) => {
          const nid = `step_${i + 1}`;
          const { value, unit } = fromHours(s.delayHours);
          const tmpl = tmpls.find((t) => t.id === s.templateId);
          nodes.push({
            id: nid,
            type: "dripStep",
            position: { x: 260, y: 60 + i * 170 },
            data: {
              templateId: s.templateId,
              templateName: tmpl?.name ?? "",
              templateLanguage: s.languageCode || tmpl?.language || "",
              bodyParams: s.bodyParams ?? [],
              delayValue: value,
              delayUnit: unit,
            },
          });
          if (i > 0)
            edges.push({
              id: `e_step_${i}_step_${i + 1}`,
              source: `step_${i}`,
              target: nid,
              markerEnd: { type: MarkerType.ArrowClosed },
            });
        });
        counter.current = list.length;
        setRfNodes(nodes);
        setRfEdges(edges);
        setSelectedId(nodes[0]?.id ?? null);
      } catch (e) {
        if (!cancelled) setErr(e instanceof ApiClientError ? e.message : "Failed to load sequence.");
      }
    })();
    return () => { cancelled = true; };
  }, [canManage, id]);

  const selectedData = useMemo(() => {
    const n = rfNodes.find((x) => x.id === selectedId);
    return n ? nodeData(n) : null;
  }, [rfNodes, selectedId]);

  const onNodesChange = useCallback((changes: NodeChange[]) => {
    setRfNodes((nds) => applyNodeChanges(changes, nds));
    if (changes.some((c) => c.type === "position" && c.dragging === false)) setDirty(true);
  }, []);

  const onEdgesChange = useCallback((changes: EdgeChange[]) => {
    setRfEdges((eds) => applyEdgeChanges(changes, eds));
    if (changes.some((c) => c.type === "remove")) setDirty(true);
  }, []);

  const onConnect = useCallback((conn: Connection) => {
    if (conn.source === conn.target) return;
    const remaining = rfEdges.filter((edge) => edge.source !== conn.source && edge.target !== conn.target);
    const bySource = new Map(remaining.map((edge) => [edge.source, edge.target]));
    const seen = new Set<string>();
    for (let next: string | undefined = conn.target; next; next = bySource.get(next)) {
      if (next === conn.source || seen.has(next)) return;
      seen.add(next);
    }
    setRfEdges(addEdge({ ...conn, markerEnd: { type: MarkerType.ArrowClosed } }, remaining));
    setDirty(true);
  }, [rfEdges]);

  const onNodeClick = useCallback((_: unknown, node: RFNode) => setSelectedId(node.id), []);

  const addStep = useCallback(() => {
    if (rfNodes.length >= 20) return;
    counter.current += 1;
    const nid = `step_${counter.current}_${Date.now().toString(36)}`;
    const tailId = orderedNodeIds(rfNodes, rfEdges).at(-1);
    const tail = rfNodes.find((node) => node.id === tailId);
    const newNode: RFNode = {
      id: nid,
      type: "dripStep",
      position: { x: tail?.position.x ?? 260, y: tail ? tail.position.y + 170 : 60 },
      data: {
        templateId: "",
        templateName: "",
        templateLanguage: "",
        bodyParams: [],
        delayValue: 0,
        delayUnit: "Hours",
      },
    };
    setRfNodes((prev) => [...prev, newNode]);
    if (tail)
      setRfEdges((prev) =>
        addEdge(
          { id: `e_${tail.id}_${nid}`, source: tail.id, target: nid, markerEnd: { type: MarkerType.ArrowClosed } },
          prev,
        ),
      );
    setSelectedId(nid);
    setDirty(true);
  }, [rfNodes, rfEdges]);

  function patchSelected(patch: Partial<DripNodeData>) {
    if (!selectedId) return;
    setRfNodes((prev) =>
      prev.map((n) => (n.id === selectedId ? { ...n, data: { ...(n.data as object), ...patch } } : n)),
    );
    setDirty(true);
  }

  function selectTemplate(templateId: string) {
    const t = templates.find((x) => x.id === templateId);
    patchSelected({ templateId, templateName: t?.name ?? "", templateLanguage: t?.language ?? "", bodyParams: [] });
  }

  function deleteSelected() {
    if (!selectedId) return;
    setRfNodes((prev) => prev.filter((n) => n.id !== selectedId));
    setRfEdges((prev) => prev.filter((e) => e.source !== selectedId && e.target !== selectedId));
    setSelectedId(null);
    setDirty(true);
  }

  async function save(activate = false) {
    if (submitting.current || !sequence || sequence.status === "ARCHIVED") return;
    setErr(null);
    const order = orderedNodeIds(rfNodes, rfEdges);
    const ordered = order
      .map((nid) => rfNodes.find((n) => n.id === nid))
      .filter((n): n is RFNode => Boolean(n));
    if (ordered.length === 0) return setErr("Add at least one message node.");
    const data = ordered.map(nodeData);
    if (data.some((step) => !isSupportedTemplate(templates.find((template) => template.id === step.templateId)))) {
      return setErr("Choose an approved WhatsApp template that uses only body values for every step.");
    }
    if (data.some((step) => {
      const count = bodyVariableCount(templates.find((template) => template.id === step.templateId));
      return Array.from({ length: count }, (_, index) => step.bodyParams[index]).some((value) => !value?.trim());
    })) {
      return setErr("Fill in every message value before saving.");
    }
    if (data.length > 20 || data.some((step) => toHours(step.delayValue, step.delayUnit) > 24 * 30)) {
      return setErr("Use at most 20 message steps and a delay of at most 30 days per step.");
    }
    const payloadSteps = data.map((d) => ({
      delayHours: toHours(d.delayValue, d.delayUnit),
      templateId: d.templateId,
      languageCode: d.templateLanguage || "en_US",
      ...(d.bodyParams.length > 0 ? { bodyParams: d.bodyParams.slice(0, bodyVariableCount(templates.find((template) => template.id === d.templateId))) } : {}),
    }));
    submitting.current = true;
    setBusy(true);
    try {
      await api.patch(`/api/v1/drip-sequences/${id}`, { steps: payloadSteps, ...(activate ? { status: "ACTIVE" } : {}) });
      router.push("/drip-sequences");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Failed to save sequence.");
      setBusy(false);
      submitting.current = false;
    }
  }

  if (loading || !user) {
    return <PortalLoading />;
  }

  const readOnly = sequence?.status === "ARCHIVED";
  const selectedTemplate = templates.find((template) => template.id === selectedData?.templateId);
  const trigger = sequence?.trigger === "TAG_ADDED" ? `Tag added: ${sequence.triggerTag}`
    : sequence?.trigger === "CONTACT_CREATED" ? "Contact created" : "Manual enrollment";

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <nav aria-label="Breadcrumb" className="mb-2 text-xs text-slate-600">
            <Link href="/drip-sequences" className="inline-flex items-center gap-1 hover:underline"><ArrowLeft size={14} aria-hidden="true" /> Drip sequences</Link>
          </nav>
          <h1 className="text-2xl font-semibold tracking-tight">{sequence?.name || "Drip sequence"}</h1>
          {sequence && <p className="mt-1 text-sm text-slate-600">{trigger} <span aria-hidden="true">·</span> <span className="capitalize">{sequence.status.toLowerCase()}</span></p>}
        </div>
        {sequence && !readOnly && <div className="flex flex-wrap items-center gap-2">
          {dirty && (
            <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-medium text-amber-800">
              Unsaved changes
            </span>
          )}
          <button
            type="button"
            onClick={() => void save()}
            disabled={busy}
            className="nx-button nx-button-secondary"
          >
            {busy ? "Saving…" : "Save sequence"}
          </button>
          {sequence.status === "DRAFT" && <button type="button" onClick={() => void save(true)} disabled={busy}
            className="nx-button nx-button-brand">Save and activate</button>}
        </div>}
      </header>

      {err && <p role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
      {!canManage && <p className="text-sm text-slate-600">Your workspace role cannot manage drip sequences.</p>}
      {canManage && !sequence && !err && <p role="status" className="text-sm text-slate-600">Loading sequence…</p>}

      {sequence && <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(18rem,22rem)]">
        <section className="nx-surface min-w-0 overflow-hidden" aria-label="Sequence builder">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 p-3">
            <div>
              <h2 className="text-sm font-semibold">Message sequence</h2>
              <p className="mt-0.5 text-xs text-slate-600">{rfNodes.length} of 20 steps · {rfNodes.length === 1 ? "One message" : "Messages follow the connected path"}</p>
            </div>
          {!readOnly && (
          <button
            type="button"
            onClick={addStep}
            disabled={rfNodes.length >= 20 || busy}
            className="nx-button nx-button-secondary"
          >
            <Plus size={16} aria-hidden="true" /> Add message step
          </button>
          )}
          </div>
        <div className="relative h-[42vh] min-h-[280px] overflow-hidden bg-slate-50 xl:h-[60vh]">
          <ReactFlow
            nodes={rfNodes}
            edges={rfEdges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeClick={onNodeClick}
            onPaneClick={() => setSelectedId(null)}
            nodeTypes={nodeTypes}
            colorMode={dark ? "dark" : "light"}
            nodesDraggable={!readOnly && !busy}
            nodesConnectable={!readOnly && !busy}
            deleteKeyCode={null}
            fitView
          >
            <Background gap={16} size={1} />
            <Controls />
          </ReactFlow>
        </div>
        </section>

        <aside className="nx-surface min-w-0 p-4 xl:max-h-[calc(60vh+4.5rem)] xl:overflow-y-auto">
          <h2 className="text-sm font-semibold text-slate-900">Message settings</h2>
          {!selectedData ? (
            <p className="mt-3 text-xs text-slate-400">Select a message node to configure it.</p>
          ) : (
            <fieldset disabled={readOnly || busy} className="mt-3 min-w-0 space-y-4">
              <label className="block text-xs font-medium text-slate-600">
                Approved template
                <select
                  value={selectedData.templateId}
                  onChange={(e) => selectTemplate(e.target.value)}
                  className="nx-input mt-1 h-10 nx-workspace-select min-h-10"
                >
                  <option value="">Select template…</option>
                  {templates.filter((template) => isSupportedTemplate(template) || template.id === selectedData.templateId).map((template) => (
                    <option key={template.id} value={template.id} disabled={!isSupportedTemplate(template)}>
                      {template.name} ({template.language}){!isSupportedTemplate(template) ? " · Unavailable for drips" : ""}
                    </option>
                  ))}
                </select>
              </label>
              {!templates.some(isSupportedTemplate) && <p className="text-xs text-slate-600">Add an approved template with body values in <Link href="/templates" className="font-semibold underline">Templates</Link>.</p>}
              {selectedTemplate?.bodyText && <p className="whitespace-pre-wrap break-words rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">{selectedTemplate.bodyText.replace(/\{\{\s*(\d+)\s*\}\}/g, (match, position: string) => selectedData.bodyParams[Number(position) - 1] || match)}</p>}
              {Array.from({ length: bodyVariableCount(selectedTemplate) }, (_, index) => (
                <label key={index} className="block text-xs font-medium text-slate-600">
                  {`Message value {{${index + 1}}}`}
                  <input value={selectedData.bodyParams[index] ?? ""} maxLength={400} className="nx-input mt-1 h-10"
                    onChange={(event) => {
                      const bodyParams = [...selectedData.bodyParams];
                      bodyParams[index] = event.target.value;
                      patchSelected({ bodyParams });
                    }} />
                </label>
              ))}
              <div>
                <span className="text-xs font-medium text-slate-600">Delay before this message</span>
                <div className="mt-1 grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    aria-label="Delay value"
                    min={0}
                    max={selectedData.delayUnit === "Days" ? 30 : 720}
                    value={selectedData.delayValue}
                    onChange={(e) => patchSelected({ delayValue: Number(e.target.value) })}
                    className="nx-input h-10"
                  />
                  <select
                    aria-label="Delay unit"
                    value={selectedData.delayUnit}
                    onChange={(e) => patchSelected({ delayUnit: e.target.value as DelayUnit })}
                    className="nx-input h-10 nx-workspace-select min-h-10"
                  >
                    <option value="Hours">Hours</option>
                    <option value="Days">Days</option>
                  </select>
                </div>
                <p className="mt-1 text-xs text-slate-600">After {orderedNodeIds(rfNodes, rfEdges)[0] === selectedId ? "the contact enrolls" : "the previous message sends"}. Use 0 to send immediately.</p>
              </div>

              {!readOnly && <button
                type="button"
                onClick={deleteSelected}
                className="nx-button nx-button-danger"
              >
                <Trash2 size={15} aria-hidden="true" /> Remove step
              </button>}
            </fieldset>
          )}
        </aside>
      </div>}
    </DashboardShell>
  );
}
