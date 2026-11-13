"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BarChart3, ClipboardPaste, Copy, FlaskConical, LayoutGrid, ListChecks, Redo2, Save, Search, Undo2 } from "lucide-react";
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
  useUpdateNodeInternals,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { api } from "../lib/api";
import { removeNodeRoutingReferences, switchBranchHandle, switchNextHandle, syncNodeRoutingFromEdges } from "../lib/flowRouting";
import { checkFlow, tidyLayout, type FlowProblem } from "../lib/flowTools";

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

export interface FlowDefinition {
  nodes: NexaNode[];
  edges: NexaEdge[];
}

export interface FlowPreview {
  status: "COMPLETED" | "PAUSED" | "FAILED";
  steps: Array<{ nodeId: string; label: string; detail?: string }>;
  error?: string;
  awaitingReply?: { nodeId: string; buttons: { id: string; title: string }[] };
}

export type PreviewReply = { nodeId: string } & (
  | { kind: "button"; buttonId: string }
  | { kind: "text"; text: string }
);

interface NodeTypeMeta {
  type: string;
  label: string;
  /** Palette group from the API (Messages, Logic, Data, Team, Sales, AI, Commerce, Other). */
  category?: string;
}

const PALETTE_GROUP_ORDER = ["Messages", "Logic", "Data", "Team", "Sales", "AI", "Commerce", "Other"];

interface FlowEditorProps {
  initialNodes: NexaNode[];
  initialEdges: NexaEdge[];
  nodeTypes: NodeTypeMeta[];
  onSave: (nodes: NexaNode[], edges: NexaEdge[]) => Promise<void>;
  onTest: (triggerText: string, definition: FlowDefinition, replies?: PreviewReply[]) => Promise<FlowPreview>;
  publishAction?: (dirty: boolean, getDefinition: () => FlowDefinition) => ReactNode;
  /** Per-step session counts from the analytics API, shown when Stats is on. */
  stepStats?: Record<string, { reached: number; stopped: number }>;
}

interface EditorSnapshot {
  nexa: NexaNode[];
  nodes: RFNode[];
  edges: RFEdge[];
}

function snapshotKey(snap: EditorSnapshot): string {
  return JSON.stringify([
    snap.nexa.map((n) => {
      const config = { ...n.config };
      delete config._editor;
      return [n.id, n.type, n.isEntry ?? false, config, n.next ?? null, n.branches ?? null];
    }),
    snap.nodes.map((n) => [n.id, Math.round(n.position.x), Math.round(n.position.y)]),
    snap.edges.map((e) => [e.source, e.target, e.sourceHandle ?? null]),
  ]);
}

const HISTORY_LIMIT = 50;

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
  AUDIO: "bg-sky-700 text-white",
  STICKER: "bg-pink-500 text-white",
  LOCATION: "bg-lime-700 text-white",
  CONTACT_CARD: "bg-blue-500 text-white",
  GO_TO_STEP: "bg-slate-500 text-white",
  AB_SPLIT: "bg-orange-500 text-white",
  RANDOMIZER: "bg-orange-700 text-white",
  BUSINESS_HOURS_CHECK: "bg-amber-500 text-white",
  SET_VARIABLE: "bg-stone-500 text-white",
  SAVE_WHATSAPP_NUMBER: "bg-stone-500 text-white",
  SHEETS_ADD_ROW: "bg-green-700 text-white",
  REMOVE_TAG: "bg-pink-700 text-white",
  UPDATE_CONTACT: "bg-teal-500 text-white",
  ASSIGN: "bg-cyan-500 text-white",
  ADD_NOTE: "bg-yellow-700 text-white",
  NOTIFY_AGENT: "bg-red-500 text-white",
  SET_CHAT_STATUS: "bg-slate-500 text-white",
  MOVE_DEAL_STAGE: "bg-teal-700 text-white",
  ASK_QUESTION: "bg-indigo-500 text-white",
  ASK_LOCATION: "bg-lime-600 text-white",
  BOOK_APPOINTMENT: "bg-emerald-700 text-white",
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

interface BranchOutput { key: string; label: string }

function isReplyBranchNode(node: NexaNode) {
  return node.type === "BUTTONS" && node.config.waitForButtonReply === true;
}

function configuredButtons(config: NexaNode["config"]): { id?: string; title?: string }[] {
  return Array.isArray(config.buttons) ? config.buttons.filter((button) => button && typeof button === "object") : [];
}

function weightedPaths(config: NexaNode["config"]): { id: string; label?: string; weight?: number }[] {
  return Array.isArray(config.paths)
    ? config.paths.filter((path): path is { id: string; label?: string; weight?: number } =>
        Boolean(path) && typeof path === "object" && typeof (path as { id?: unknown }).id === "string" && Boolean((path as { id: string }).id))
    : [];
}

/** Steps with named outputs: reply buttons, A/B and random splits, business-hours check. */
function replyOutputs(node: NexaNode): BranchOutput[] | undefined {
  if (node.type === "BOOK_APPOINTMENT") {
    return [
      { key: "booked", label: "Booked" },
      { key: "no_time", label: "No free time" },
      { key: "gave_up", label: "Gave up" },
      ...(Number(node.config.timeoutMinutes ?? 60) > 0 ? [{ key: "timeout", label: "No reply" }] : []),
    ];
  }
  if (node.type === "ASK_QUESTION" || node.type === "ASK_LOCATION") {
    return [
      { key: "answered", label: "Answered" },
      { key: "gave_up", label: "Gave up" },
      ...(Number(node.config.timeoutSeconds) > 0 ? [{ key: "timeout", label: "No reply" }] : []),
    ];
  }
  if (node.type === "WEBHOOK" && node.config.useErrorPath === true) {
    return [{ key: "success", label: "Success" }, { key: "error", label: "Error" }];
  }
  if (node.type === "BUSINESS_HOURS_CHECK") return [{ key: "open", label: "Open" }, { key: "closed", label: "Closed" }];
  if (node.type === "SHEETS_ADD_ROW") return [{ key: "success", label: "Added" }, { key: "error", label: "Failed" }];
  if (node.type === "AB_SPLIT" || node.type === "RANDOMIZER") {
    return weightedPaths(node.config).slice(0, 10).map((path, index) => ({
      key: `path:${path.id}`,
      label: `${path.label?.trim() || `Path ${index + 1}`}${typeof path.weight === "number" ? ` · ${path.weight}` : ""}`,
    }));
  }
  if (!isReplyBranchNode(node)) return;
  return [
    ...configuredButtons(node.config).slice(0, 3).flatMap((button, index) => typeof button.id === "string" && button.id
      ? [{ key: `button:${button.id}`, label: typeof button.title === "string" && button.title.trim() ? button.title : `Button ${index + 1}` }]
      : []),
    { key: "typed", label: "Typed reply" },
  ];
}

function branchOutputs(node: NexaNode): BranchOutput[] | undefined {
  if (node.type !== "SWITCH") return replyOutputs(node);
  return [
    ...Object.keys(node.branches ?? {}).filter((key) => key !== "default")
      .map((key) => ({ key: switchBranchHandle(key), label: key || "Empty value" })),
    { key: switchBranchHandle("default"), label: "Default" },
    ...(node.next ? [{ key: switchNextHandle, label: "Legacy next step" }] : []),
  ];
}

function NexaNodeCard({
  id,
  data,
  selected,
}: {
  id: string;
  data: { label: string; type: string; isEntry?: boolean; subtitle?: string; outputs?: BranchOutput[]; stats?: { reached: number; stopped: number } };
  selected: boolean;
}) {
  const updateNodeInternals = useUpdateNodeInternals();
  const outputs = data.outputs;
  useEffect(() => {
    updateNodeInternals(id);
  }, [id, outputs, updateNodeInternals]);

  return (
    <div
      className={`min-w-[180px] rounded-[14px] border-2 shadow-sm transition-colors ${
        selected ? "border-[#0b8560]" : "border-[#d8dfdc]"
      } ${data.isEntry ? "bg-[#edf8f2]" : "bg-white"
      }`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!h-3 !w-3 !bg-[#879e94]"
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
        {data.stats && (
          <div className="mt-1 flex gap-1 text-[10px]" aria-label={`${data.stats.reached} sessions reached this step, ${data.stats.stopped} stopped here`}>
            <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-semibold text-emerald-800">{data.stats.reached} reached</span>
            {data.stats.stopped > 0 && <span className="rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-800">{data.stats.stopped} stopped</span>}
          </div>
        )}
        {data.subtitle && (
          <div className="mt-1 line-clamp-2 text-slate-500">{data.subtitle}</div>
        )}
      </div>
      {outputs ? (
        <div className="border-t border-slate-100 px-3 py-1 text-right text-xs text-slate-700">
          {outputs.map((output) => (
            <div key={output.key} className="relative py-1 pr-2">
              {output.label}
              <Handle type="source" id={output.key} position={Position.Right}
                aria-label={`Connect ${output.label}`} className="!-right-3 !h-3 !w-3 !bg-[#0b8560]" />
            </div>
          ))}
        </div>
      ) : (
        <Handle
          type="source"
          position={Position.Right}
          isConnectable={data.type !== "END" && data.type !== "LINK_BOT"}
          className="!h-3 !w-3 !bg-[#0b8560]"
        />
      )}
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

function canSetNext(node: NexaNode) {
  return node.type !== "END" && node.type !== "LINK_BOT" && node.type !== "SWITCH" && node.type !== "GO_TO_STEP" &&
    !replyOutputs(node) &&
    !(node.branches && Object.keys(node.branches).length > 0) &&
    !(node.type === "CONDITION" && node.config.default !== undefined);
}

function placeNode(origin: EditorPosition, nodes: RFNode[]): EditorPosition {
  const position = { ...origin };
  while (nodes.some((node) => Math.abs(position.x - node.position.x) < 200 && Math.abs(position.y - node.position.y) < 120)) {
    position.y += 120;
  }
  return position;
}

function connectNext(edges: RFEdge[], source: string, target: string, output: string | null = null) {
  const previous = edges.filter((edge) => edge.source !== source || (edge.sourceHandle ?? null) !== output);
  return target ? addEdge({
    source,
    target,
    sourceHandle: output,
    targetHandle: null,
    markerEnd: { type: MarkerType.ArrowClosed },
  }, previous) : previous;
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
  if ((node.type === "AUDIO" || node.type === "STICKER") && typeof c.mediaUrl === "string" && c.mediaUrl) {
    return c.mediaUrl.length > 50 ? `${c.mediaUrl.slice(0, 50)}…` : c.mediaUrl;
  }
  if (node.type === "LOCATION") return typeof c.name === "string" && c.name ? c.name : "Map pin";
  if (node.type === "CONTACT_CARD") return `${Array.isArray(c.contacts) ? c.contacts.length : 0} contact(s)`;
  if (node.type === "GO_TO_STEP") return typeof c.targetNodeId === "string" && c.targetNodeId ? `→ ${c.targetNodeId}` : "choose a step";
  if (node.type === "SET_VARIABLE" && typeof c.name === "string") return `{{${c.name}}}`;
  if (node.type === "REMOVE_TAG" && typeof c.tag === "string") return `remove: ${c.tag}`;
  if (node.type === "ADD_NOTE" && typeof c.text === "string") return c.text.length > 50 ? `${c.text.slice(0, 50)}…` : c.text;
  if ((node.type === "ASK_QUESTION" || node.type === "ASK_LOCATION") && typeof c.saveAs === "string" && c.saveAs) {
    return `→ {{${c.saveAs}}}${node.type === "ASK_QUESTION" && typeof c.answerType === "string" ? ` · ${c.answerType}` : ""}`;
  }
  if (node.type === "BOOK_APPOINTMENT") return `next ${Number(c.days ?? 7)} days · holds, then confirms`;
  if (node.type === "SET_CHAT_STATUS") return c.status === "done" ? "Mark done" : "Mark open";
  if (node.type === "MOVE_DEAL_STAGE" && typeof c.status === "string") return `→ ${c.status}`;
  if (node.type === "ASSIGN") return c.mode === "team" ? "Team round-robin" : c.mode === "agent" ? "Specific agent" : "Next available agent";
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
      outputs: branchOutputs(n),
    },
  }));
}

function toRFEdges(nexaEdges: NexaEdge[], nexaNodes: NexaNode[]): RFEdge[] {
  const branchNodes = new Set(nexaNodes.filter((node) => node.type === "SWITCH" || replyOutputs(node)).map(({ id }) => id));
  const explicit = nexaEdges.filter((edge) => !branchNodes.has(edge.from)).map((e, idx) => ({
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
    if (n.type === "SWITCH") {
      const routes = [
        ...Object.entries(n.branches ?? {}).map(([key, target]) => [switchBranchHandle(key), target]),
        ...(n.next ? [[switchNextHandle, n.next]] : []),
      ];
      for (const [handle, target] of routes) {
        implicit.push({
          id: `branch_${n.id}_${handle}`,
          source: n.id,
          sourceHandle: handle,
          target,
          markerEnd: { type: MarkerType.ArrowClosed },
        });
      }
      continue;
    }
    if (replyOutputs(n)) {
      for (const output of replyOutputs(n) ?? []) {
        const target = n.branches?.[output.key];
        if (target) implicit.push({
          id: `branch_${n.id}_${output.key}`,
          source: n.id,
          sourceHandle: output.key,
          target,
          markerEnd: { type: MarkerType.ArrowClosed },
        });
      }
      continue;
    }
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
    const k = JSON.stringify([e.source, "sourceHandle" in e ? e.sourceHandle : null, e.target]);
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
    cleanConfig._editor = { ...(baseConfig._editor as object | undefined), position: rn.position };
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
    label: e.sourceHandle ?? (typeof e.label === "string" ? e.label : undefined),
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
  onTest,
  publishAction,
  stepStats,
}: FlowEditorProps) {
  const [nexaNodes, setNexaNodes] = useState<NexaNode[]>(initialNodes);
  const [rfNodes, setRfNodes] = useState<RFNode[]>(() => toRFNodes(initialNodes));
  const [rfEdges, setRfEdges] = useState<RFEdge[]>(() =>
    toRFEdges(initialEdges, initialNodes),
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [paletteQuery, setPaletteQuery] = useState("");
  const [stepQuery, setStepQuery] = useState("");
  const [addingAfterId, setAddingAfterId] = useState<string | null>(null);
  const [configDraft, setConfigDraft] = useState("{}");
  const [configValid, setConfigValid] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [sampleMessage, setSampleMessage] = useState("");
  const [previewing, setPreviewing] = useState(false);
  const [preview, setPreview] = useState<FlowPreview | null>(null);
  const [previewTextReply, setPreviewTextReply] = useState("");
  const previewSession = useRef<{ triggerText: string; definition: FlowDefinition; replies: PreviewReply[] } | null>(null);
  const [dirty, setDirty] = useState(false);
  const revision = useRef(0);
  const savingRef = useRef(false);
  const canvasRef = useRef<HTMLDivElement>(null);
  const paletteSearchRef = useRef<HTMLInputElement>(null);
  const findStepDialogRef = useRef<HTMLDialogElement>(null);
  const findStepInputRef = useRef<HTMLInputElement>(null);
  const previewDialogRef = useRef<HTMLDialogElement>(null);
  const [agentOptions, setAgentOptions] = useState<AiAgentOption[]>([]);
  const [agentLoadError, setAgentLoadError] = useState<string | null>(null);
  const [flowOptions, setFlowOptions] = useState<Array<{ id: string; name: string }>>([]);
  const nodeCounter = useRef(initialNodes.length);
  const [rfInstance, setRfInstance] = useState<ReactFlowInstance | null>(null);
  const history = useRef<{ list: EditorSnapshot[]; index: number }>({ list: [], index: -1 });
  const restoringHistory = useRef(false);
  const [historyVersion, setHistoryVersion] = useState(0);
  const clipboard = useRef<NexaNode | null>(null);
  const [hasClipboard, setHasClipboard] = useState(false);
  const [problems, setProblems] = useState<FlowProblem[] | null>(null);
  const checkDialogRef = useRef<HTMLDialogElement>(null);
  const [showStats, setShowStats] = useState(false);

  const selectedNode = useMemo(
    () => nexaNodes.find((n) => n.id === selectedId) ?? null,
    [nexaNodes, selectedId],
  );
  const selectedNextId = selectedNode ? rfEdges.find((edge) => edge.source === selectedNode.id)?.target ?? "" : "";
  const query = paletteQuery.trim().toLowerCase();
  const visibleNodeTypes = availableNodeTypes.filter((node) => `${node.label} ${node.type}`.toLowerCase().includes(query));
  const matchingSteps = useMemo(() => {
    const search = stepQuery.trim().toLowerCase();
    const actionLabels = new Map(availableNodeTypes.map(({ type, label }) => [type, label]));
    return nexaNodes.map((node) => ({
      node,
      label: actionLabels.get(node.type) ?? node.type,
      subtitle: makeSubtitle(node),
    })).filter(({ node, label, subtitle }) => [node.id, node.type, label, subtitle, node.config.text, node.config.body]
      .some((value) => typeof value === "string" && value.toLowerCase().includes(search)));
  }, [availableNodeTypes, nexaNodes, stepQuery]);
  const markDirty = useCallback(() => {
    revision.current += 1;
    setDirty(true);
  }, []);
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
    if (selectedNode.type === "SWITCH") delete cleanConfig.branches;
    setConfigDraft(JSON.stringify(cleanConfig, null, 2));
    setConfigValid(true);
  }, [selectedId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Undo/redo: record a snapshot shortly after the graph settles (drags included).
  useEffect(() => {
    if (restoringHistory.current) {
      restoringHistory.current = false;
      return;
    }
    const timer = setTimeout(() => {
      const snap: EditorSnapshot = {
        nexa: nexaNodes,
        nodes: rfNodes.map((node) => ({ ...node, selected: false, dragging: false })),
        edges: rfEdges.map((edge) => ({ ...edge, selected: false })),
      };
      const h = history.current;
      const current = h.list[h.index];
      if (current && snapshotKey(current) === snapshotKey(snap)) return;
      h.list = [...h.list.slice(0, h.index + 1), snap].slice(-HISTORY_LIMIT);
      h.index = h.list.length - 1;
      setHistoryVersion((v) => v + 1);
    }, 350);
    return () => clearTimeout(timer);
  }, [nexaNodes, rfNodes, rfEdges]);

  const canUndo = historyVersion >= 0 && history.current.index > 0;
  const canRedo = historyVersion >= 0 && history.current.index < history.current.list.length - 1;

  const applySnapshot = useCallback((snap: EditorSnapshot) => {
    restoringHistory.current = true;
    setNexaNodes(snap.nexa);
    setRfNodes(snap.nodes);
    setRfEdges(snap.edges);
    setSelectedId(null);
    setAddingAfterId(null);
    setHistoryVersion((v) => v + 1);
    markDirty();
  }, [markDirty]);

  const undo = useCallback(() => {
    const h = history.current;
    if (h.index <= 0) return;
    h.index -= 1;
    applySnapshot(h.list[h.index]);
  }, [applySnapshot]);

  const redo = useCallback(() => {
    const h = history.current;
    if (h.index >= h.list.length - 1) return;
    h.index += 1;
    applySnapshot(h.list[h.index]);
  }, [applySnapshot]);

  const copySelected = useCallback(() => {
    const node = nexaNodes.find((n) => n.id === selectedId);
    if (!node || node.type === "START") return;
    clipboard.current = JSON.parse(JSON.stringify(node)) as NexaNode;
    setHasClipboard(true);
  }, [nexaNodes, selectedId]);

  const pasteClipboard = useCallback(() => {
    const source = clipboard.current;
    if (!source || !availableNodeTypes.some((t) => t.type === source.type)) return;
    nodeCounter.current += 1;
    const newId = `n_${nodeCounter.current}_${Date.now().toString(36)}`;
    const original = rfNodes.find((n) => n.id === source.id);
    const position = placeNode(original ? { x: original.position.x + 40, y: original.position.y + 40 } : { x: 120, y: 120 }, rfNodes);
    const config = JSON.parse(JSON.stringify(source.config)) as Record<string, unknown>;
    config._editor = { position };
    // A pasted step starts unconnected; outputs are wired again by the user.
    const copy: NexaNode = { id: newId, type: source.type, config };
    setNexaNodes((p) => [...p, copy]);
    setRfNodes((p) => [
      ...p.map((node) => (node.selected ? { ...node, selected: false } : node)),
      { id: newId, type: "nexa", position, selected: true,
        data: { label: newId, type: copy.type, subtitle: makeSubtitle(copy), outputs: branchOutputs(copy) } },
    ]);
    setSelectedId(newId);
    markDirty();
  }, [availableNodeTypes, markDirty, rfNodes]);

  const tidyUp = useCallback(() => {
    const positions = tidyLayout(nexaNodes, fromRFEdges(rfEdges));
    setRfNodes((nodes) => nodes.map((node) => (positions[node.id] ? { ...node, position: positions[node.id] } : node)));
    markDirty();
    setTimeout(() => void rfInstance?.fitView({ duration: 200 }), 50);
  }, [markDirty, nexaNodes, rfEdges, rfInstance]);

  const runCheck = useCallback(() => {
    const definitionNodes = syncNodeRoutingFromEdges(fromRFNodes(rfNodes, nexaNodes), fromRFEdges(rfEdges));
    setProblems(checkFlow(definitionNodes, fromRFEdges(rfEdges)));
    checkDialogRef.current?.showModal();
  }, [nexaNodes, rfEdges, rfNodes]);

  // Keyboard shortcuts on the canvas: Ctrl/Cmd+Z, Shift+Ctrl/Cmd+Z (or Ctrl+Y), Ctrl/Cmd+C, Ctrl/Cmd+V.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.closest("input, textarea, select, [contenteditable=true]") || target.closest("dialog"))) return;
      if (!canvasRef.current?.contains(target) && target !== document.body) return;
      const mod = event.metaKey || event.ctrlKey;
      if (!mod) return;
      const key = event.key.toLowerCase();
      if (key === "z" && !event.shiftKey) { event.preventDefault(); undo(); }
      else if ((key === "z" && event.shiftKey) || key === "y") { event.preventDefault(); redo(); }
      else if (key === "c") { copySelected(); }
      else if (key === "v") { event.preventDefault(); pasteClipboard(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [copySelected, pasteClipboard, redo, undo]);

  // Show per-step session counts on the cards while Stats is on.
  useEffect(() => {
    setRfNodes((nodes) => nodes.map((node) => {
      const stats = showStats ? stepStats?.[node.id] ?? { reached: 0, stopped: 0 } : undefined;
      const current = (node.data as { stats?: unknown }).stats;
      if (JSON.stringify(current) === JSON.stringify(stats)) return node;
      return { ...node, data: { ...node.data, stats } };
    }));
  }, [showStats, stepStats]);

  const onNodesChange = useCallback((changes: NodeChange[]) => {
    setRfNodes((nodes) => applyNodeChanges(changes, nodes));
    const removed = new Set(changes.flatMap((change) => change.type === "remove" ? [change.id] : []));
    if (removed.size > 0) {
      const remaining = removeNodeRoutingReferences(nexaNodes, removed);
      setNexaNodes(remaining);
      const switches = new Map(remaining.filter((node) => node.type === "SWITCH").map((node) => [node.id, node]));
      setRfNodes((nodes) => nodes.map((node) => {
        const switchNode = switches.get(node.id);
        return switchNode ? { ...node, data: { ...node.data, outputs: branchOutputs(switchNode) } } : node;
      }));
      setRfEdges((edges) => edges.filter((edge) => !removed.has(edge.source) && !removed.has(edge.target)));
      setSelectedId((id) => id && removed.has(id) ? null : id);
      setAddingAfterId((id) => id && removed.has(id) ? null : id);
    }
    if (removed.size > 0 || changes.some((change) => change.type === "position")) markDirty();
  }, [markDirty, nexaNodes]);

  const onEdgesChange = useCallback((changes: EdgeChange[]) => {
    setRfEdges((edges) => applyEdgeChanges(changes, edges));
    if (changes.some((change) => change.type === "remove")) markDirty();
  }, [markDirty]);

  const isValidConnection = useCallback((connection: Connection | RFEdge) => {
    const source = nexaNodes.find((node) => node.id === connection.source);
    if (!source || connection.source === connection.target) return false;
    const outputs = branchOutputs(source);
    return outputs ? outputs.some(({ key }) => key === connection.sourceHandle) : canSetNext(source);
  }, [nexaNodes]);

  const onConnect = useCallback(({ source, target, sourceHandle }: Connection) => {
    setRfEdges((edges) => connectNext(edges, source, target, sourceHandle));
    setAddingAfterId(null);
    markDirty();
  }, [markDirty]);

  const addNodeOfType = useCallback(
    (type: string, dropPosition?: EditorPosition) => {
      if (!availableNodeTypes.some((node) => node.type === type)) return;
      nodeCounter.current += 1;
      const newId = `n_${nodeCounter.current}_${Date.now().toString(36)}`;
      const extraDefaults: Record<string, Record<string, unknown>> = {
        AUDIO: { mediaUrl: "" },
        STICKER: { mediaUrl: "" },
        LOCATION: { latitude: "", longitude: "", name: "", address: "" },
        CONTACT_CARD: { contacts: [{ name: "", phone: "" }] },
        GO_TO_STEP: { targetNodeId: "" },
        AB_SPLIT: { paths: [{ id: "a", label: "A", weight: 50 }, { id: "b", label: "B", weight: 50 }] },
        RANDOMIZER: { paths: [{ id: "a", label: "Path 1", weight: 1 }, { id: "b", label: "Path 2", weight: 1 }] },
        BUSINESS_HOURS_CHECK: {},
        SET_VARIABLE: { name: "", value: "", saveToContact: false },
        SAVE_WHATSAPP_NUMBER: { name: "whatsapp_number", saveToContact: false },
        SHEETS_ADD_ROW: { integrationId: "", tab: "", values: ["{{whatsapp_number}}", ""] },
        REMOVE_TAG: { tag: "" },
        UPDATE_CONTACT: { name: "", email: "", fields: {} },
        ASSIGN: { mode: "next_available" },
        ADD_NOTE: { text: "" },
        NOTIFY_AGENT: { title: "", body: "" },
        SET_CHAT_STATUS: { status: "done" },
        MOVE_DEAL_STAGE: { status: "QUALIFIED" },
        ASK_QUESTION: { question: "", answerType: "text", saveAs: "answer", retries: 2, retryMessage: "", timeoutSeconds: 0 },
        ASK_LOCATION: { question: "Please share your location.", saveAs: "location", retries: 1, retryMessage: "", timeoutSeconds: 0 },
        BOOK_APPOINTMENT: { question: "Choose a time that suits you.", serviceId: "", days: 7, timeoutMinutes: 60 },
      };
      const defaultConfig: Record<string, unknown> = extraDefaults[type] ? { ...extraDefaults[type] } :
        type === "MESSAGE"
          ? { text: "Hello!" }
          : type === "IMAGE" || type === "VIDEO"
            ? { mediaUrl: "", caption: "" }
            : type === "DOCUMENT"
              ? { mediaUrl: "", caption: "", filename: "" }
              : type === "BUTTONS"
                ? { body: "", buttons: [{ id: "btn_1", title: "" }], waitForButtonReply: true }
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
                                        ? { field: "triggerText" }
                                        : type === "FILTER"
                                          ? { requireTag: "" }
                                          : type === "SEND_FORM"
                                            ? { formId: "", body: "", ctaLabel: "Fill form", waitForSubmission: false }
                                            : {};
      const source = nexaNodes.find((node) => node.id === addingAfterId);
      const attachAfter = source && canSetNext(source) && !rfEdges.some((edge) => edge.source === source.id)
        ? rfNodes.find((node) => node.id === source.id)
        : undefined;
      const bounds = canvasRef.current?.getBoundingClientRect();
      const center = bounds && rfInstance?.screenToFlowPosition({
        x: bounds.left + bounds.width / 2,
        y: bounds.top + bounds.height / 2,
      });
      const position = dropPosition ?? placeNode(attachAfter
        ? { x: attachAfter.position.x, y: attachAfter.position.y + (attachAfter.measured?.height ?? 80) + 48 }
        : center ? { x: center.x - 90, y: center.y - 32 } : { x: 80, y: 80 },
        rfNodes,
      );
      const newNode: NexaNode = {
        id: newId,
        type,
        config: { ...defaultConfig, _editor: { position } },
        isEntry: type === "START" && !nexaNodes.some((n) => n.isEntry || n.type === "START"),
      };
      setNexaNodes((p) => [...p, newNode]);
      setRfNodes((p) => [
        ...p.map((node) => node.selected ? { ...node, selected: false } : node),
        {
          id: newId,
          type: "nexa",
          position,
          selected: true,
          data: {
            label: newId,
            type,
            isEntry: newNode.isEntry,
            subtitle: makeSubtitle(newNode),
            outputs: branchOutputs(newNode),
          },
        },
      ]);
      if (attachAfter) {
        setRfEdges((edges) => connectNext(edges, attachAfter.id, newId));
      }
      setAddingAfterId(null);
      setSelectedId(newId);
      markDirty();
      if (!dropPosition) {
        void rfInstance?.setCenter(
          position.x + 90,
          attachAfter ? (position.y + attachAfter.position.y) / 2 + 40 : position.y + 32,
          { zoom: rfInstance.getZoom(), duration: 150 },
        );
      }
    },
    [addingAfterId, availableNodeTypes, markDirty, nexaNodes, rfEdges, rfInstance, rfNodes],
  );

  const onNodeClick = useCallback((_: unknown, node: RFNode) => {
    setAddingAfterId(null);
    setSelectedId(node.id);
  }, []);

  function parseConfigObject(raw: string): Record<string, unknown> | null {
    try {
      const value: unknown = JSON.parse(raw);
      return value !== null && typeof value === "object" && !Array.isArray(value)
        ? value as Record<string, unknown>
        : null;
    } catch {
      return null;
    }
  }

  function applyConfig() {
    if (!selectedNode) return;
    const parsed = parseConfigObject(configDraft);
    if (!parsed) {
      setConfigValid(false);
      return;
    }
    updateSelectedConfig(parsed);
  }

  function patchSelectedConfig(patch: Record<string, unknown>) {
    if (!selectedNode) return;
    updateSelectedConfig({ ...selectedNode.config, ...patch });
  }

  function updateSelectedConfig(config: Record<string, unknown>) {
    if (!selectedNode) return;
    const nextCleanConfig = { ...config };
    delete nextCleanConfig._editor;
    if (selectedNode.type === "SWITCH") delete nextCleanConfig.branches;
    const nextNode = {
      ...selectedNode,
      config: { ...nextCleanConfig, _editor: selectedNode.config._editor },
    };
    const outputs = replyOutputs(nextNode);
    if (["BUTTONS", "AB_SPLIT", "RANDOMIZER", "ASK_QUESTION", "ASK_LOCATION", "WEBHOOK", "BOOK_APPOINTMENT"].includes(selectedNode.type)) {
      setRfEdges((edges) => edges.filter((edge) => edge.source !== nextNode.id ||
        (outputs ? outputs.some(({ key }) => key === edge.sourceHandle) : !edge.sourceHandle)));
      if (!outputs && (isReplyBranchNode(selectedNode) || selectedNode.type === "WEBHOOK")) delete nextNode.branches;
    }
    updateNode(nextNode);
    setConfigDraft(JSON.stringify(nextCleanConfig, null, 2));
    setConfigValid(true);
  }

  function updateNode(nextNode: NexaNode) {
    setNexaNodes((prev) =>
      prev.map((n) => (n.id === nextNode.id ? nextNode : n)),
    );
    setRfNodes((prev) =>
      prev.map((rn) =>
        rn.id === nextNode.id
          ? {
              ...rn,
              data: {
                ...(rn.data as object),
                subtitle: makeSubtitle(nextNode),
                outputs: branchOutputs(nextNode),
              },
            }
          : rn,
      ),
    );
    markDirty();
  }

  function deleteSelectedNode() {
    if (!selectedNode) return;
    if (!confirm(`Delete node "${selectedNode.id}"?`)) return;
    onNodesChange([{ id: selectedNode.id, type: "remove" }]);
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
    markDirty();
  }

  function getDefinition(): FlowDefinition {
    const edges = fromRFEdges(rfEdges);
    const nodes = syncNodeRoutingFromEdges(fromRFNodes(rfNodes, nexaNodes), edges).map((node) => {
      const outputs = replyOutputs(node);
      if (!outputs) return node;
      const branches = Object.fromEntries(edges
        .filter((edge) => edge.from === node.id && outputs.some(({ key }) => key === edge.label))
        .map((edge) => [edge.label, edge.to]));
      return { ...node, next: undefined, branches };
    });
    return { nodes, edges };
  }

  function focusCanvasStep(id: string) {
    setAddingAfterId(null);
    setSelectedId(id);
    setRfNodes((nodes) => nodes.map((node) => node.selected === (node.id === id) ? node : { ...node, selected: node.id === id }));
    setRfEdges((edges) => edges.map((edge) => edge.selected ? { ...edge, selected: false } : edge));
    findStepDialogRef.current?.close();
    void rfInstance?.fitView({ nodes: [{ id }], maxZoom: 1 });
  }

  async function handleSave() {
    if (savingRef.current) return;
    savingRef.current = true;
    const savedRevision = revision.current;
    setSaving(true);
    setSaveError(null);
    try {
      const { nodes, edges } = getDefinition();
      await onSave(nodes, edges);
      if (revision.current === savedRevision) setDirty(false);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : "Save failed");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  async function handleTest(reply?: PreviewReply) {
    if (previewing) return;
    const session = reply ? previewSession.current : { triggerText: sampleMessage, definition: getDefinition(), replies: [] };
    if (!session) return;
    const replies = reply ? [...session.replies, reply] : session.replies;
    setPreviewing(true);
    if (!reply) setPreview(null);
    try {
      setPreview(await onTest(session.triggerText, session.definition, replies.length ? replies : undefined));
      previewSession.current = { ...session, replies };
      setPreviewTextReply("");
    } catch (error) {
      setPreview({ status: "FAILED", steps: [], error: error instanceof Error ? error.message : "Could not preview this chatbot." });
    } finally {
      setPreviewing(false);
    }
  }

  return (
    <div className="grid gap-3 xl:h-[calc(100vh-180px)] xl:grid-cols-[11rem_minmax(0,1fr)_18rem]">
      {/* Left palette */}
      <div aria-label="Bot actions" className="max-h-56 space-y-3 overflow-y-auto rounded-[14px] border border-[#e3e8e6] bg-white p-3 xl:max-h-none">
        <div>
          <h2 className="mb-2 text-sm font-semibold text-slate-900">Bot actions</h2>
          {addingAfterId && (
            <div className="mb-2 rounded-md bg-emerald-50 p-2 text-xs text-emerald-800">
              <p>Choose an action to connect after the selected step.</p>
              <button type="button" onClick={() => setAddingAfterId(null)} className="mt-1 font-semibold underline">Cancel connected add</button>
            </div>
          )}
          <input
            ref={paletteSearchRef}
            type="search"
            aria-label="Search bot actions"
            placeholder="Find an action"
            value={paletteQuery}
            onChange={(event) => setPaletteQuery(event.target.value)}
            className="nx-workspace-field mb-2 w-full"
          />
          <div className="space-y-1">
            {PALETTE_GROUP_ORDER.flatMap((group) => {
              const inGroup = visibleNodeTypes.filter((nt) => (nt.category ?? "Other") === group ||
                (group === "Other" && !PALETTE_GROUP_ORDER.includes(nt.category ?? "Other")));
              if (!inGroup.length) return [];
              return [
                <h3 key={`group-${group}`} className="pt-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500 first:pt-0">{group}</h3>,
                ...inGroup.map((nt) => (
              <button
                key={nt.type}
                type="button"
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
                )),
              ];
            })}
            {visibleNodeTypes.length === 0 && <p className="py-2 text-xs text-slate-600">No matching actions.</p>}
          </div>
        </div>
        <div className="rounded-md border border-slate-200 bg-slate-50 p-2 text-[10px] text-slate-600">
          Drag a node from here onto the canvas to add it (or click it). Drag a
          placed node to reposition it, and drag from the right dot of one node
          onto the left dot of another to connect them.
        </div>
      </div>

      {/* Canvas */}
      <div
        ref={canvasRef}
        role="region"
        aria-label="Chatbot canvas"
        className="relative min-h-[34rem] overflow-hidden rounded-[14px] border border-[#e3e8e6] bg-[#f6f8f7]"
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes("application/reactflow")) return;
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
          isValidConnection={isValidConnection}
          onNodeClick={onNodeClick}
          onPaneClick={() => {
            setSelectedId(null);
            setAddingAfterId(null);
          }}
          onInit={setRfInstance}
          nodeTypes={nodeTypes}
          fitView
        >
          <Background gap={20} size={1} color="#c6d0cb" />
          <MiniMap pannable zoomable className="hidden !bg-white sm:block" />
          <Controls position="bottom-center" orientation="horizontal" className="overflow-hidden rounded-full border border-[#e3e8e6] bg-white" />
        </ReactFlow>
        <div className="absolute inset-x-0 top-0 flex flex-wrap items-center justify-end gap-2 border-b border-[#e3e8e6] bg-white/95 px-3 py-2">
          {dirty && (
            <span role="status" className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] text-amber-800">
              Unsaved changes
            </span>
          )}
          {saveError && (
            <span role="alert" className="rounded-md bg-red-50 px-2 py-0.5 text-[11px] text-red-700">
              {saveError}
            </span>
          )}
          <button type="button" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!canUndo} onClick={undo} className="nx-workspace-button px-2">
            <Undo2 aria-hidden="true" className="h-4 w-4" />
          </button>
          <button type="button" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={!canRedo} onClick={redo} className="nx-workspace-button px-2">
            <Redo2 aria-hidden="true" className="h-4 w-4" />
          </button>
          <button type="button" aria-label="Copy step" title="Copy the selected step (Ctrl+C)" disabled={!selectedNode || selectedNode.type === "START"} onClick={copySelected} className="nx-workspace-button px-2">
            <Copy aria-hidden="true" className="h-4 w-4" />
          </button>
          <button type="button" aria-label="Paste step" title="Paste (Ctrl+V)" disabled={!hasClipboard} onClick={pasteClipboard} className="nx-workspace-button px-2">
            <ClipboardPaste aria-hidden="true" className="h-4 w-4" />
          </button>
          <button type="button" aria-label="Tidy up" title="Tidy up (auto-layout)" disabled={rfNodes.length === 0} onClick={tidyUp} className="nx-workspace-button px-2">
            <LayoutGrid aria-hidden="true" className="h-4 w-4" />
          </button>
          <button type="button" onClick={runCheck} disabled={rfNodes.length === 0} className="nx-workspace-button">
            <ListChecks aria-hidden="true" className="h-4 w-4" /> Check
          </button>
          {stepStats && (
            <button type="button" aria-pressed={showStats} onClick={() => setShowStats((v) => !v)}
              title="Sessions per step, from the latest 1,000 sessions"
              className={`nx-workspace-button ${showStats ? "ring-2 ring-emerald-500" : ""}`}>
              <BarChart3 aria-hidden="true" className="h-4 w-4" /> Stats
            </button>
          )}
          <button
            type="button"
            aria-label="Find a step"
            title="Find a step"
            disabled={rfNodes.length === 0}
            onClick={() => {
              setStepQuery("");
              findStepDialogRef.current?.showModal();
              findStepInputRef.current?.focus();
            }}
            className="nx-workspace-button px-2"
          >
            <Search aria-hidden="true" className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label="Test chatbot"
            disabled={!configValid || rfNodes.length === 0}
            onClick={() => {
              setPreview(null);
              previewDialogRef.current?.showModal();
            }}
            className="nx-workspace-button"
          >
            <FlaskConical aria-hidden="true" className="h-4 w-4" /> Test
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || !dirty || !configValid}
            className="nx-workspace-button"
          >
            <Save aria-hidden="true" className="h-4 w-4" /> {saving ? "Saving…" : "Save draft"}
          </button>
          {publishAction?.(dirty || saving, getDefinition)}
        </div>
        <dialog
          ref={checkDialogRef}
          aria-labelledby="chatbot-check-title"
          className="m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-xl bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-950/40"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 id="chatbot-check-title" className="font-semibold">Check chatbot</h2>
            <button type="button" onClick={() => checkDialogRef.current?.close()} className="nx-workspace-button">Close</button>
          </div>
          {problems && problems.length === 0 && (
            <p role="status" className="mt-3 rounded-md bg-emerald-50 p-3 text-sm text-emerald-800">No problems found. Every step is set up and reachable.</p>
          )}
          {problems && problems.length > 0 && (
            <>
              <p className="mt-2 text-xs text-slate-600">
                {problems.filter((p) => p.severity === "error").length} to fix · {problems.filter((p) => p.severity === "warning").length} to review
              </p>
              <ul className="mt-3 space-y-1">
                {problems.map((problem, index) => (
                  <li key={index} className="flex items-start justify-between gap-2 rounded-md border border-slate-200 px-3 py-2 text-sm">
                    <span>
                      <span className={`me-2 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${problem.severity === "error" ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-800"}`}>
                        {problem.severity === "error" ? "Fix" : "Review"}
                      </span>
                      {problem.message}
                      {problem.nodeId && <span className="ms-1 text-xs text-slate-500">({problem.nodeId})</span>}
                    </span>
                    {problem.nodeId && (
                      <button type="button" className="shrink-0 text-xs font-semibold text-emerald-800 underline"
                        onClick={() => { checkDialogRef.current?.close(); focusCanvasStep(problem.nodeId!); }}>
                        Show
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </dialog>
        <dialog
          ref={findStepDialogRef}
          aria-labelledby="chatbot-find-step-title"
          onKeyDown={(event) => {
            if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            event.currentTarget.close();
          }}
          className="m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-xl bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-950/40"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 id="chatbot-find-step-title" className="font-semibold">Find a step</h2>
            <button type="button" onClick={() => findStepDialogRef.current?.close()} className="nx-workspace-button">Close</button>
          </div>
          <input
            ref={findStepInputRef}
            type="search"
            aria-label="Search canvas steps"
            placeholder="Search by action, step ID or message"
            value={stepQuery}
            onChange={(event) => setStepQuery(event.target.value)}
            className="nx-workspace-field mt-3 w-full"
          />
          {matchingSteps.length ? (
            <ul className="mt-3 space-y-1">
              {matchingSteps.map(({ node, label, subtitle }) => (
                <li key={node.id}>
                  <button type="button" onClick={() => focusCanvasStep(node.id)}
                    className="block w-full rounded-md border border-slate-200 px-3 py-2 text-start text-sm hover:bg-slate-50">
                    <span className="font-semibold">{label}</span>
                    <span className="ms-2 text-xs text-slate-500">{node.id}</span>
                    {subtitle && <span className="mt-0.5 block truncate text-xs text-slate-600">{subtitle}</span>}
                  </button>
                </li>
              ))}
            </ul>
          ) : <p role="status" className="mt-3 text-sm text-slate-600">No steps match your search.</p>}
        </dialog>
        <dialog
          ref={previewDialogRef}
          aria-labelledby="chatbot-preview-title"
          className="m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-xl bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-950/40"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id="chatbot-preview-title" className="font-semibold">Test chatbot</h2>
              <p className="mt-1 text-sm text-slate-600">Preview the current canvas safely. Test runs send no WhatsApp messages.</p>
            </div>
            <button type="button" onClick={() => previewDialogRef.current?.close()} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50">Close</button>
          </div>
          <form className="mt-4 flex flex-wrap items-end gap-2" onSubmit={(event) => {
            event.preventDefault();
            void handleTest();
          }}>
            <label className="min-w-40 flex-1 text-sm text-slate-700">
              Sample incoming message
              <input
                value={sampleMessage}
                maxLength={2000}
                onChange={(event) => setSampleMessage(event.target.value)}
                className="mt-1 block w-full rounded-md border border-slate-300 px-2 py-1.5"
              />
            </label>
            <button type="submit" disabled={previewing} className="rounded-md bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
              {previewing ? "Previewing…" : "Run preview"}
            </button>
          </form>
          {preview && (
            <div className="mt-4 text-sm" aria-live="polite">
              <p className="font-semibold">
                {preview.status === "COMPLETED" ? "Preview completed" : preview.status === "PAUSED" ? "Preview paused" : "Preview failed"}
              </p>
              {preview.error && <p className="mt-1 text-red-700">{preview.error}</p>}
              <ol className="mt-2 list-decimal space-y-2 pl-5">
                {preview.steps.map((step, index) => (
                  <li key={`${step.nodeId}-${index}`}>
                    <span className="font-medium">{step.label}</span>
                    {step.detail && <p className="break-words text-slate-600">{step.detail}</p>}
                  </li>
                ))}
              </ol>
            </div>
          )}
          {preview?.awaitingReply && (
            <div className="mt-4 space-y-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3">
              <p className="text-sm font-semibold text-emerald-950">Try a reply</p>
              <div className="flex flex-wrap gap-2">
                {preview.awaitingReply.buttons.map((button) => (
                  <button key={button.id} type="button" disabled={previewing}
                    onClick={() => void handleTest({ kind: "button", nodeId: preview.awaitingReply!.nodeId, buttonId: button.id })}
                    className="rounded-md border border-emerald-300 bg-white px-3 py-1.5 text-sm text-emerald-950 hover:bg-emerald-100 disabled:opacity-50">
                    {button.title}
                  </button>
                ))}
              </div>
              <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
                event.preventDefault();
                if (previewTextReply.trim()) void handleTest({ kind: "text", nodeId: preview.awaitingReply!.nodeId, text: previewTextReply });
              }}>
                <label className="min-w-40 flex-1 text-sm text-emerald-950">
                  Typed reply
                  <input className={fieldInput} value={previewTextReply} maxLength={2000}
                    onChange={(event) => setPreviewTextReply(event.target.value)} />
                </label>
                <button type="submit" disabled={previewing || !previewTextReply.trim()}
                  className="rounded-md bg-emerald-700 px-3 py-1.5 text-sm text-white disabled:opacity-50">
                  Send test reply
                </button>
              </form>
            </div>
          )}
        </dialog>
      </div>

      {/* Right config panel */}
      <div className="max-h-[32rem] overflow-y-auto rounded-[14px] border border-[#e3e8e6] bg-white p-3 xl:max-h-none">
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

            {canSetNext(selectedNode) && (
              <div className="space-y-2 rounded-md border border-slate-200 bg-slate-50 p-3">
                <label className="block text-xs font-medium text-slate-700">
                  Next step
                  <select
                    aria-label="Next step"
                    value={selectedNextId}
                    onChange={(event) => {
                      const target = event.target.value;
                      setRfEdges((edges) => connectNext(edges, selectedNode.id, target));
                      setAddingAfterId(null);
                      markDirty();
                    }}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5"
                  >
                    <option value="">Finish this path</option>
                    {nexaNodes.filter((node) => node.id !== selectedNode.id).map((node) => (
                      <option key={node.id} value={node.id}>{node.type} · {makeSubtitle(node) || node.id}</option>
                    ))}
                  </select>
                </label>
                {!selectedNextId && (
                  <button type="button" className="text-xs font-semibold text-emerald-800 underline"
                    onClick={() => {
                      setPaletteQuery("");
                      setAddingAfterId(selectedNode.id);
                      paletteSearchRef.current?.focus();
                    }}
                  >Add next step</button>
                )}
              </div>
            )}

            {isReplyBranchNode(selectedNode) && (
              <div className="space-y-2 rounded-md border border-slate-200 bg-slate-50 p-3">
                <h3 className="text-xs font-semibold text-slate-900">Reply paths</h3>
                <p className="text-xs text-slate-600">Choose a next step or connect each output on the canvas. The prompt expires after 24 hours.</p>
                {replyOutputs(selectedNode)?.map((output) => (
                  <label key={output.key} className="block text-xs font-medium text-slate-700">
                    {output.label} next step
                    <select
                      value={rfEdges.find((edge) => edge.source === selectedNode.id && edge.sourceHandle === output.key)?.target ?? ""}
                      onChange={(event) => {
                        const target = event.target.value;
                        setRfEdges((edges) => connectNext(edges, selectedNode.id, target, output.key));
                        markDirty();
                      }}
                      className={fieldInput}
                    >
                      <option value="">Finish this path</option>
                      {nexaNodes.filter((node) => node.id !== selectedNode.id).map((node) => (
                        <option key={node.id} value={node.id}>{node.type} · {makeSubtitle(node) || node.id}</option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            )}

            {selectedNode.type === "SWITCH" && (
              <div className="space-y-2 rounded-md border border-slate-200 bg-slate-50 p-3">
                <h3 className="text-xs font-semibold text-slate-900">Switch paths</h3>
                <label className="block text-xs font-medium text-slate-700">
                  Variable to match
                  <input
                    value={typeof selectedNode.config.field === "string" ? selectedNode.config.field : ""}
                    placeholder="triggerText"
                    onChange={(event) => patchSelectedConfig({ field: event.target.value || undefined })}
                    className={fieldInput}
                  />
                </label>
                <p className="text-xs text-slate-600">Match the whole value, ignoring case. Choose a next step or connect an output on the canvas.</p>
                {"branches" in selectedNode.config && (
                  <p className="text-xs text-amber-800">Older config-only branches were inactive. Use these controls to add their paths.</p>
                )}
                {branchOutputs(selectedNode)?.map((output) => {
                  const target = rfEdges.find((edge) => edge.source === selectedNode.id && edge.sourceHandle === output.key)?.target ?? "";
                  const emptyLabel = output.key === switchNextHandle ? "Finish this path" :
                    output.key === switchBranchHandle("default") ? (selectedNode.next ? "Use the legacy next step" : "Finish this path") : "Use the default route";
                  return (
                    <label key={output.key} className="block text-xs font-medium text-slate-700">
                      {output.key === switchNextHandle ? output.label : `${output.label} next step`}
                      <select
                        value={target}
                        onChange={(event) => {
                          const destination = event.target.value;
                          setRfEdges((edges) => connectNext(edges, selectedNode.id, destination, output.key));
                          markDirty();
                        }}
                        className={fieldInput}
                      >
                        <option value="">{emptyLabel}</option>
                        {target && !nexaNodes.some((node) => node.id === target) && <option value={target}>Missing step · {target}</option>}
                        {nexaNodes.filter((node) => node.id !== selectedNode.id || node.id === target).map((node) => (
                          <option key={node.id} value={node.id}>{node.type} · {makeSubtitle(node) || node.id}</option>
                        ))}
                      </select>
                    </label>
                  );
                })}
                <SwitchCaseForm
                  key={selectedNode.id}
                  nodes={nexaNodes.filter((node) => node.id !== selectedNode.id)}
                  cases={selectedNode.branches ?? {}}
                  addCase={(key, target) => {
                    updateNode({ ...selectedNode, branches: { ...selectedNode.branches, [key]: target } });
                    setRfEdges((edges) => connectNext(edges, selectedNode.id, target, switchBranchHandle(key)));
                  }}
                />
              </div>
            )}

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
                steps={nexaNodes.filter((node) => node.id !== selectedNode.id).map((node) => ({
                  id: node.id,
                  label: `${availableNodeTypes.find((t) => t.type === node.type)?.label ?? node.type} · ${node.id}`,
                }))}
              />
            )}

            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Advanced — raw config (JSON)
              </label>
              <textarea
                aria-label="Advanced raw config JSON"
                aria-invalid={!configValid}
                rows={12}
                value={configDraft}
                onChange={(e) => {
                  setConfigDraft(e.target.value);
                  setConfigValid(parseConfigObject(e.target.value) !== null);
                }}
                onBlur={applyConfig}
                spellCheck={false}
                className={`mt-1 block w-full rounded-md border px-2 py-1 font-mono text-[11px] ${
                  configValid ? "border-slate-300" : "border-red-400"
                }`}
              />
              {!configValid && (
                <p className="mt-1 text-[11px] text-red-600">
                  Enter a valid JSON object.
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

function SwitchCaseForm({ nodes, cases, addCase }: {
  nodes: NexaNode[];
  cases: Record<string, string>;
  addCase: (key: string, target: string) => void;
}) {
  const [value, setValue] = useState("");
  const [target, setTarget] = useState("");
  const [error, setError] = useState<string | null>(null);

  return (
    <form className="space-y-2 border-t border-slate-200 pt-2" onSubmit={(event) => {
      event.preventDefault();
      const key = value.toLowerCase();
      if (!key.trim() || !nodes.some((node) => node.id === target)) return;
      if (key === "default") {
        setError("Use the Default path for this value.");
        return;
      }
      if (key === "__proto__" || Object.prototype.hasOwnProperty.call(cases, key)) {
        setError("Choose a different case value.");
        return;
      }
      addCase(key, target);
      setValue("");
      setTarget("");
      setError(null);
    }}>
      <label className="block text-xs font-medium text-slate-700">
        Case value
        <input value={value} maxLength={80} onChange={(event) => { setValue(event.target.value); setError(null); }} className={fieldInput} />
      </label>
      <label className="block text-xs font-medium text-slate-700">
        New case next step
        <select value={target} onChange={(event) => setTarget(event.target.value)} className={fieldInput}>
          <option value="">Choose a step</option>
          {nodes.map((node) => <option key={node.id} value={node.id}>{node.type} · {makeSubtitle(node) || node.id}</option>)}
        </select>
      </label>
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
      <button type="submit" disabled={!value.trim() || !target}
        className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium disabled:opacity-50">
        Add case
      </button>
    </form>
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
      case "SWITCH":
        return '{ "field": "triggerText" }';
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
  steps = [],
}: {
  type: string;
  config: Record<string, unknown>;
  patch: (p: Record<string, unknown>) => void;
  flows?: Array<{ id: string; name: string }>;
  steps?: Array<{ id: string; label: string }>;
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
          <WebhookMappingFields config={config} patch={patch} />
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
    case "BOOK_APPOINTMENT":
      return <BookingStepForm config={config} patch={patch} />;
    case "ASK_QUESTION":
    case "ASK_LOCATION": {
      const answerType = str("answerType", "text");
      const options = Array.isArray(config.options) ? (config.options as string[]) : [];
      return (
        <div className="space-y-2">
          <label className="block text-xs font-medium text-slate-600">{type === "ASK_LOCATION" ? "Message above the Send location button" : "Question"}
            <textarea rows={3} value={str("question")} onChange={(e) => patch({ question: e.target.value })} placeholder={type === "ASK_LOCATION" ? "Please share your location." : "What is your email address?"} className={fieldInput} />
          </label>
          {type === "ASK_QUESTION" && (
            <label className="block text-xs font-medium text-slate-600">Answer must be
              <select value={answerType} onChange={(e) => patch({ answerType: e.target.value })} className={fieldInput}>
                <option value="text">Any text</option>
                <option value="number">A number</option>
                <option value="email">An email address</option>
                <option value="phone">A phone number</option>
                <option value="date">A date (DD/MM/YYYY)</option>
                <option value="choice">One of these options</option>
              </select>
            </label>
          )}
          {type === "ASK_QUESTION" && answerType === "choice" && (
            <label className="block text-xs font-medium text-slate-600">Options (one per line; customers can reply with the number)
              <textarea rows={3} value={options.join("\n")} onChange={(e) => patch({ options: e.target.value.split("\n").slice(0, 20) })} className={fieldInput} />
            </label>
          )}
          {type === "ASK_QUESTION" && answerType === "number" && (
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-xs font-medium text-slate-600">Minimum
                <input type="number" value={String(config.min ?? "")} onChange={(e) => patch({ min: e.target.value === "" ? undefined : Number(e.target.value) })} className={fieldInput} />
              </label>
              <label className="block text-xs font-medium text-slate-600">Maximum
                <input type="number" value={String(config.max ?? "")} onChange={(e) => patch({ max: e.target.value === "" ? undefined : Number(e.target.value) })} className={fieldInput} />
              </label>
            </div>
          )}
          <label className="block text-xs font-medium text-slate-600">Save the answer as variable
            <input value={str("saveAs")} onChange={(e) => patch({ saveAs: e.target.value.replace(/[^A-Za-z0-9_]/g, "") })} placeholder="email" className={fieldInput} />
          </label>
          {type === "ASK_QUESTION" && (
            <label className="block text-xs font-medium text-slate-600">Also save on the contact as field (optional)
              <input value={str("saveToContactField")} onChange={(e) => patch({ saveToContactField: e.target.value.replace(/[^A-Za-z0-9_]/g, "") })} placeholder="email" className={fieldInput} />
            </label>
          )}
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs font-medium text-slate-600">Retries
              <input type="number" min={0} max={5} value={num("retries", 2)} onChange={(e) => patch({ retries: Math.min(5, Math.max(0, Number(e.target.value) || 0)) })} className={fieldInput} />
            </label>
            <label className="block text-xs font-medium text-slate-600">No-reply timeout (minutes, 0 = wait)
              <input type="number" min={0} value={Math.round(num("timeoutSeconds", 0) / 60)} onChange={(e) => patch({ timeoutSeconds: Math.min(43200, Math.max(0, Number(e.target.value) || 0)) * 60 })} className={fieldInput} />
            </label>
          </div>
          <label className="block text-xs font-medium text-slate-600">Message when the answer is not valid (optional)
            <input value={str("retryMessage")} onChange={(e) => patch({ retryMessage: e.target.value })} placeholder="Sorry, I didn't get that. Please try again." className={fieldInput} />
          </label>
          <p className="text-[10px] text-slate-500">Outputs: Answered, Gave up after the retries{num("timeoutSeconds", 0) > 0 ? ", and No reply" : ""}.</p>
        </div>
      );
    }
    case "AUDIO":
    case "STICKER":
      return (
        <label className="block text-xs font-medium text-slate-600">
          {type === "AUDIO" ? "Audio URL (MP3, AAC or OGG, up to 16 MB)" : "Sticker URL (WebP, 512×512)"}
          <input value={str("mediaUrl")} onChange={(e) => patch({ mediaUrl: e.target.value })} placeholder="https://" className={fieldInput} />
        </label>
      );
    case "LOCATION":
      return (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs font-medium text-slate-600">Latitude
              <input inputMode="decimal" value={String(config.latitude ?? "")} onChange={(e) => patch({ latitude: e.target.value === "" ? "" : Number(e.target.value) })} placeholder="28.6139" className={fieldInput} />
            </label>
            <label className="block text-xs font-medium text-slate-600">Longitude
              <input inputMode="decimal" value={String(config.longitude ?? "")} onChange={(e) => patch({ longitude: e.target.value === "" ? "" : Number(e.target.value) })} placeholder="77.2090" className={fieldInput} />
            </label>
          </div>
          <label className="block text-xs font-medium text-slate-600">Place name (optional)
            <input value={str("name")} onChange={(e) => patch({ name: e.target.value })} className={fieldInput} />
          </label>
          <label className="block text-xs font-medium text-slate-600">Address (optional)
            <input value={str("address")} onChange={(e) => patch({ address: e.target.value })} className={fieldInput} />
          </label>
        </div>
      );
    case "CONTACT_CARD": {
      const contacts = Array.isArray(config.contacts) ? (config.contacts as Array<Record<string, string>>) : [];
      const setContact = (index: number, key: string, value: string) =>
        patch({ contacts: contacts.map((c, i) => (i === index ? { ...c, [key]: value } : c)) });
      return (
        <div className="space-y-2">
          {contacts.map((c, index) => (
            <fieldset key={index} className="space-y-1 rounded-md border border-slate-200 p-2">
              <legend className="px-1 text-[10px] font-semibold text-slate-500">Contact {index + 1}</legend>
              <input aria-label={`Contact ${index + 1} name`} value={c.name ?? ""} onChange={(e) => setContact(index, "name", e.target.value)} placeholder="Name" className={fieldInput} />
              <input aria-label={`Contact ${index + 1} phone`} value={c.phone ?? ""} onChange={(e) => setContact(index, "phone", e.target.value)} placeholder="+91 98100 00000" className={fieldInput} />
              <input aria-label={`Contact ${index + 1} email`} value={c.email ?? ""} onChange={(e) => setContact(index, "email", e.target.value)} placeholder="Email (optional)" className={fieldInput} />
              <button type="button" onClick={() => patch({ contacts: contacts.filter((_, i) => i !== index) })} className="text-[11px] text-red-700 underline">Remove</button>
            </fieldset>
          ))}
          {contacts.length < 5 && (
            <button type="button" onClick={() => patch({ contacts: [...contacts, { name: "", phone: "" }] })} className="text-xs font-semibold text-emerald-800 underline">Add contact</button>
          )}
        </div>
      );
    }
    case "GO_TO_STEP":
      return (
        <label className="block text-xs font-medium text-slate-600">Jump to step
          <select value={str("targetNodeId")} onChange={(e) => patch({ targetNodeId: e.target.value })} className={fieldInput}>
            <option value="">Choose a step</option>
            {steps.map((step) => <option key={step.id} value={step.id}>{step.label}</option>)}
          </select>
          <span className="mt-1 block text-[10px] text-slate-500">A run stops after its step limit, so loops cannot run forever.</span>
        </label>
      );
    case "AB_SPLIT":
    case "RANDOMIZER": {
      const paths = Array.isArray(config.paths) ? (config.paths as Array<{ id: string; label?: string; weight?: number }>) : [];
      const total = paths.reduce((sum, p) => sum + (Number(p.weight) || 0), 0);
      const setPath = (index: number, change: Partial<{ label: string; weight: number }>) =>
        patch({ paths: paths.map((p, i) => (i === index ? { ...p, ...change } : p)) });
      return (
        <div className="space-y-2">
          <p className="text-[11px] text-slate-500">
            {type === "AB_SPLIT" ? "Each contact always gets the same path." : "Each run picks a path at random."} Connect each path from its dot on the step.
          </p>
          {paths.map((p, index) => (
            <div key={p.id} className="grid grid-cols-[1fr_4.5rem_auto] items-end gap-1">
              <label className="block text-[11px] text-slate-600">Path name
                <input value={p.label ?? ""} onChange={(e) => setPath(index, { label: e.target.value })} className={fieldInput} />
              </label>
              <label className="block text-[11px] text-slate-600">Weight
                <input type="number" min={1} value={p.weight ?? 1} onChange={(e) => setPath(index, { weight: Math.max(1, Number(e.target.value) || 1) })} className={fieldInput} />
              </label>
              <span className="pb-2 text-[11px] text-slate-500">{total ? Math.round(((Number(p.weight) || 0) / total) * 100) : 0}%</span>
            </div>
          ))}
          <div className="flex gap-3">
            {paths.length < 10 && (
              <button type="button" onClick={() => patch({ paths: [...paths, { id: `p${Date.now().toString(36)}`, label: `Path ${paths.length + 1}`, weight: 1 }] })} className="text-xs font-semibold text-emerald-800 underline">Add path</button>
            )}
            {paths.length > 2 && (
              <button type="button" onClick={() => patch({ paths: paths.slice(0, -1) })} className="text-xs text-red-700 underline">Remove last</button>
            )}
          </div>
        </div>
      );
    }
    case "BUSINESS_HOURS_CHECK":
      return <p className="text-xs text-slate-600">Follows <strong>Open</strong> during your business hours and <strong>Closed</strong> outside them. If business hours are switched off, the chat counts as open.</p>;
    case "SET_VARIABLE":
      return (
        <div className="space-y-2">
          <label className="block text-xs font-medium text-slate-600">Variable name
            <input value={str("name")} onChange={(e) => patch({ name: e.target.value.replace(/[^A-Za-z0-9_]/g, "") })} placeholder="city" className={fieldInput} />
          </label>
          <label className="block text-xs font-medium text-slate-600">Value
            <input value={str("value")} onChange={(e) => patch({ value: e.target.value })} placeholder="{{lastReplyText}}" className={fieldInput} />
          </label>
          <label className="flex items-center gap-2 text-xs text-slate-600">
            <input type="checkbox" checked={config.saveToContact === true} onChange={(e) => patch({ saveToContact: e.target.checked })} />
            Also save it on the contact as a custom field
          </label>
        </div>
      );
    case "SAVE_WHATSAPP_NUMBER":
      return (
        <div className="space-y-2">
          <label className="block text-xs font-medium text-slate-600">Save in variable
            <input value={str("name", "whatsapp_number")} onChange={(e) => patch({ name: e.target.value.replace(/[^A-Za-z0-9_]/g, "") })} className={fieldInput} />
          </label>
          <label className="flex items-center gap-2 text-xs text-slate-600">
            <input type="checkbox" checked={config.saveToContact === true} onChange={(e) => patch({ saveToContact: e.target.checked })} />
            Also save it on the contact as a custom field
          </label>
          <p className="text-xs text-slate-500">Saves the customer&apos;s WhatsApp number, e.g. to send to a sheet or another system.</p>
        </div>
      );
    case "SHEETS_ADD_ROW":
      return <SheetsAddRowFields config={config} patch={patch} />;
    case "REMOVE_TAG":
      return (
        <label className="block text-xs font-medium text-slate-600">Tag to remove
          <input value={str("tag")} onChange={(e) => patch({ tag: e.target.value })} placeholder="vip" className={fieldInput} />
        </label>
      );
    case "UPDATE_CONTACT": {
      const fields = config.fields && typeof config.fields === "object" ? (config.fields as Record<string, string>) : {};
      const entries = Object.entries(fields);
      return (
        <div className="space-y-2">
          <label className="block text-xs font-medium text-slate-600">Name (leave empty to keep)
            <input value={str("name")} onChange={(e) => patch({ name: e.target.value })} placeholder="{{full_name}}" className={fieldInput} />
          </label>
          <label className="block text-xs font-medium text-slate-600">Email (leave empty to keep)
            <input value={str("email")} onChange={(e) => patch({ email: e.target.value })} placeholder="{{email}}" className={fieldInput} />
          </label>
          <p className="text-[11px] font-medium text-slate-600">Custom fields</p>
          {entries.map(([key, value]) => (
            <div key={key} className="grid grid-cols-[1fr_1fr_auto] gap-1">
              <input aria-label="Field name" value={key} readOnly className={fieldInput} />
              <input aria-label={`${key} value`} value={value} onChange={(e) => patch({ fields: { ...fields, [key]: e.target.value } })} className={fieldInput} />
              <button type="button" onClick={() => { const next = { ...fields }; delete next[key]; patch({ fields: next }); }} className="text-[11px] text-red-700 underline">Remove</button>
            </div>
          ))}
          <div className="flex gap-1">
            <input aria-label="New field name" placeholder="city" className={fieldInput} />
            <button type="button" onClick={(e) => {
              const input = e.currentTarget.previousElementSibling as HTMLInputElement | null;
              const key = input?.value.trim().replace(/[^A-Za-z0-9_]/g, "") ?? "";
              if (key && !(key in fields)) patch({ fields: { ...fields, [key]: "" } });
              if (input) input.value = "";
            }} className="text-xs font-semibold text-emerald-800 underline">Add field</button>
          </div>
        </div>
      );
    }
    case "ASSIGN":
      return (
        <div className="space-y-2">
          <label className="block text-xs font-medium text-slate-600">Assign to
            <select value={str("mode", "next_available")} onChange={(e) => patch({ mode: e.target.value })} className={fieldInput}>
              <option value="next_available">Next available agent</option>
              <option value="team">A team (round-robin)</option>
              <option value="agent">A specific agent</option>
            </select>
          </label>
          {str("mode") === "team" && (
            <label className="block text-xs font-medium text-slate-600">Team ID
              <input value={str("teamId")} onChange={(e) => patch({ teamId: e.target.value })} className={fieldInput} />
            </label>
          )}
          {str("mode") === "agent" && (
            <label className="block text-xs font-medium text-slate-600">Agent user ID
              <input value={str("agentId")} onChange={(e) => patch({ agentId: e.target.value })} className={fieldInput} />
            </label>
          )}
        </div>
      );
    case "ADD_NOTE":
      return (
        <label className="block text-xs font-medium text-slate-600">Internal note (customers never see it)
          <textarea rows={3} value={str("text")} onChange={(e) => patch({ text: e.target.value })} placeholder="Asked for a callback about {{service}}" className={fieldInput} />
        </label>
      );
    case "NOTIFY_AGENT":
      return (
        <div className="space-y-2">
          <p className="text-[11px] text-slate-500">Alerts the assigned agent, or Business Admins and Team Leads when nobody is assigned.</p>
          <label className="block text-xs font-medium text-slate-600">Title
            <input value={str("title")} onChange={(e) => patch({ title: e.target.value })} placeholder="{{contactName}} wants a person" className={fieldInput} />
          </label>
          <label className="block text-xs font-medium text-slate-600">Details (optional)
            <textarea rows={2} value={str("body")} onChange={(e) => patch({ body: e.target.value })} className={fieldInput} />
          </label>
        </div>
      );
    case "SET_CHAT_STATUS":
      return (
        <label className="block text-xs font-medium text-slate-600">Chat status
          <select value={str("status", "done")} onChange={(e) => patch({ status: e.target.value })} className={fieldInput}>
            <option value="open">Open</option>
            <option value="done">Done</option>
          </select>
        </label>
      );
    case "MOVE_DEAL_STAGE":
      return (
        <label className="block text-xs font-medium text-slate-600">Move the contact&apos;s open deal to
          <select value={str("status", "QUALIFIED")} onChange={(e) => patch({ status: e.target.value })} className={fieldInput}>
            {[["NEW", "New"], ["QUALIFIED", "Qualified"], ["PROPOSAL_SENT", "Proposal sent"], ["NEGOTIATION", "Negotiation"],
              ["NEGOTIATION_FAILED", "Negotiation failed"], ["CLOSED_WON", "Won"], ["CLOSED_LOST", "Lost"]].map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
      );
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

function BookingStepForm({
  config,
  patch,
}: {
  config: Record<string, unknown>;
  patch: (p: Record<string, unknown>) => void;
}) {
  const [services, setServices] = useState<Array<{ id: string; name: string; durationMinutes: number; isActive: boolean }>>([]);
  useEffect(() => {
    api.get<typeof services>("/api/v1/services").then((list) => setServices(list.filter((s) => s.isActive))).catch(() => setServices([]));
  }, []);
  const str = (k: string) => (typeof config[k] === "string" ? (config[k] as string) : "");
  return (
    <div className="space-y-2">
      <p className="text-[11px] text-slate-500">
        Offers up to 10 free times from Appointments → Availability, holds the chosen one while the customer confirms, then books it without double-booking.
        Use {"{{appointment_day}}"}, {"{{appointment_time}}"} and {"{{appointment_service}}"} after Booked.
      </p>
      <label className="block text-xs font-medium text-slate-600">Message above the list
        <textarea rows={2} value={str("question")} onChange={(e) => patch({ question: e.target.value })} className={fieldInput} />
      </label>
      <label className="block text-xs font-medium text-slate-600">Service
        <select value={str("serviceId")} onChange={(e) => patch({ serviceId: e.target.value })} className={fieldInput}>
          <option value="">Default service from Availability</option>
          {services.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.durationMinutes} min</option>)}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="block text-xs font-medium text-slate-600">Offer days ahead
          <input type="number" min={1} max={30} value={Number(config.days ?? 7)} onChange={(e) => patch({ days: Math.min(30, Math.max(1, Number(e.target.value) || 1)) })} className={fieldInput} />
        </label>
        <label className="block text-xs font-medium text-slate-600">No reply after (minutes, 0 = wait)
          <input type="number" min={0} max={1440} value={Number(config.timeoutMinutes ?? 60)} onChange={(e) => patch({ timeoutMinutes: Math.min(1440, Math.max(0, Number(e.target.value) || 0)) })} className={fieldInput} />
        </label>
      </div>
    </div>
  );
}

function WebhookMappingFields({
  config,
  patch,
}: {
  config: Record<string, unknown>;
  patch: (p: Record<string, unknown>) => void;
}) {
  const mappings = Array.isArray(config.responseMappings)
    ? (config.responseMappings as Array<{ path?: string; var?: string }>)
    : [];
  const setMapping = (index: number, change: { path?: string; var?: string }) =>
    patch({ responseMappings: mappings.map((m, i) => (i === index ? { ...m, ...change } : m)) });
  return (
    <div className="space-y-2 border-t border-slate-200 pt-2">
      <p className="text-[11px] font-medium text-slate-600">Save response fields as variables</p>
      {mappings.map((m, index) => (
        <div key={index} className="grid grid-cols-[1fr_1fr_auto] gap-1">
          <input aria-label="Response path" value={m.path ?? ""} onChange={(e) => setMapping(index, { path: e.target.value })} placeholder="data.status" className={fieldInput} />
          <input aria-label="Variable name" value={m.var ?? ""} onChange={(e) => setMapping(index, { var: e.target.value.replace(/[^A-Za-z0-9_]/g, "") })} placeholder="orderStatus" className={fieldInput} />
          <button type="button" onClick={() => patch({ responseMappings: mappings.filter((_, i) => i !== index) })} className="text-[11px] text-red-700 underline">Remove</button>
        </div>
      ))}
      {mappings.length < 20 && (
        <button type="button" onClick={() => patch({ responseMappings: [...mappings, { path: "", var: "" }] })} className="text-xs font-semibold text-emerald-800 underline">Add field</button>
      )}
      <label className="flex items-center gap-2 text-xs text-slate-600">
        <input type="checkbox" checked={config.useErrorPath === true} onChange={(e) => patch({ useErrorPath: e.target.checked })} />
        Separate Success and Error outputs (errors are non-2xx answers or no answer)
      </label>
    </div>
  );
}

function ButtonsForm({
  config,
  patch,
}: {
  config: Record<string, unknown>;
  patch: (p: Record<string, unknown>) => void;
}) {
  const body = typeof config.body === "string" ? config.body : "";
  const buttons = configuredButtons(config);
  const branching = config.waitForButtonReply === true;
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
      <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
        <input type="checkbox" checked={branching} onChange={(event) => {
          if (!event.target.checked) {
            patch({ waitForButtonReply: false });
            return;
          }
          const ids = new Set<string>();
          const normalized = buttons.slice(0, 3).map((button) => {
            const current = typeof button.id === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(button.id) && !ids.has(button.id) ? button.id : null;
            const id = current ?? nextButtonId(ids);
            ids.add(id);
            return { ...button, id };
          });
          patch({ waitForButtonReply: true, buttons: normalized.length ? normalized : [{ id: "btn_1", title: "" }] });
        }} />
        Wait for a reply and use separate paths
      </label>
      <p className="text-xs text-slate-600">Changing this option clears this step’s outgoing connections.</p>
      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
        Buttons (max 3)
      </div>
      {buttons.map((b, i) => (
        <div key={branching ? b.id : i} className="flex items-center gap-1">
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
            disabled={branching && buttons.length === 1}
            onClick={() => patch({ buttons: buttons.filter((_, idx) => idx !== i) })}
            className="rounded p-1 text-red-500 hover:bg-red-50"
            aria-label={`Remove button ${i + 1}`}
          >
            ✕
          </button>
        </div>
      ))}
      {buttons.length < 3 && (
        <button
          type="button"
          onClick={() =>
            patch({ buttons: [...buttons, { id: nextButtonId(new Set(buttons.map(({ id }) => id))), title: "" }] })
          }
          className="rounded-md border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50"
        >
          + Add button
        </button>
      )}
    </div>
  );
}

function nextButtonId(ids: Set<string | undefined>): string {
  let number = 1;
  while (ids.has(`btn_${number}`)) number += 1;
  return `btn_${number}`;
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

/** Settings for "Google Sheets: add row" (ADR-085). */
function SheetsAddRowFields({ config, patch }: { config: Record<string, unknown>; patch: (p: Record<string, unknown>) => void }) {
  const [sheets, setSheets] = useState<Array<{ id: string; label: string; authMethod: string }> | null>(null);
  useEffect(() => {
    api.get<Array<{ id: string; label: string; authMethod: string }>>("/api/v1/sheet-row-send")
      .then((rows) => setSheets(rows.filter((r) => r.authMethod === "OAUTH")))
      .catch(() => setSheets([]));
  }, []);
  const values = Array.isArray(config.values) ? (config.values as unknown[]).map((v) => String(v ?? "")) : [];
  const input = "mt-1 block w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm";
  return (
    <div className="space-y-2">
      <label className="block text-xs font-medium text-slate-600">Sheet
        <select value={typeof config.integrationId === "string" ? config.integrationId : ""} onChange={(e) => patch({ integrationId: e.target.value })} className={input}>
          <option value="">{sheets === null ? "Loading…" : sheets.length ? "Choose a sheet" : "No sheet connected with Google sign-in"}</option>
          {(sheets ?? []).map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
      </label>
      <label className="block text-xs font-medium text-slate-600">Tab (optional)
        <input value={typeof config.tab === "string" ? config.tab : ""} onChange={(e) => patch({ tab: e.target.value })} placeholder="Leads" className={input} />
      </label>
      <p className="text-xs font-medium text-slate-600">Values for each column, left to right</p>
      {values.map((v, i) => (
        <div key={i} className="flex gap-1">
          <input value={v} onChange={(e) => { const next = [...values]; next[i] = e.target.value; patch({ values: next }); }} placeholder={`Column ${String.fromCharCode(65 + i)}, e.g. {{name}}`} className={input} />
          <button type="button" onClick={() => patch({ values: values.filter((_, j) => j !== i) })} className="mt-1 rounded border border-slate-300 px-2 text-xs" aria-label={`Remove column ${i + 1}`}>✕</button>
        </div>
      ))}
      {values.length < 26 && <button type="button" onClick={() => patch({ values: [...values, ""] })} className="text-xs font-semibold text-emerald-800 underline">Add column</button>}
      <p className="text-xs text-slate-500">Values are saved as plain text. Connect the sheet under Integrations with Google sign-in. Follows <strong>Added</strong> or <strong>Failed</strong>.</p>
    </div>
  );
}
