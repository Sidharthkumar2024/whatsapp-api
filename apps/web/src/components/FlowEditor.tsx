"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ReactFlow,
  Controls,
  Background,
  MiniMap,
  applyNodeChanges,
  applyEdgeChanges,
  addEdge,
  type Node as RFNode,
  type Edge as RFEdge,
  type NodeChange,
  type EdgeChange,
  type Connection,
  type NodeTypes,
  type ReactFlowInstance,
  Handle,
  Position,
  MarkerType,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { api } from "../lib/api";
import {
  removeNodeRoutingReferences,
  syncNodeRoutingFromEdges,
} from "../lib/flowRouting";

/**
 * Visual editor for NexaFlow Flows.
 *
 * The flow data model in the backend is `{nodes: NexaNode[], edges: NexaEdge[]}`.
 * Each NexaNode has {id, type, config, next?, branches?}. React Flow stores
 * its own visual graph separately; this component keeps the two in sync.
 *
 * Two things matter:
 * 1. nodes/edges round-trip cleanly through JSON
 * 2. node `position` is stored in `config._editor.position` so we don't lose
 *    layout between saves (the backend ignores _editor.*)
 */

export interface NexaNode {
  id: string;
  type: string;
  isEntry?: boolean;
  config: Record<string, unknown>;
  next?: string;
  branches?: Record<string, string>;
}

export interface NexaEdge {
  from: string;
  to: string;
  label?: string;
}

interface NodeTypeMeta {
  type: string;
  label: string;
}

interface FlowEditorProps {
  initialNodes: NexaNode[];
  initialEdges: NexaEdge[];
  nodeTypes: NodeTypeMeta[];
  onSave: (nodes: NexaNode[], edges: NexaEdge[]) => Promise<void>;
}

interface AiAgentOption {
  id: string;
  name: string;
  status: "ACTIVE" | "DRAFT" | "DISABLED" | "ARCHIVED";
  model: string;
  isDefault: boolean;
}

interface AiAgentListResponse {
  agents: AiAgentOption[];
}

// ---------------------------------------------------------------------------
// Custom React Flow node renderer
// ---------------------------------------------------------------------------

const NODE_PILL_STYLES: Record<string, string> = {
  START: "bg-emerald-600 text-white",
  END: "bg-slate-600 text-white",
  MESSAGE: "bg-blue-600 text-white",
  IMAGE: "bg-sky-600 text-white",
  VIDEO: "bg-fuchsia-600 text-white",
  DOCUMENT: "bg-amber-700 text-white",
  BUTTONS: "bg-rose-600 text-white",
  LIST: "bg-emerald-700 text-white",
  CTA_URL: "bg-blue-700 text-white",
  CATALOG: "bg-teal-700 text-white",
  PRODUCT_LIST: "bg-teal-600 text-white",
  PAYMENT: "bg-green-700 text-white",
  LINK_BOT: "bg-slate-700 text-white",
  API_CONTROLLED_MESSAGE: "bg-orange-700 text-white",
  SEND_TEMPLATE: "bg-indigo-600 text-white",
  CREATE_LEAD: "bg-teal-600 text-white",
  CONDITION: "bg-amber-600 text-white",
  DELAY: "bg-purple-600 text-white",
  ADD_TAG: "bg-pink-600 text-white",
  AGENT_TRANSFER: "bg-cyan-600 text-white",
  AI_RESPONSE: "bg-violet-600 text-white",
  WEBHOOK: "bg-orange-600 text-white",
  SEND_FORM: "bg-emerald-600 text-white",
  WAIT_FOR_REPLY: "bg-rose-600 text-white",
  SWITCH: "bg-yellow-600 text-white",
  FILTER: "bg-stone-600 text-white",
  AI_CLASSIFY_INTENT: "bg-violet-700 text-white",
  AI_SUMMARIZE: "bg-violet-500 text-white",
  AI_EXTRACT_DATA: "bg-violet-500 text-white",
  AI_TRANSLATE: "bg-violet-500 text-white",
  AI_COMPLIANCE_CHECK: "bg-red-600 text-white",
  AI_RECOMMEND: "bg-violet-500 text-white",
  AI_CHURN_PREDICT: "bg-fuchsia-600 text-white",
  AI_ROUTE_BEST_AGENT: "bg-cyan-700 text-white",
  // T-052 — full agent (KB-grounded reply + tool dispatch). Distinct
  // gradient so operators see it as "the big one" in the palette,
  // not just another AI_* node.
  AI_AGENT: "bg-gradient-to-r from-violet-700 to-fuchsia-600 text-white",
};

function NexaNodeCard({
  data,
  selected,
}: {
  data: { label: string; type: string; isEntry?: boolean; subtitle?: string };
  selected: boolean;
}) {
  return (
    <div
      className={`min-w-[180px] rounded-lg border-2 bg-white shadow-sm transition-all ${
        selected ? "border-emerald-500 shadow-md" : "border-slate-200"
      }`}
    >
      <Handle
        type="target"
        position={Position.Top}
        className="!h-2 !w-2 !bg-slate-400"
      />
      <div className="border-b border-slate-100 px-3 py-1.5">
        <div className="flex items-center justify-between gap-2">
          <span
            className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
              NODE_PILL_STYLES[data.type] ?? "bg-slate-600 text-white"
            }`}
          >
            {data.type}
          </span>
          {data.isEntry && (
            <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
              entry
            </span>
          )}
        </div>
      </div>
      <div className="px-3 py-2 text-xs">
        <div className="font-medium text-slate-900">{data.label}</div>
        {data.subtitle && (
          <div className="mt-1 line-clamp-2 text-slate-500">{data.subtitle}</div>
        )}
      </div>
      <Handle
        type="source"
        position={Position.Bottom}
        className="!h-2 !w-2 !bg-slate-400"
      />
    </div>
  );
}

const nodeTypes: NodeTypes = { nexa: NexaNodeCard };

// ---------------------------------------------------------------------------
// Conversion helpers between NexaNode/Edge and React Flow shapes
// ---------------------------------------------------------------------------

interface EditorPosition {
  x: number;
  y: number;
}

function getNodePosition(node: NexaNode, fallback: EditorPosition): EditorPosition {
  const editor = (node.config?._editor as { position?: EditorPosition } | undefined);
  if (editor?.position && typeof editor.position.x === "number") {
    return editor.position;
  }
  return fallback;
}

function makeSubtitle(node: NexaNode): string | undefined {
  const c = node.config ?? {};
  if (node.type === "MESSAGE" && typeof c.text === "string") {
    return c.text.length > 60 ? `${c.text.slice(0, 60)}…` : c.text;
  }
  if (node.type === "ADD_TAG" && typeof c.tag === "string") {
    return `tag: ${c.tag}`;
  }
  if (node.type === "DELAY" && typeof c.seconds === "number") {
    return `${c.seconds}s`;
  }
  if (node.type === "WAIT_FOR_REPLY") {
    return typeof c.timeoutSeconds === "number" && c.timeoutSeconds > 0 ? `No reply after ${c.timeoutSeconds}s` : "Waits for a reply";
  }
  if (node.type === "WEBHOOK" && typeof c.url === "string") {
    return c.url.length > 50 ? `${c.url.slice(0, 50)}…` : c.url;
  }
  if (node.type === "SEND_TEMPLATE" && typeof c.templateName === "string") {
    return c.templateName;
  }
  if (node.type === "SEND_FORM") {
    const name = typeof c.formName === "string" && c.formName ? c.formName : "choose a form";
    return c.waitForSubmission ? `${name} · waits` : name;
  }
  if (node.type === "CREATE_LEAD" && typeof c.title === "string") {
    return c.title;
  }
  if (node.type === "AI_AGENT") {
    if (typeof c.agentName === "string" && c.agentName) {
      return `agent: ${c.agentName}`;
    }
    if (typeof c.agentId === "string" && c.agentId) {
      return `agent id: ${c.agentId.slice(0, 18)}${c.agentId.length > 18 ? "…" : ""}`;
    }
    return "choose an active agent";
  }
  if (node.type === "CONDITION") {
    const rules = c.rules as unknown[] | undefined;
    return `${rules?.length ?? 0} rule(s)`;
  }
  return undefined;
}

function toRFNodes(nexaNodes: NexaNode[]): RFNode[] {
  return nexaNodes.map((n, idx) => ({
    id: n.id,
    type: "nexa",
    position: getNodePosition(n, { x: 80 + (idx % 4) * 240, y: 80 + Math.floor(idx / 4) * 160 }),
    data: {
      label: n.id,
      type: n.type,
      isEntry: n.isEntry,
      subtitle: makeSubtitle(n),
    },
  }));
}

function toRFEdges(nexaEdges: NexaEdge[], nexaNodes: NexaNode[]): RFEdge[] {
  const explicit = nexaEdges.map((e, idx) => ({
    id: `e_${idx}_${e.from}_${e.to}`,
    source: e.from,
    target: e.to,
    label: e.label,
    markerEnd: { type: MarkerType.ArrowClosed },
  }));
  // Also synthesize edges from each node's `next` so flows without explicit
  // edges show their wiring.
  const implicit: RFEdge[] = [];
  for (const n of nexaNodes) {
    if (n.next) {
      implicit.push({
        id: `next_${n.id}_${n.next}`,
        source: n.id,
        target: n.next,
        markerEnd: { type: MarkerType.ArrowClosed },
      });
    }
  }
  // Dedupe by source-target
  const seen = new Set<string>();
  return [...explicit, ...implicit].filter((e) => {
    const k = `${e.source}->${e.target}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function fromRFNodes(rfNodes: RFNode[], original: NexaNode[]): NexaNode[] {
  const byId = new Map(original.map((n) => [n.id, n]));
  return rfNodes.map((rn) => {
    const existing = byId.get(rn.id);
    const baseConfig = (existing?.config ?? {}) as Record<string, unknown>;
    const cleanConfig = { ...baseConfig };
    cleanConfig._editor = { position: rn.position };
    return {
      id: rn.id,
      type: existing?.type ?? (rn.data as { type?: string }).type ?? "MESSAGE",
      isEntry: existing?.isEntry,
      config: cleanConfig,
      next: existing?.next,
      branches: existing?.branches,
    };
  });
}

function fromRFEdges(rfEdges: RFEdge[]): NexaEdge[] {
  return rfEdges.map((e) => ({
    from: e.source,
    to: e.target,
    label: typeof e.label === "string" ? e.label : undefined,
  }));
}

// ---------------------------------------------------------------------------
// Editor
// ---------------------------------------------------------------------------

export function FlowEditor({
  initialNodes,
  initialEdges,
  nodeTypes: availableNodeTypes,
  onSave,
}: FlowEditorProps) {
  const [nexaNodes, setNexaNodes] = useState<NexaNode[]>(initialNodes);
  const [nexaEdges, setNexaEdges] = useState<NexaEdge[]>(initialEdges);
  const [rfNodes, setRfNodes] = useState<RFNode[]>(() => toRFNodes(initialNodes));
  const [rfEdges, setRfEdges] = useState<RFEdge[]>(() =>
    toRFEdges(initialEdges, initialNodes),
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [configDraft, setConfigDraft] = useState("{}");
  const [configValid, setConfigValid] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [agentOptions, setAgentOptions] = useState<AiAgentOption[]>([]);
  const [agentLoadError, setAgentLoadError] = useState<string | null>(null);
  const [flowOptions, setFlowOptions] = useState<Array<{ id: string; name: string }>>([]);
  const nodeCounter = useRef(initialNodes.length);
  const [rfInstance, setRfInstance] = useState<ReactFlowInstance | null>(null);

  const selectedNode = useMemo(
    () => nexaNodes.find((n) => n.id === selectedId) ?? null,
    [nexaNodes, selectedId],
  );
  const selectedAgentConfig = (selectedNode?.config ?? {}) as Record<
    string,
    unknown
  >;

  useEffect(() => {
    let cancelled = false;
    api
      .get<AiAgentListResponse>("/api/v1/ai-agents?status=ACTIVE&limit=100")
      .then((data) => {
        if (cancelled) return;
        setAgentOptions(data.agents);
        setAgentLoadError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setAgentLoadError(
          err instanceof Error ? err.message : "Could not load active AI agents.",
        );
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Load the tenant's bots for the LINK_BOT picker.
  useEffect(() => {
    let cancelled = false;
    api
      .get<Array<{ id: string; name: string }>>("/api/v1/flows")
      .then((rows) => {
        if (!cancelled) setFlowOptions(rows.map((r) => ({ id: r.id, name: r.name })));
      })
      .catch(() => {
        /* non-fatal: the LINK_BOT picker just shows no options */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Keep configDraft in sync when selecting a different node.
  useEffect(() => {
    if (!selectedNode) {
      setConfigDraft("{}");
      setConfigValid(true);
      return;
    }
    const { _editor, ...cleanConfig } = selectedNode.config as Record<
      string,
      unknown
    >;
    setConfigDraft(JSON.stringify(cleanConfig, null, 2));
    setConfigValid(true);
  }, [selectedId]); // eslint-disable-line react-hooks/exhaustive-deps

  const onNodesChange = useCallback((changes: NodeChange[]) => {
    setRfNodes((nds) => {
      const next = applyNodeChanges(changes, nds);
      const hasRemovedNode = changes.some((change) => change.type === "remove");
      const nextNodeIds = new Set(next.map((node) => node.id));
      const syncedEdges = hasRemovedNode
        ? nexaEdges.filter(
            (edge) => nextNodeIds.has(edge.from) && nextNodeIds.has(edge.to),
          )
        : nexaEdges;

      if (hasRemovedNode) setNexaEdges(syncedEdges);

      // Sync positions and routes back into NexaNodes. Routes come from the
      // visible canvas edges so saved flow execution matches what operators see.
      setNexaNodes((prev) =>
        syncNodeRoutingFromEdges(fromRFNodes(next, prev), syncedEdges),
      );
      const positional = changes.some((c) => c.type === "position" && c.dragging === false);
      if (positional) setDirty(true);
      return next;
    });
  }, [nexaEdges]);

  const onEdgesChange = useCallback((changes: EdgeChange[]) => {
    setRfEdges((eds) => {
      const next = applyEdgeChanges(changes, eds);
      const nextNexaEdges = fromRFEdges(next);
      setNexaEdges(nextNexaEdges);
      setNexaNodes((prev) => syncNodeRoutingFromEdges(prev, nextNexaEdges));
      if (changes.some((c) => c.type === "remove")) setDirty(true);
      return next;
    });
  }, []);

  const onConnect = useCallback((conn: Connection) => {
    setRfEdges((eds) => {
      const sourceNode = nexaNodes.find((node) => node.id === conn.source);
      const sourceHasBranches =
        !!sourceNode?.branches && Object.keys(sourceNode.branches).length > 0;
      const baseEdges = sourceHasBranches
        ? eds
        : eds.filter((edge) => edge.source !== conn.source);
      const next = addEdge(
        { ...conn, markerEnd: { type: MarkerType.ArrowClosed } },
        baseEdges,
      );
      const nextNexaEdges = fromRFEdges(next);
      setNexaEdges(nextNexaEdges);
      setNexaNodes((prev) => syncNodeRoutingFromEdges(prev, nextNexaEdges));
      return next;
    });
    setDirty(true);
  }, [nexaNodes]);

  const addNodeOfType = useCallback(
    (type: string, dropPosition?: { x: number; y: number }) => {
      nodeCounter.current += 1;
      const newId = `n_${nodeCounter.current}_${Date.now().toString(36)}`;
      const defaultConfig: Record<string, unknown> =
        type === "MESSAGE"
          ? { text: "Hello!" }
          : type === "IMAGE" || type === "VIDEO"
            ? { mediaUrl: "", caption: "" }
            : type === "DOCUMENT"
              ? { mediaUrl: "", caption: "", filename: "" }
              : type === "BUTTONS"
                ? { body: "", buttons: [{ id: "btn_1", title: "" }] }
                : type === "LIST"
                  ? { body: "", buttonLabel: "Menu", rows: [{ id: "row_1", title: "" }] }
                  : type === "CTA_URL"
                    ? { body: "", displayText: "Open", url: "https://" }
                    : type === "CATALOG"
                      ? { body: "", thumbnailProductId: "" }
                      : type === "PRODUCT_LIST"
                        ? {
                            catalogId: "",
                            header: "Shop with us",
                            body: "Browse our products and add to cart:",
                            sectionTitle: "Products",
                            footer: "",
                          }
                      : type === "LINK_BOT"
                        ? { flowId: "" }
                        : type === "PAYMENT"
                          ? {
                              body: "",
                              currency: "INR",
                              paymentConfiguration: "",
                              items: [{ name: "", amount: 0, quantity: 1 }],
                            }
                          : type === "API_CONTROLLED_MESSAGE"
                      ? { url: "https://", method: "GET", responsePath: "" }
                      : type === "SEND_TEMPLATE"
            ? { templateName: "", languageCode: "en", bodyParams: [] }
            : type === "CREATE_LEAD"
              ? { title: "New lead from workflow" }
              : type === "ADD_TAG"
                ? { tag: "" }
                : type === "DELAY"
                  ? { seconds: 60 }
                  : type === "CONDITION"
                    ? { rules: [], default: "" }
                    : type === "WEBHOOK"
                      ? { url: "https://", method: "POST" }
                      : type === "AI_RESPONSE"
                        ? { autoSend: false }
                        : type === "AI_CLASSIFY_INTENT"
                          ? {
                              labels: ["pricing", "support", "booking"],
                              context: "",
                            }
                          : type === "AI_SUMMARIZE"
                            ? {
                                outputVar: "aiSummary",
                                focus: "next steps for the agent",
                                lookback: 40,
                              }
                            : type === "AI_EXTRACT_DATA"
                              ? {
                                  fields: {
                                    name: "Customer's full name.",
                                    email: "Customer's email address.",
                                    phone: "Customer's phone with country code.",
                                  },
                                  outputVar: "aiExtracted",
                                }
                              : type === "AI_TRANSLATE"
                                ? {
                                    text: "{{triggerText}}",
                                    targetLanguage: "en",
                                    outputVar: "aiTranslation",
                                  }
                                : type === "AI_COMPLIANCE_CHECK"
                                  ? { text: "{{aiSuggestion}}" }
                                  : type === "AI_AGENT"
                                    ? {
                                        // agentId left blank — operator picks
                                        // it via the config drawer (we don't
                                        // ship an agent picker dropdown in the
                                        // JSON editor yet, so the node ships
                                        // with a placeholder + comment).
                                        agentId: "",
                                        replyVar: "aiAgentReply",
                                        toolResultsVar: "aiAgentToolResults",
                                        reasonVar: "aiAgentReason",
                                        historyLookback: 12,
                                      }
                                    : type === "WAIT_FOR_REPLY"
                                      ? {}
                                      : type === "SWITCH"
                                        ? {
                                            field: "triggerText",
                                            branches: { default: "" },
                                          }
                                        : type === "FILTER"
                                          ? { requireTag: "" }
                                          : type === "SEND_FORM"
                                            ? { formId: "", body: "", ctaLabel: "Fill form", waitForSubmission: false }
                                            : {};
      const position = dropPosition ?? { x: 200, y: 200 + nodeCounter.current * 30 };
      const newNode: NexaNode = {
        id: newId,
        type,
        config: { ...defaultConfig, _editor: { position } },
        isEntry: type === "START" && !nexaNodes.some((n) => n.isEntry || n.type === "START"),
      };
      setNexaNodes((p) => [...p, newNode]);
      setRfNodes((p) => [
        ...p,
        {
          id: newId,
          type: "nexa",
          position,
          data: {
            label: newId,
            type,
            isEntry: newNode.isEntry,
            subtitle: makeSubtitle(newNode),
          },
        },
      ]);
      setSelectedId(newId);
      setDirty(true);
    },
    [nexaNodes],
  );

  const onNodeClick = useCallback((_: unknown, node: RFNode) => {
    setSelectedId(node.id);
  }, []);

  function applyConfig() {
    if (!selectedNode) return;
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(configDraft) as Record<string, unknown>;
    } catch {
      setConfigValid(false);
      return;
    }
    setConfigValid(true);
    setNexaNodes((prev) =>
      prev.map((n) => {
        if (n.id !== selectedNode.id) return n;
        const editor = (n.config as Record<string, unknown>)._editor;
        const newConfig = { ...parsed, _editor: editor };
        return { ...n, config: newConfig };
      }),
    );
    setRfNodes((prev) =>
      prev.map((rn) =>
        rn.id === selectedNode.id
          ? {
              ...rn,
              data: {
                ...(rn.data as object),
                subtitle: makeSubtitle({ ...selectedNode, config: parsed }),
              },
            }
          : rn,
      ),
    );
    setDirty(true);
  }

  function patchSelectedConfig(patch: Record<string, unknown>) {
    if (!selectedNode) return;
    const existingConfig = selectedNode.config as Record<string, unknown>;
    const editor = existingConfig._editor;
    const cleanConfig = { ...existingConfig };
    delete cleanConfig._editor;
    const nextCleanConfig = { ...cleanConfig, ...patch };
    const nextNode = {
      ...selectedNode,
      config: { ...nextCleanConfig, _editor: editor },
    };

    setNexaNodes((prev) =>
      prev.map((n) => (n.id === selectedNode.id ? nextNode : n)),
    );
    setRfNodes((prev) =>
      prev.map((rn) =>
        rn.id === selectedNode.id
          ? {
              ...rn,
              data: {
                ...(rn.data as object),
                subtitle: makeSubtitle(nextNode),
              },
            }
          : rn,
      ),
    );
    setConfigDraft(JSON.stringify(nextCleanConfig, null, 2));
    setConfigValid(true);
    setDirty(true);
  }

  function deleteSelectedNode() {
    if (!selectedNode) return;
    if (!confirm(`Delete node "${selectedNode.id}"?`)) return;
    const nextRfEdges = rfEdges.filter(
      (e) => e.source !== selectedNode.id && e.target !== selectedNode.id,
    );
    const nextNexaEdges = fromRFEdges(nextRfEdges);

    setNexaNodes((prev) =>
      syncNodeRoutingFromEdges(
        removeNodeRoutingReferences(prev, selectedNode.id),
        nextNexaEdges,
      ),
    );
    setRfNodes((prev) => prev.filter((rn) => rn.id !== selectedNode.id));
    setRfEdges(nextRfEdges);
    setNexaEdges(nextNexaEdges);
    setSelectedId(null);
    setDirty(true);
  }

  function toggleEntry() {
    if (!selectedNode) return;
    setNexaNodes((prev) =>
      prev.map((n) =>
        n.id === selectedNode.id
          ? { ...n, isEntry: !n.isEntry }
          : selectedNode.isEntry
            ? n
            : { ...n, isEntry: false }, // only one entry node at a time
      ),
    );
    setRfNodes((prev) =>
      prev.map((rn) =>
        rn.id === selectedNode.id
          ? { ...rn, data: { ...(rn.data as object), isEntry: !selectedNode.isEntry } }
          : selectedNode.isEntry
            ? rn
            : {
                ...rn,
                data: { ...(rn.data as object), isEntry: false },
              },
      ),
    );
    setDirty(true);
  }

  async function handleSave() {
    setSaving(true);
    setSaveError(null);
    try {
      const routedNodes = syncNodeRoutingFromEdges(nexaNodes, nexaEdges);
      await onSave(routedNodes, nexaEdges);
      setNexaNodes(routedNodes);
      setDirty(false);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-3 xl:h-[calc(100vh-180px)] xl:grid-cols-[11rem_minmax(0,1fr)_18rem]">
      {/* Left palette */}
      <div className="max-h-56 space-y-3 overflow-y-auto rounded-lg border border-slate-200 bg-white p-3 xl:max-h-none">
        <div>
          <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Add node
          </div>
          <div className="space-y-1">
            {availableNodeTypes.map((nt) => (
              <button
                key={nt.type}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData("application/reactflow", nt.type);
                  e.dataTransfer.effectAllowed = "move";
                }}
                onClick={() => addNodeOfType(nt.type)}
                className={`block w-full cursor-grab rounded-md border border-slate-200 px-2 py-1.5 text-left text-xs hover:bg-slate-50 active:cursor-grabbing`}
              >
                <span
                  className={`mr-1.5 inline-block rounded px-1 py-0.5 text-[9px] font-medium ${
                    NODE_PILL_STYLES[nt.type] ?? "bg-slate-600 text-white"
                  }`}
                >
                  {nt.type}
                </span>
                <span className="text-slate-700">{nt.label}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="rounded-md border border-slate-200 bg-slate-50 p-2 text-[10px] text-slate-600">
          Drag a node from here onto the canvas to add it (or click it). Drag a
          placed node to reposition it, and drag from the bottom dot of one node
          onto the top dot of another to connect them.
        </div>
      </div>

      {/* Canvas */}
      <div
        className="relative min-h-[34rem] overflow-hidden rounded-lg border border-slate-200 bg-slate-50"
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
        }}
        onDrop={(e) => {
          e.preventDefault();
          const type = e.dataTransfer.getData("application/reactflow");
          if (!type || !rfInstance) return;
          const position = rfInstance.screenToFlowPosition({
            x: e.clientX,
            y: e.clientY,
          });
          addNodeOfType(type, position);
        }}
      >
        <ReactFlow
          nodes={rfNodes}
          edges={rfEdges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onNodeClick={onNodeClick}
          onPaneClick={() => setSelectedId(null)}
          onInit={setRfInstance}
          nodeTypes={nodeTypes}
          fitView
        >
          <Background gap={20} size={1} />
          <MiniMap pannable zoomable className="!bg-white" />
          <Controls />
        </ReactFlow>
        <div className="absolute right-3 top-3 flex items-center gap-2">
          {dirty && (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] text-amber-800">
              unsaved
            </span>
          )}
          {saveError && (
            <span className="rounded-md bg-red-50 px-2 py-0.5 text-[11px] text-red-700">
              {saveError}
            </span>
          )}
          <button
            onClick={handleSave}
            disabled={saving || !dirty}
            className="rounded-md bg-emerald-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {saving ? "Saving…" : "Save flow"}
          </button>
        </div>
      </div>

      {/* Right config panel */}
      <div className="max-h-[32rem] overflow-y-auto rounded-lg border border-slate-200 bg-white p-3 xl:max-h-none">
        {selectedNode ? (
          <div className="space-y-3">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Selected node
              </div>
              <div className="mt-1 flex items-center gap-1.5">
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                    NODE_PILL_STYLES[selectedNode.type] ?? "bg-slate-600 text-white"
                  }`}
                >
                  {selectedNode.type}
                </span>
                <span className="font-mono text-[10px] text-slate-500">
                  {selectedNode.id}
                </span>
              </div>
            </div>

            <div>
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={!!selectedNode.isEntry}
                  onChange={toggleEntry}
                />
                Entry node (flow starts here)
              </label>
            </div>

            {selectedNode.type === "WAIT_FOR_REPLY" && (
              <div className="space-y-3 rounded-md border border-rose-200 bg-rose-50 p-3">
                <label className="block text-xs font-medium text-slate-700">
                  No-reply timeout in seconds
                  <input type="number" min={0} max={2592000} step={1}
                    value={typeof selectedNode.config.timeoutSeconds === "number" ? selectedNode.config.timeoutSeconds : 0}
                    onChange={(event) => patchSelectedConfig({ timeoutSeconds: Number(event.target.value) })}
                    className="mt-1 w-full rounded-md border border-rose-200 bg-white px-2 py-1.5" />
                </label>
                <p className="text-xs text-slate-600">Use 0 to wait without a deadline. A reply follows the normal connection.</p>
                <label className="block text-xs font-medium text-slate-700">
                  If there is no reply
                  <select value={typeof selectedNode.config.timeoutNodeId === "string" ? selectedNode.config.timeoutNodeId : ""}
                    onChange={(event) => patchSelectedConfig({ timeoutNodeId: event.target.value })}
                    className="mt-1 w-full rounded-md border border-rose-200 bg-white px-2 py-1.5">
                    <option value="">Finish the run</option>
                    {nexaNodes.filter((node) => node.id !== selectedNode.id).map((node) => (
                      <option key={node.id} value={node.id}>{node.type} · {node.id}</option>
                    ))}
                  </select>
                </label>
              </div>
            )}

            {selectedNode.type === "AI_AGENT" && (
              <div className="rounded-md border border-violet-200 bg-violet-50/70 p-3">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-violet-700">
                  AI Agent
                </div>
                <label className="mt-2 block text-xs font-medium text-slate-700">
                  Active agent
                  <select
                    value={
                      typeof selectedAgentConfig.agentId === "string"
                        ? selectedAgentConfig.agentId
                        : ""
                    }
                    onChange={(e) => {
                      const agent = agentOptions.find(
                        (a) => a.id === e.target.value,
                      );
                      patchSelectedConfig({
                        agentId: e.target.value,
                        agentName: agent?.name ?? "",
                      });
                    }}
                    className="mt-1 w-full rounded-md border border-violet-200 bg-white px-2 py-1.5 text-xs focus:border-violet-500 focus:outline-none"
                  >
                    <option value="">Choose an agent...</option>
                    {agentOptions.map((agent) => (
                      <option key={agent.id} value={agent.id}>
                        {agent.isDefault ? "Default: " : ""}
                        {agent.name} · {agent.model}
                      </option>
                    ))}
                  </select>
                </label>
                {agentLoadError && (
                  <p className="mt-2 rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[10px] text-amber-800">
                    {agentLoadError}
                  </p>
                )}
                {!agentLoadError && agentOptions.length === 0 && (
                  <p className="mt-2 text-[10px] text-slate-500">
                    No active agents yet. Create and publish one in{" "}
                    <a className="font-semibold text-violet-700 underline" href="/dashboard/ai-agents">
                      AI Agents
                    </a>
                    .
                  </p>
                )}
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <label className="block text-xs font-medium text-slate-700">
                    Reply var
                    <input
                      value={
                        typeof selectedAgentConfig.replyVar === "string"
                          ? selectedAgentConfig.replyVar
                          : "aiAgentReply"
                      }
                      onChange={(e) =>
                        patchSelectedConfig({ replyVar: e.target.value })
                      }
                      className="mt-1 w-full rounded-md border border-violet-200 bg-white px-2 py-1.5 font-mono text-[11px] focus:border-violet-500 focus:outline-none"
                    />
                  </label>
                  <label className="block text-xs font-medium text-slate-700">
                    Lookback
                    <input
                      type="number"
                      min="1"
                      max="50"
                      value={
                        typeof selectedAgentConfig.historyLookback === "number"
                          ? selectedAgentConfig.historyLookback
                          : 12
                      }
                      onChange={(e) =>
                        patchSelectedConfig({
                          historyLookback: Number(e.target.value),
                        })
                      }
                      className="mt-1 w-full rounded-md border border-violet-200 bg-white px-2 py-1.5 text-xs focus:border-violet-500 focus:outline-none"
                    />
                  </label>
                  <label className="block text-xs font-medium text-slate-700">
                    Reason var
                    <input
                      value={
                        typeof selectedAgentConfig.reasonVar === "string"
                          ? selectedAgentConfig.reasonVar
                          : "aiAgentReason"
                      }
                      onChange={(e) =>
                        patchSelectedConfig({ reasonVar: e.target.value })
                      }
                      className="mt-1 w-full rounded-md border border-violet-200 bg-white px-2 py-1.5 font-mono text-[11px] focus:border-violet-500 focus:outline-none"
                    />
                  </label>
                  <label className="block text-xs font-medium text-slate-700">
                    Tool var
                    <input
                      value={
                        typeof selectedAgentConfig.toolResultsVar === "string"
                          ? selectedAgentConfig.toolResultsVar
                          : "aiAgentToolResults"
                      }
                      onChange={(e) =>
                        patchSelectedConfig({ toolResultsVar: e.target.value })
                      }
                      className="mt-1 w-full rounded-md border border-violet-200 bg-white px-2 py-1.5 font-mono text-[11px] focus:border-violet-500 focus:outline-none"
                    />
                  </label>
                </div>
                <p className="mt-2 text-[10px] leading-4 text-slate-500">
                  Wire this node into a MESSAGE node that sends{" "}
                  <code>{"{{aiAgentReply}}"}</code>. Tool calls mutate CRM state
                  through the existing backend allowlist.
                </p>
              </div>
            )}

            {selectedNode.type !== "AI_AGENT" && (
              <NodeConfigForm
                type={selectedNode.type}
                config={selectedNode.config as Record<string, unknown>}
                patch={patchSelectedConfig}
                flows={flowOptions}
              />
            )}

            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Advanced — raw config (JSON)
              </label>
              <textarea
                aria-label="Advanced raw config JSON"
                rows={12}
                value={configDraft}
                onChange={(e) => {
                  setConfigDraft(e.target.value);
                  setConfigValid(true);
                }}
                onBlur={applyConfig}
                spellCheck={false}
                className={`mt-1 block w-full rounded-md border px-2 py-1 font-mono text-[11px] ${
                  configValid ? "border-slate-300" : "border-red-400"
                }`}
              />
              {!configValid && (
                <p className="mt-1 text-[11px] text-red-600">
                  Invalid JSON — fix before blurring out.
                </p>
              )}
              <button
                onClick={applyConfig}
                className="mt-2 w-full rounded-md border border-slate-300 px-3 py-1 text-xs hover:bg-slate-50"
              >
                Apply
              </button>
            </div>

            <ConfigHint type={selectedNode.type} />

            <button
              onClick={deleteSelectedNode}
              className="w-full rounded-md border border-red-300 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
            >
              Delete node
            </button>
          </div>
        ) : (
          <p className="text-xs text-slate-500">
            Click a node to edit its config, or use the palette to add one.
          </p>
        )}
      </div>
    </div>
  );
}

function ConfigHint({ type }: { type: string }) {
  const hint = (() => {
    switch (type) {
      case "MESSAGE":
        return '{ "text": "Hi {{contactName}}, …" }';
      case "SEND_TEMPLATE":
        return '{ "templateName": "hello_world", "languageCode": "en", "bodyParams": ["{{name}}"] }';
      case "CREATE_LEAD":
        return '{ "title": "Inquiry from {{triggerText}}" }';
      case "ADD_TAG":
        return '{ "tag": "vip" }';
      case "DELAY":
        return '{ "seconds": 60 }';
      case "CONDITION":
        return '{ "rules": [{"path":"triggerText","op":"contains","value":"book","goto":"nodeId"}], "default": "nodeId" }';
      case "WEBHOOK":
        return '{ "url": "https://…", "method": "POST", "headers": {}, "body": {} }';
      case "AI_RESPONSE":
        return '{ "autoSend": false }';
      case "AI_AGENT":
        return '{ "agentId": "cuid...", "replyVar": "aiAgentReply", "historyLookback": 12 }';
      case "IMAGE":
      case "VIDEO":
        return '{ "mediaUrl": "https://…/file.jpg", "caption": "optional" }';
      case "DOCUMENT":
        return '{ "mediaUrl": "https://…/file.pdf", "caption": "optional", "filename": "brochure.pdf" }';
      case "BUTTONS":
        return '{ "body": "Pick one", "buttons": [{ "id": "yes", "title": "Yes" }] }';
      case "LIST":
        return '{ "body": "Choose", "buttonLabel": "Menu", "rows": [{ "id": "a", "title": "Option A" }] }';
      case "CTA_URL":
        return '{ "body": "Visit us", "displayText": "Open", "url": "https://example.com" }';
      case "API_CONTROLLED_MESSAGE":
        return '{ "url": "https://api.example.com/reply", "method": "POST", "responsePath": "data.message" }';
      case "CATALOG":
        return '{ "body": "Browse our catalog", "thumbnailProductId": "SKU-123" }';
      case "PRODUCT_LIST":
        return '{ "catalogId": "commerce-catalog-id", "header": "Shop with us", "body": "Browse and add to cart:", "sectionTitle": "Products" }';
      case "LINK_BOT":
        return '{ "flowId": "cuid-of-target-bot" }';
      case "PAYMENT":
        return '{ "body": "Pay for your order", "currency": "INR", "paymentConfiguration": "my-config", "items": [{ "name": "Plan", "amount": 499, "quantity": 1 }] }';
      default:
        return null;
    }
  })();
  if (!hint) return null;
  return (
    <div className="rounded-md border border-slate-200 bg-slate-50 p-2">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
        Example
      </div>
      <pre className="mt-1 whitespace-pre-wrap break-all font-mono text-[10px] text-slate-700">
        {hint}
      </pre>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Friendly per-node config form — the common node types get real fields
// instead of forcing operators to hand-edit JSON (which stays below as an
// "advanced" escape hatch). Unknown types render nothing here.
// ---------------------------------------------------------------------------

const fieldInput =
  "mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-xs focus:border-emerald-500 focus:outline-none";

// SEND_FORM config: pick a published form, set the body/CTA, and choose whether
// the flow waits for the submission before continuing. Fetches forms itself so
// no extra prop plumbing is needed.
function SendFormConfig({
  config,
  patch,
}: {
  config: Record<string, unknown>;
  patch: (p: Record<string, unknown>) => void;
}) {
  const [forms, setForms] = useState<Array<{ id: string; name: string; status: string; metaFlowId?: string | null }>>([]);
  useEffect(() => {
    api
      .get<Array<{ id: string; name: string; status: string; metaFlowId?: string | null }>>(
        "/api/v1/whatsapp-forms",
      )
      .then(setForms)
      .catch(() => setForms([]));
  }, []);
  const sendable = forms.filter((f) => f.status === "PUBLISHED" && f.metaFlowId);
  const str = (k: string, d = "") => (typeof config[k] === "string" ? (config[k] as string) : d);

  return (
    <div className="space-y-2">
      <label className="block text-xs font-medium text-slate-600">
        Form
        <select
          value={str("formId")}
          onChange={(e) => {
            const f = sendable.find((x) => x.id === e.target.value);
            patch({ formId: e.target.value, formName: f?.name ?? "" });
          }}
          className={fieldInput}
        >
          <option value="">Select a published form…</option>
          {sendable.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
      </label>
      {sendable.length === 0 && (
        <p className="text-[11px] text-amber-600">
          No sendable forms yet — publish a form and connect the WhatsApp Business API first.
        </p>
      )}
      <label className="block text-xs font-medium text-slate-600">
        Message text (optional)
        <textarea
          rows={2}
          value={str("body")}
          onChange={(e) => patch({ body: e.target.value })}
          placeholder="Please fill this quick form 👇"
          className={fieldInput}
        />
      </label>
      <label className="block text-xs font-medium text-slate-600">
        Button label
        <input
          value={str("ctaLabel")}
          onChange={(e) => patch({ ctaLabel: e.target.value })}
          placeholder="Fill form"
          maxLength={20}
          className={fieldInput}
        />
      </label>
      <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
        <input
          type="checkbox"
          checked={Boolean(config.waitForSubmission)}
          onChange={(e) => patch({ waitForSubmission: e.target.checked })}
          className="rounded border-slate-300"
        />
        Wait for submission before continuing
      </label>
    </div>
  );
}

function NodeConfigForm({
  type,
  config,
  patch,
  flows = [],
}: {
  type: string;
  config: Record<string, unknown>;
  patch: (p: Record<string, unknown>) => void;
  flows?: Array<{ id: string; name: string }>;
}) {
  const str = (k: string, d = "") =>
    typeof config[k] === "string" ? (config[k] as string) : d;
  const num = (k: string, d = 0) =>
    typeof config[k] === "number" ? (config[k] as number) : d;

  switch (type) {
    case "MESSAGE":
      return (
        <label className="block text-xs font-medium text-slate-600">
          Message text
          <textarea
            aria-label="Message text"
            rows={4}
            value={str("text")}
            onChange={(e) => patch({ text: e.target.value })}
            placeholder="Hi {{contactName}}, …"
            className={fieldInput}
          />
        </label>
      );
    case "SEND_TEMPLATE": {
      const params = Array.isArray(config.bodyParams)
        ? (config.bodyParams as unknown[]).map(String).join(", ")
        : "";
      return (
        <div className="space-y-2">
          <label className="block text-xs font-medium text-slate-600">
            Template name
            <input
              value={str("templateName")}
              onChange={(e) => patch({ templateName: e.target.value })}
              className={fieldInput}
            />
          </label>
          <label className="block text-xs font-medium text-slate-600">
            Language code
            <input
              value={str("languageCode", "en")}
              onChange={(e) => patch({ languageCode: e.target.value })}
              className={fieldInput}
            />
          </label>
          <label className="block text-xs font-medium text-slate-600">
            Body params (comma-separated)
            <input
              value={params}
              onChange={(e) =>
                patch({
                  bodyParams: e.target.value
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean),
                })
              }
              placeholder="{{name}}, {{date}}"
              className={fieldInput}
            />
          </label>
        </div>
      );
    }
    case "SEND_FORM":
      return <SendFormConfig config={config} patch={patch} />;
    case "DELAY":
      return (
        <label className="block text-xs font-medium text-slate-600">
          Wait (seconds)
          <input
            type="number"
            min={0}
            value={num("seconds", 60)}
            onChange={(e) => patch({ seconds: Number(e.target.value) })}
            className={fieldInput}
          />
        </label>
      );
    case "ADD_TAG":
      return (
        <label className="block text-xs font-medium text-slate-600">
          Tag
          <input
            value={str("tag")}
            onChange={(e) => patch({ tag: e.target.value })}
            placeholder="vip"
            className={fieldInput}
          />
        </label>
      );
    case "CREATE_LEAD":
      return (
        <label className="block text-xs font-medium text-slate-600">
          Lead title
          <input
            value={str("title")}
            onChange={(e) => patch({ title: e.target.value })}
            placeholder="Inquiry from {{contactName}}"
            className={fieldInput}
          />
        </label>
      );
    case "WEBHOOK":
      return (
        <div className="space-y-2">
          <label className="block text-xs font-medium text-slate-600">
            URL
            <input
              value={str("url", "https://")}
              onChange={(e) => patch({ url: e.target.value })}
              className={fieldInput}
            />
          </label>
          <label className="block text-xs font-medium text-slate-600">
            Method
            <select
              value={str("method", "POST")}
              onChange={(e) => patch({ method: e.target.value })}
              className={fieldInput}
            >
              {["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>
        </div>
      );
    case "IMAGE":
    case "VIDEO":
    case "DOCUMENT": {
      const kind = type === "IMAGE" ? "Image" : type === "VIDEO" ? "Video" : "Document";
      return (
        <div className="space-y-2">
          <label className="block text-xs font-medium text-slate-600">
            {kind} URL (public https link)
            <input
              value={str("mediaUrl")}
              onChange={(e) => patch({ mediaUrl: e.target.value })}
              placeholder="https://example.com/file"
              className={fieldInput}
            />
          </label>
          <label className="block text-xs font-medium text-slate-600">
            Caption (optional)
            <input
              value={str("caption")}
              onChange={(e) => patch({ caption: e.target.value })}
              className={fieldInput}
            />
          </label>
          {type === "DOCUMENT" && (
            <label className="block text-xs font-medium text-slate-600">
              Filename (optional)
              <input
                value={str("filename")}
                onChange={(e) => patch({ filename: e.target.value })}
                placeholder="brochure.pdf"
                className={fieldInput}
              />
            </label>
          )}
        </div>
      );
    }
    case "BUTTONS":
      return <ButtonsForm config={config} patch={patch} />;
    case "LIST":
      return <ListForm config={config} patch={patch} />;
    case "CTA_URL":
      return (
        <div className="space-y-2">
          <label className="block text-xs font-medium text-slate-600">
            Body text
            <textarea
              rows={3}
              value={str("body")}
              onChange={(e) => patch({ body: e.target.value })}
              className={fieldInput}
            />
          </label>
          <label className="block text-xs font-medium text-slate-600">
            Button label
            <input
              value={str("displayText", "Open")}
              maxLength={20}
              onChange={(e) => patch({ displayText: e.target.value })}
              className={fieldInput}
            />
          </label>
          <label className="block text-xs font-medium text-slate-600">
            URL
            <input
              value={str("url", "https://")}
              onChange={(e) => patch({ url: e.target.value })}
              placeholder="https://example.com"
              className={fieldInput}
            />
          </label>
        </div>
      );
    case "CATALOG":
      return (
        <div className="space-y-2">
          <label className="block text-xs font-medium text-slate-600">
            Body text
            <textarea
              rows={3}
              value={str("body")}
              onChange={(e) => patch({ body: e.target.value })}
              className={fieldInput}
            />
          </label>
          <label className="block text-xs font-medium text-slate-600">
            Thumbnail product retailer ID
            <input
              value={str("thumbnailProductId")}
              onChange={(e) => patch({ thumbnailProductId: e.target.value })}
              placeholder="SKU-123"
              className={fieldInput}
            />
          </label>
        </div>
      );
    case "PRODUCT_LIST":
      return (
        <div className="space-y-2">
          <label className="block text-xs font-medium text-slate-600">
            Commerce catalog ID
            <input
              value={str("catalogId")}
              onChange={(e) => patch({ catalogId: e.target.value })}
              placeholder="commerce-catalog-id"
              className={fieldInput}
            />
            <span className="mt-0.5 block text-[10px] font-normal text-slate-400">
              A catalog synced to Meta (must have a metaCatalogId). In-stock
              products are sent as a browse-and-cart product list.
            </span>
          </label>
          <label className="block text-xs font-medium text-slate-600">
            Header
            <input
              value={str("header")}
              onChange={(e) => patch({ header: e.target.value })}
              placeholder="Shop with us"
              className={fieldInput}
            />
          </label>
          <label className="block text-xs font-medium text-slate-600">
            Body text
            <textarea
              rows={2}
              value={str("body")}
              onChange={(e) => patch({ body: e.target.value })}
              placeholder="Browse our products and add to cart:"
              className={fieldInput}
            />
          </label>
          <label className="block text-xs font-medium text-slate-600">
            Section title
            <input
              value={str("sectionTitle")}
              onChange={(e) => patch({ sectionTitle: e.target.value })}
              placeholder="Products"
              className={fieldInput}
            />
          </label>
          <label className="block text-xs font-medium text-slate-600">
            Footer (optional)
            <input
              value={str("footer")}
              onChange={(e) => patch({ footer: e.target.value })}
              className={fieldInput}
            />
          </label>
        </div>
      );
    case "LINK_BOT":
      return (
        <label className="block text-xs font-medium text-slate-600">
          Target bot
          <select
            value={str("flowId")}
            onChange={(e) => patch({ flowId: e.target.value })}
            className={fieldInput}
          >
            <option value="">Choose a bot…</option>
            {flows.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </label>
      );
    case "PAYMENT":
      return <PaymentForm config={config} patch={patch} />;
    case "API_CONTROLLED_MESSAGE":
      return (
        <div className="space-y-2">
          <label className="block text-xs font-medium text-slate-600">
            API URL
            <input
              value={str("url", "https://")}
              onChange={(e) => patch({ url: e.target.value })}
              className={fieldInput}
            />
          </label>
          <label className="block text-xs font-medium text-slate-600">
            Method
            <select
              value={str("method", "GET")}
              onChange={(e) => patch({ method: e.target.value })}
              className={fieldInput}
            >
              {["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs font-medium text-slate-600">
            Response text path (dot path, optional)
            <input
              value={str("responsePath")}
              onChange={(e) => patch({ responsePath: e.target.value })}
              placeholder="data.reply"
              className={fieldInput}
            />
          </label>
          <p className="text-[10px] text-slate-400">
            Headers / request body can be set in the advanced JSON below.
          </p>
        </div>
      );
    default:
      return null;
  }
}

function ButtonsForm({
  config,
  patch,
}: {
  config: Record<string, unknown>;
  patch: (p: Record<string, unknown>) => void;
}) {
  const body = typeof config.body === "string" ? config.body : "";
  const buttons = Array.isArray(config.buttons)
    ? (config.buttons as Array<{ id?: string; title?: string }>)
    : [];
  return (
    <div className="space-y-2">
      <label className="block text-xs font-medium text-slate-600">
        Body text
        <textarea
          rows={3}
          value={body}
          onChange={(e) => patch({ body: e.target.value })}
          className={fieldInput}
        />
      </label>
      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
        Buttons (max 3)
      </div>
      {buttons.map((b, i) => (
        <div key={i} className="flex items-center gap-1">
          <input
            value={typeof b.title === "string" ? b.title : ""}
            maxLength={20}
            placeholder={`Button ${i + 1}`}
            onChange={(e) =>
              patch({
                buttons: buttons.map((x, idx) =>
                  idx === i ? { ...x, title: e.target.value } : x,
                ),
              })
            }
            className={fieldInput}
          />
          <button
            type="button"
            onClick={() => patch({ buttons: buttons.filter((_, idx) => idx !== i) })}
            className="rounded p-1 text-red-500 hover:bg-red-50"
            title="Remove"
          >
            ✕
          </button>
        </div>
      ))}
      {buttons.length < 3 && (
        <button
          type="button"
          onClick={() =>
            patch({ buttons: [...buttons, { id: `btn_${buttons.length + 1}`, title: "" }] })
          }
          className="rounded-md border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50"
        >
          + Add button
        </button>
      )}
    </div>
  );
}

function ListForm({
  config,
  patch,
}: {
  config: Record<string, unknown>;
  patch: (p: Record<string, unknown>) => void;
}) {
  const body = typeof config.body === "string" ? config.body : "";
  const buttonLabel = typeof config.buttonLabel === "string" ? config.buttonLabel : "Menu";
  const rows = Array.isArray(config.rows)
    ? (config.rows as Array<{ id?: string; title?: string; description?: string }>)
    : [];
  const setRow = (i: number, p: Record<string, unknown>) =>
    patch({ rows: rows.map((x, idx) => (idx === i ? { ...x, ...p } : x)) });
  return (
    <div className="space-y-2">
      <label className="block text-xs font-medium text-slate-600">
        Body text
        <textarea
          rows={3}
          value={body}
          onChange={(e) => patch({ body: e.target.value })}
          className={fieldInput}
        />
      </label>
      <label className="block text-xs font-medium text-slate-600">
        List button label
        <input
          value={buttonLabel}
          maxLength={20}
          onChange={(e) => patch({ buttonLabel: e.target.value })}
          className={fieldInput}
        />
      </label>
      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
        Rows (max 10)
      </div>
      {rows.map((r, i) => (
        <div key={i} className="space-y-1 rounded-md border border-slate-200 p-2">
          <div className="flex items-center gap-1">
            <input
              value={typeof r.title === "string" ? r.title : ""}
              maxLength={24}
              placeholder={`Row ${i + 1} title`}
              onChange={(e) => setRow(i, { title: e.target.value })}
              className={fieldInput}
            />
            <button
              type="button"
              onClick={() => patch({ rows: rows.filter((_, idx) => idx !== i) })}
              className="rounded p-1 text-red-500 hover:bg-red-50"
              title="Remove"
            >
              ✕
            </button>
          </div>
          <input
            value={typeof r.description === "string" ? r.description : ""}
            maxLength={72}
            placeholder="Description (optional)"
            onChange={(e) => setRow(i, { description: e.target.value })}
            className={fieldInput}
          />
        </div>
      ))}
      {rows.length < 10 && (
        <button
          type="button"
          onClick={() => patch({ rows: [...rows, { id: `row_${rows.length + 1}`, title: "" }] })}
          className="rounded-md border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50"
        >
          + Add row
        </button>
      )}
    </div>
  );
}

function PaymentForm({
  config,
  patch,
}: {
  config: Record<string, unknown>;
  patch: (p: Record<string, unknown>) => void;
}) {
  const str = (k: string, d = "") => (typeof config[k] === "string" ? (config[k] as string) : d);
  const items = Array.isArray(config.items)
    ? (config.items as Array<{ name?: string; amount?: number; quantity?: number }>)
    : [];
  const setItem = (i: number, p: Record<string, unknown>) =>
    patch({ items: items.map((x, idx) => (idx === i ? { ...x, ...p } : x)) });
  const total = items.reduce(
    (s, it) => s + (Number(it.amount) || 0) * (Number(it.quantity) || 1),
    0,
  );
  return (
    <div className="space-y-2">
      <label className="block text-xs font-medium text-slate-600">
        Body text
        <textarea
          rows={2}
          value={str("body")}
          onChange={(e) => patch({ body: e.target.value })}
          className={fieldInput}
        />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="block text-xs font-medium text-slate-600">
          Currency
          <input
            value={str("currency", "INR")}
            onChange={(e) => patch({ currency: e.target.value })}
            className={fieldInput}
          />
        </label>
        <label className="block text-xs font-medium text-slate-600">
          Reference ID
          <input
            value={str("referenceId")}
            onChange={(e) => patch({ referenceId: e.target.value })}
            placeholder="auto"
            className={fieldInput}
          />
        </label>
      </div>
      <label className="block text-xs font-medium text-slate-600">
        Payment configuration (Business Manager)
        <input
          value={str("paymentConfiguration")}
          onChange={(e) => patch({ paymentConfiguration: e.target.value })}
          placeholder="my-payment-config"
          className={fieldInput}
        />
      </label>
      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
        Items (total {total})
      </div>
      {items.map((it, i) => (
        <div key={i} className="flex items-center gap-1">
          <input
            value={typeof it.name === "string" ? it.name : ""}
            placeholder={`Item ${i + 1}`}
            onChange={(e) => setItem(i, { name: e.target.value })}
            className={fieldInput}
          />
          <input
            type="number"
            min={0}
            step="0.01"
            value={Number(it.amount) || 0}
            onChange={(e) => setItem(i, { amount: Number(e.target.value) })}
            title="Unit amount"
            className="w-20 rounded-md border border-slate-300 px-2 py-1.5 text-xs"
          />
          <input
            type="number"
            min={1}
            value={Number(it.quantity) || 1}
            onChange={(e) => setItem(i, { quantity: Number(e.target.value) })}
            title="Quantity"
            className="w-14 rounded-md border border-slate-300 px-2 py-1.5 text-xs"
          />
          <button
            type="button"
            onClick={() => patch({ items: items.filter((_, idx) => idx !== i) })}
            className="rounded p-1 text-red-500 hover:bg-red-50"
            title="Remove"
          >
            ✕
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => patch({ items: [...items, { name: "", amount: 0, quantity: 1 }] })}
        className="rounded-md border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50"
      >
        + Add item
      </button>
      <p className="text-[10px] text-slate-400">
        Requires a payments-enabled WABA and a configured payment.
      </p>
    </div>
  );
}
