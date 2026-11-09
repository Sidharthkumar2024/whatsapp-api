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
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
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
import { api, ApiClientError } from "../../../../src/lib/api";

type DelayUnit = "Hours" | "Days";

interface TemplateLite {
  id: string;
  name: string;
  language: string;
  status: string;
  bodyText?: string;
}

interface SequenceDetail {
  id: string;
  name: string;
  steps: Array<{ delayHours: number; templateId: string; languageCode?: string; bodyParams?: string[] }>;
}

interface DripNodeData {
  messageName: string;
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
      className={`min-w-[220px] rounded-xl border bg-white shadow-sm transition-all ${
        selected ? "border-blue-400 ring-1 ring-blue-300" : "border-slate-200"
      }`}
    >
      <Handle type="target" position={Position.Top} className="!h-2.5 !w-2.5 !bg-slate-400" />
      <div className="flex items-center gap-1.5 rounded-t-xl bg-blue-50 px-3 py-2 text-sm font-semibold text-slate-700">
        💬 {data.messageName?.trim() ? data.messageName : "Template Message"}
      </div>
      <div className="space-y-2 px-3 py-2 text-xs">
        <div>
          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Template</div>
          <div className={data.templateName ? "font-medium text-slate-800" : "text-slate-400"}>
            {data.templateName
              ? `${data.templateName}${data.templateLanguage ? ` (${data.templateLanguage})` : ""}`
              : "No template selected"}
          </div>
        </div>
        <div>
          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">⏱ Delay</div>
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
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const id = params?.id;

  const [name, setName] = useState("");
  const [templates, setTemplates] = useState<TemplateLite[]>([]);
  const [rfNodes, setRfNodes] = useState<RFNode[]>([]);
  const [rfEdges, setRfEdges] = useState<RFEdge[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const counter = useRef(0);

  useEffect(() => {
    if (!user || !id) return;
    void (async () => {
      try {
        const [seq, tmpls] = await Promise.all([
          api.get<SequenceDetail>(`/api/v1/drip-sequences/${id}`),
          api.get<TemplateLite[]>("/api/v1/templates"),
        ]);
        setName(seq.name);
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
              messageName: "",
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
        setErr(e instanceof ApiClientError ? e.message : "Failed to load sequence.");
      }
    })();
  }, [user, id]);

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
    setRfEdges((eds) => addEdge({ ...conn, markerEnd: { type: MarkerType.ArrowClosed } }, eds));
    setDirty(true);
  }, []);

  const onNodeClick = useCallback((_: unknown, node: RFNode) => setSelectedId(node.id), []);

  const addStep = useCallback(() => {
    counter.current += 1;
    const nid = `step_${counter.current}_${Date.now().toString(36)}`;
    const tail = rfNodes.reduce<RFNode | null>((a, b) => (!a || b.position.y > a.position.y ? b : a), null);
    const newNode: RFNode = {
      id: nid,
      type: "dripStep",
      position: { x: tail?.position.x ?? 260, y: tail ? tail.position.y + 170 : 60 },
      data: {
        messageName: "",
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
  }, [rfNodes]);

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

  async function save() {
    setErr(null);
    setNotice(null);
    const order = orderedNodeIds(rfNodes, rfEdges);
    const ordered = order
      .map((nid) => rfNodes.find((n) => n.id === nid))
      .filter((n): n is RFNode => Boolean(n));
    if (ordered.length === 0) return setErr("Add at least one message node.");
    const data = ordered.map(nodeData);
    if (data.some((step) => templates.find((template) => template.id === step.templateId)?.status !== "APPROVED")) {
      return setErr("Choose an approved WhatsApp template for every message step.");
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
      ...(d.bodyParams.length > 0 ? { bodyParams: d.bodyParams } : {}),
    }));
    setBusy(true);
    try {
      await api.patch(`/api/v1/drip-sequences/${id}`, { steps: payloadSteps });
      setNotice("Sequence saved.");
      router.push("/drip-sequences");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Failed to save sequence.");
      setBusy(false);
    }
  }

  if (loading || !user) {
    return <div className="p-10 text-sm text-slate-500">Loading…</div>;
  }

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <nav className="mb-1 text-xs text-slate-400">
            WhatsApp <span className="px-1">•</span>
            <Link href="/drip-sequences" className="hover:text-slate-600">
              Drip sequences
            </Link>{" "}
            <span className="px-1">•</span>
            <span className="text-slate-600">Visual Builder</span>
          </nav>
          <h1 className="text-2xl font-semibold tracking-tight">{name || "Drip sequence"}</h1>
        </div>
        <div className="flex items-center gap-2">
          {dirty && (
            <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-medium text-amber-800">
              unsaved
            </span>
          )}
          <button
            type="button"
            onClick={() => void save()}
            disabled={busy}
            className="rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50"
          >
            {busy ? "Saving…" : "Save sequence"}
          </button>
        </div>
      </header>

      {(err || notice) && (
        <div
          role={err ? "alert" : "status"}
          className={`mb-4 rounded-md px-3 py-2 text-sm ${
            err
              ? "border border-red-200 bg-red-50 text-red-700"
              : "border border-emerald-200 bg-emerald-50 text-emerald-700"
          }`}
        >
          {err ?? notice}
        </div>
      )}

      <div className="flex h-[68vh] gap-4">
        {/* Palette */}
        <div className="w-48 shrink-0 space-y-3 overflow-y-auto rounded-lg border border-slate-200 bg-white p-3">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Add node</div>
          <button
            type="button"
            onClick={addStep}
            className="flex w-full items-center gap-2 rounded-md border border-slate-200 px-2 py-2 text-left text-xs hover:bg-slate-50"
          >
            <span className="rounded bg-blue-600 px-1.5 py-0.5 text-[10px] font-medium text-white">＋</span>
            <span className="text-slate-700">Template Message</span>
          </button>
          <div className="rounded-md border border-slate-200 bg-slate-50 p-2 text-[10px] leading-4 text-slate-600">
            Drag a card to reposition it. Drag from the bottom dot of one card onto the top dot of the next to
            connect them. The send order follows the connections, top to bottom.
          </div>
        </div>

        {/* Canvas */}
        <div className="relative flex-1 overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
          <ReactFlow
            nodes={rfNodes}
            edges={rfEdges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeClick={onNodeClick}
            onPaneClick={() => setSelectedId(null)}
            nodeTypes={nodeTypes}
            fitView
          >
            <Background gap={16} size={1} />
            <Controls />
          </ReactFlow>
        </div>

        {/* Configure drawer */}
        <aside className="w-[320px] shrink-0 overflow-y-auto rounded-lg border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-semibold text-slate-800">Configure Template</h2>
          {!selectedData ? (
            <p className="mt-3 text-xs text-slate-400">Select a message node to configure it.</p>
          ) : (
            <div className="mt-3 space-y-3">
              <label className="block text-xs font-medium text-slate-600">
                Message Name
                <input
                  value={selectedData.messageName}
                  onChange={(e) => patchSelected({ messageName: e.target.value })}
                  placeholder="Enter message name"
                  className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 text-sm focus:border-blue-500 focus:outline-none"
                />
              </label>
              <label className="block text-xs font-medium text-slate-600">
                Select Template
                <select
                  value={selectedData.templateId}
                  onChange={(e) => selectTemplate(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 text-sm focus:border-blue-500 focus:outline-none"
                >
                  <option value="">Select template…</option>
                  {templates.filter((template) => template.status === "APPROVED" || template.id === selectedData.templateId).map((template) => (
                    <option key={template.id} value={template.id} disabled={template.status !== "APPROVED"}>
                      {template.name} ({template.language}){template.status !== "APPROVED" ? ` · ${template.status}` : ""}
                    </option>
                  ))}
                </select>
              </label>
              {Array.from({ length: bodyVariableCount(templates.find((template) => template.id === selectedData.templateId)) }, (_, index) => (
                <label key={index} className="block text-xs font-medium text-slate-600">
                  {`Message value {{${index + 1}}}`}
                  <input value={selectedData.bodyParams[index] ?? ""} maxLength={400} className="nx-input mt-1"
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
                    className="rounded border border-slate-200 px-2 py-1.5 text-sm focus:border-blue-500 focus:outline-none"
                  />
                  <select
                    aria-label="Delay unit"
                    value={selectedData.delayUnit}
                    onChange={(e) => patchSelected({ delayUnit: e.target.value as DelayUnit })}
                    className="rounded border border-slate-200 px-2 py-1.5 text-sm focus:border-blue-500 focus:outline-none"
                  >
                    <option value="Hours">Hours</option>
                    <option value="Days">Days</option>
                  </select>
                </div>
                <p className="mt-1 text-[10px] text-slate-400">Wait this long before sending this message.</p>
              </div>

              <button
                type="button"
                onClick={deleteSelected}
                className="w-full rounded-md border border-red-300 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
              >
                🗑 Delete node
              </button>
            </div>
          )}
        </aside>
      </div>
    </DashboardShell>
  );
}
