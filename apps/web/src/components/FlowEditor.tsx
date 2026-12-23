"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import Link from "next/link";
import * as Popover from "@radix-ui/react-popover";
import { validateMediaUpload, WA_MEDIA, type WaMediaKind } from "@nexaflow/shared";
import {
  CalendarCheck, ClipboardList, FileCheck, Hourglass, Timer, UserPlus, UserCheck, Tag, Bell, Shuffle,
  Network, CornerUpRight, ArrowRightLeft, Brain, Wand2, PackageSearch, Pencil, Sheet, Compass, Gauge,
  BarChart3, Braces, ClipboardPaste, Clock3, Copy, FileText, FlaskConical, GitBranch, Image as ImageIcon, Mic,
  LayoutGrid, List, ListChecks, MapPin, MessageSquare, Play, Plus, Redo2, Save, Search, ShoppingBag, Sparkles,
  Square, AlertTriangle, Trash2, Undo2, Upload, Users, Video, Workflow, X, ShoppingCart, CreditCard, ExternalLink, Contact, Sticker, Package,
} from "lucide-react";
import {
  ReactFlow,
  Controls,
  Background,
  MiniMap,
  applyNodeChanges,
  applyEdgeChanges,
  addEdge,
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  type Node as RFNode,
  type Edge as RFEdge,
  type NodeChange,
  type EdgeChange,
  type EdgeProps,
  type Connection,
  type NodeTypes,
  type ReactFlowInstance,
  Handle,
  Position,
  MarkerType,
  useUpdateNodeInternals,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { api, listFlowMedia, uploadFlowMedia, type FlowMediaAsset } from "../lib/api";
import { removeNodeRoutingReferences, switchBranchHandle, switchNextHandle, syncNodeRoutingFromEdges } from "../lib/flowRouting";
import { checkFlow, tidyLayout, type FlowProblem } from "../lib/flowTools";
import { usePortalAppearance } from "./PortalAppearance";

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
  transcript?: Array<{ speaker: "bot" | "customer"; text: string }>;
  savedAnswers?: Record<string, string>;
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
const GROUP_ICONS = { Messages: MessageSquare, Logic: GitBranch, Data: Braces, Team: Users, Sales: ShoppingBag, AI: Sparkles, Commerce: ShoppingBag };
const GROUP_TONES: Record<string, string> = {
  Messages: "bg-blue-50 text-blue-700",
  Logic: "bg-violet-50 text-violet-800 dark:bg-violet-950 dark:text-violet-200",
  Data: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200",
  Team: "bg-emerald-50 text-emerald-800",
  Sales: "bg-amber-50 text-amber-800",
  AI: "bg-indigo-50 text-indigo-700",
  Commerce: "bg-rose-50 text-rose-700 dark:bg-rose-950 dark:text-rose-300",
};
const ACTION_ICONS: Record<string, typeof Workflow> = {
  START: Play, END: Square, MESSAGE: MessageSquare, IMAGE: ImageIcon, VIDEO: Video, AUDIO: Mic,
  DOCUMENT: FileText, LOCATION: MapPin, BUTTONS: ListChecks, LIST: List, SEND_FORM: ClipboardList, DELAY: Timer,
  BOOK_APPOINTMENT: CalendarCheck, LOOKUP_ORDER: PackageSearch, PAYMENT: CreditCard, PAYMENT_LINK: CreditCard, WEBHOOK: ExternalLink,
  CONTACT_CARD: Contact, STICKER: Sticker, CTA_URL: CornerUpRight, ASK_LOCATION: Compass,
  CATALOG: Package, PRODUCT_LIST: LayoutGrid, SEND_TEMPLATE: ClipboardPaste,
  WAIT_FOR_REPLY: Hourglass, SWITCH: ArrowRightLeft, CONDITION: GitBranch,
  ASK_QUESTION: MessageSquare, GO_TO_STEP: CornerUpRight, LINK_BOT: Network,
  AB_SPLIT: GitBranch, RANDOMIZER: Shuffle, BUSINESS_HOURS_CHECK: Clock3,
  SET_VARIABLE: Braces, ADD_TAG: Tag, REMOVE_TAG: Tag, UPDATE_CONTACT: Pencil,
  SAVE_WHATSAPP_NUMBER: Save, SHEETS_ADD_ROW: Sheet, ASSIGN: UserCheck,
  AGENT_TRANSFER: Users, ADD_NOTE: FileText, NOTIFY_AGENT: Bell, SET_CHAT_STATUS: Gauge,
  CREATE_LEAD: UserPlus, MOVE_DEAL_STAGE: ArrowRightLeft, AI_RESPONSE: Sparkles,
  AI_AGENT: Brain, AI_CLASSIFY_INTENT: Wand2, AI_SUMMARIZE: FileCheck,
};
const HIDDEN_PALETTE_ACTIONS = new Set([
  "FILTER", "AI_EXTRACT_DATA", "AI_TRANSLATE", "AI_COMPLIANCE_CHECK",
  "AI_RECOMMEND", "AI_CHURN_PREDICT", "AI_ROUTE_BEST_AGENT",
]);

const ACTION_DESCRIPTIONS: Record<string, string> = {
  AI_CLASSIFY_INTENT: "Identify the intent and route with a Switch",
  AI_SUMMARIZE: "Prepare a conversation summary for the next step",
  START: "Start the chatbot", END: "Finish this path", MESSAGE: "Send text with optional variables",
  IMAGE: "Send a JPEG or PNG with a caption", VIDEO: "Send a video with a caption", AUDIO: "Send an audio file",
  DOCUMENT: "Send a PDF or other document", LOCATION: "Send a map pin", BUTTONS: "Offer up to three quick replies",
  LIST: "Offer a list of choices", CTA_URL: "Open a link with a button", SEND_FORM: "Send a published WhatsApp form",
  DELAY: "Wait before the next step", WAIT_FOR_REPLY: "Pause for a customer reply", SWITCH: "Route by a value",
  CONDITION: "Follow a path when rules match", WEBHOOK: "Call an HTTP endpoint",
  BOOK_APPOINTMENT: "Offer available times and confirm the customer’s selection",
  PAYMENT_LINK: "Send a payment link and continue once it is paid",
  LOOKUP_ORDER: "Find an order linked to this customer",
  PAYMENT: "Send a WhatsApp payment request for an order",
};
const MESSAGE_TYPES: Record<string, { label: string; defaults: Record<string, unknown> }> = {
  MESSAGE: { label: "Text", defaults: { text: "" } },
  IMAGE: { label: "Image", defaults: { mediaUrl: "", caption: "" } },
  VIDEO: { label: "Video", defaults: { mediaUrl: "", caption: "" } },
  AUDIO: { label: "Audio", defaults: { mediaUrl: "" } },
  DOCUMENT: { label: "Document", defaults: { mediaUrl: "", caption: "", filename: "" } },
  STICKER: { label: "Sticker", defaults: { mediaUrl: "" } },
  LOCATION: { label: "Location", defaults: { latitude: "", longitude: "", name: "", address: "" } },
  ASK_LOCATION: { label: "Ask for location", defaults: { question: "Please share your location.", saveAs: "location", retries: 1, retryMessage: "", timeoutSeconds: 0 } },
  CONTACT_CARD: { label: "Contact card", defaults: { contacts: [{ name: "", phone: "", email: "", organization: "" }] } },
  BUTTONS: { label: "Reply buttons", defaults: { body: "", buttons: [{ id: "btn_1", title: "Button 1" }, { id: "btn_2", title: "Button 2" }], waitForButtonReply: true } },
  LIST: { label: "List", defaults: { body: "", buttonLabel: "Menu", rows: [{ id: "row_1", title: "List 1" }, { id: "row_2", title: "List 2" }] } },
  CTA_URL: { label: "Link button", defaults: { body: "", displayText: "Open", url: "https://" } },
  CATALOG: { label: "Catalog", defaults: { body: "", thumbnailProductId: "" } },
  PRODUCT_LIST: { label: "Product list", defaults: { catalogId: "", header: "Shop with us", body: "Browse our products and add to cart:", sectionTitle: "Products", footer: "" } },
  SEND_TEMPLATE: { label: "Template", defaults: { templateName: "", languageCode: "en", bodyParams: [] } },
  SEND_FORM: { label: "WhatsApp Flow", defaults: { formId: "", body: "", ctaLabel: "Fill form", waitForSubmission: false } },
  API_CONTROLLED_MESSAGE: { label: "API-controlled message", defaults: { url: "https://", method: "GET", responsePath: "" } },
  PAYMENT: { label: "Payment", defaults: { body: "", currency: "INR", paymentConfiguration: "", items: [{ name: "", amount: 0, quantity: 1 }] } },
};
const FALLBACK_MESSAGE_TYPES = new Set(["MESSAGE", "IMAGE", "VIDEO", "AUDIO", "DOCUMENT", "STICKER", "LOCATION", "CONTACT_CARD", "BUTTONS", "LIST", "CTA_URL", "CATALOG", "PRODUCT_LIST"]);
const MEDIA_MESSAGE_KINDS: Record<string, WaMediaKind> = { IMAGE: "image", VIDEO: "video", AUDIO: "audio", DOCUMENT: "document", STICKER: "sticker" };
const stopOutsideWindow = { fallbackTemplateId: null, fallbackBodyParams: [] };
const CONDITION_OUTPUTS = [{ key: "yes", label: "Yes" }, { key: "no", label: "No" }];
const editorControl = "inline-flex min-h-8 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] px-2 text-xs font-medium text-[var(--nx-text)] transition-colors hover:bg-[var(--nx-surface-raised)] active:bg-[var(--nx-live-soft)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ag-green-strong)] aria-pressed:border-[var(--ag-green-strong)] aria-pressed:bg-[var(--nx-live-soft)] aria-pressed:text-[var(--ag-green-strong)] aria-expanded:border-[var(--ag-green-strong)] aria-expanded:bg-[var(--nx-live-soft)] aria-expanded:text-[var(--ag-green-strong)] disabled:opacity-50";
const triggerControl = "nodrag nopan grid size-7 shrink-0 place-items-center rounded-full border shadow-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current";
const triggerAddTone = "border-[#059669] bg-[#ecfdf5] text-[#065f46] hover:bg-[#d1fae5] dark:border-emerald-400 dark:bg-[#1c4938] dark:text-emerald-200 dark:hover:bg-[#285d47]";
const triggerRemoveTone = "border-[#ef4444] bg-[#fef2f2] text-[#b91c1c] hover:bg-[#fee2e2] dark:border-red-400 dark:bg-[#4a232a] dark:text-red-200 dark:hover:bg-[#623039]";
const editorField = "rounded-lg border border-[var(--nx-border-strong)] bg-[var(--nx-surface)] text-[var(--nx-text)] outline-none placeholder:text-[var(--nx-muted)] focus:border-[var(--ag-green-strong)] focus:ring-1 focus:ring-[var(--ag-green-strong)]";
const editorDialog = "m-auto max-h-[85dvh] w-[calc(100%-2rem)] overflow-y-auto rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 text-[var(--nx-text)] shadow-xl backdrop:bg-slate-950/55";
const messageToggle = "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border border-[var(--nx-border-strong)] bg-[var(--nx-surface-raised)] transition-colors before:ms-0.5 before:h-3.5 before:w-3.5 before:rounded-full before:bg-[var(--nx-muted)] before:transition-transform peer-checked:border-[var(--ag-green-strong)] peer-checked:bg-[var(--nx-live-soft)] peer-checked:before:translate-x-4 peer-checked:before:bg-[var(--ag-green-strong)] peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--ag-green-strong)] rtl:peer-checked:before:-translate-x-4";
const flowSurfaceStyle = {
  "--xy-background-color": "var(--nx-canvas)",
  "--xy-background-pattern-dots-color": "var(--nx-border-strong)",
  "--xy-edge-stroke": "var(--nx-subtle)",
  "--xy-edge-stroke-width": 1.5,
  "--xy-edge-stroke-selected": "var(--ag-green-strong)",
  "--xy-connectionline-stroke": "var(--ag-green-strong)",
  "--xy-edge-label-background-color": "var(--nx-surface)",
  "--xy-edge-label-color": "var(--nx-text)",
  "--xy-handle-border-color": "var(--nx-surface)",
  "--xy-controls-button-background-color": "var(--nx-surface)",
  "--xy-controls-button-background-color-hover": "var(--nx-live-soft)",
  "--xy-controls-button-color": "var(--nx-text)",
  "--xy-controls-button-color-hover": "var(--ag-green-strong)",
  "--xy-controls-button-border-color": "var(--nx-border)",
  "--xy-minimap-background-color": "var(--nx-surface)",
  "--xy-minimap-node-background-color": "var(--nx-border-strong)",
} as CSSProperties;

interface FlowEditorProps {
  initialNodes: NexaNode[];
  initialEdges: NexaEdge[];
  nodeTypes: NodeTypeMeta[];
  onSave: (nodes: NexaNode[], edges: NexaEdge[]) => Promise<void>;
  onTest: (triggerText: string, definition: FlowDefinition, replies?: PreviewReply[]) => Promise<FlowPreview>;
  publishAction?: (dirty: boolean, getDefinition: () => FlowDefinition) => ReactNode;
  triggerSettings?: (args: {
    start: NexaNode | undefined;
    update: (options: Record<string, unknown>) => void;
    save: () => Promise<void>;
    dirty: boolean;
    disabled: boolean;
  }) => ReactNode;
  triggerSummary?: string;
  triggerDirty?: boolean;
  cartReminderHref?: string;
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
      return [n.id, n.type, n.isEntry ?? false, config, stepName(n), n.next ?? null, n.branches ?? null];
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
  if (node.type === "CONDITION" && node.config.conditions) return CONDITION_OUTPUTS;
  if (node.type === "LOOKUP_ORDER") return [{ key: "found", label: "Found" }, { key: "not_found", label: "Not found" }];
  if (node.type === "PAYMENT_LINK") return [{ key: "paid", label: "Paid" }, { key: "unpaid", label: "Not paid" }];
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

type ConnectedOutput = string | null;

function NexaNodeCard({
  id,
  data,
  selected,
}: {
  id: string;
  data: {
    label: string; action: string; type: string; category?: string; isEntry?: boolean; subtitle?: string; choices?: string[]; outputs?: BranchOutput[];
    stats?: { reached: number; stopped: number };
    inPreview?: boolean;
    canAddTriggerStep?: boolean;
    addingTriggerStep?: boolean;
    beginConnectedAdd?: (button: HTMLButtonElement) => void;
  };
  selected: boolean;
}) {
  const updateNodeInternals = useUpdateNodeInternals();
  const outputs = data.outputs;
  const Icon = ACTION_ICONS[data.type] ?? Workflow;
  useEffect(() => {
    updateNodeInternals(id);
  }, [id, outputs, updateNodeInternals]);

  return (
    <div
      data-selected={selected}
      data-preview-visited={data.inPreview || undefined}
      className={`w-[184px] rounded-xl border-2 text-[var(--nx-text)] shadow-sm transition-colors group-focus-visible:outline group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-[var(--ag-green-strong)] ${
        selected || data.inPreview ? "border-[var(--ag-green-strong)] bg-[var(--nx-live-soft)]" : "border-[var(--nx-border-strong)] bg-[var(--nx-surface)]"
      }`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!h-3 !w-3 !bg-[var(--nx-subtle)]"
      />
      <div className="flex items-center gap-2 px-2.5 pt-2.5">
          <span
            className={`grid h-6 w-6 shrink-0 place-items-center rounded-md ${GROUP_TONES[data.category ?? ""] ?? "bg-[var(--nx-live-soft)] text-[var(--ag-green-strong)]"}`}
          >
            <Icon aria-hidden="true" className="h-3.5 w-3.5" />
          </span>
          <span title={data.action} className="min-w-0 flex-1 truncate text-xs font-semibold">{data.action}</span>
          {data.isEntry && (
            <span className="text-[10px] font-medium text-[var(--ag-green-strong)]">
              Entry
            </span>
          )}
      </div>
      <div className="px-2.5 py-2 text-xs">

        {data.stats && (
          <div className="mt-1 flex gap-1 text-[10px]" aria-label={`${data.stats.reached} sessions reached this step, ${data.stats.stopped} stopped here`}>
            <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-semibold text-emerald-800">{data.stats.reached} reached</span>
            {data.stats.stopped > 0 && <span className="rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-800">{data.stats.stopped} stopped</span>}
          </div>
        )}
        {data.subtitle && (
          <div className="mt-1 line-clamp-2 break-words text-[var(--nx-text)]">{data.subtitle}</div>
        )}
      </div>
      {data.choices?.length && !outputs ? <div className="border-t border-[var(--nx-border)] px-3 py-2 space-y-1">{data.choices.map((choice, i) => <div key={i} className="rounded border border-[var(--nx-border)] px-2 py-1 text-xs">{choice}</div>)}</div> : null}
      {outputs ? (
        <div className="border-t border-[var(--nx-border)] px-3 py-1 text-right text-xs text-[var(--nx-text)]">
          {outputs.map((output) => (
            <div key={output.key} className="relative py-1 pr-2">
              {output.label}
              <Handle type="source" id={output.key} position={Position.Right}
                aria-label={`Connect ${output.label}`} className="!-right-3 !h-3 !w-3 !bg-[var(--nx-live)]" />
            </div>
          ))}
        </div>
      ) : (<>
        <Handle
          type="source"
          position={Position.Right}
          isConnectable={data.type !== "END" && data.type !== "LINK_BOT"}
          className="!h-3 !w-3 !bg-[var(--nx-live)]"
        />
        {data.canAddTriggerStep && (
          <button type="button" aria-label="Add step after trigger" aria-pressed={Boolean(data.addingTriggerStep)}
            title={data.addingTriggerStep ? "Cancel adding a step" : "Add step after trigger"}
            className={`${triggerControl} absolute -right-9 top-1/2 z-10 -translate-y-1/2 ${data.addingTriggerStep ? triggerRemoveTone : triggerAddTone}`}
            onClick={(event) => { event.stopPropagation(); data.beginConnectedAdd?.(event.currentTarget); }}
            onKeyDown={(event) => event.stopPropagation()}>
            {data.addingTriggerStep ? <X aria-hidden="true" className="size-4" /> : <Plus aria-hidden="true" className="size-4" />}
          </button>
        )}
      </>)}
    </div>
  );
}

const nodeTypes: NodeTypes = { nexa: NexaNodeCard };

type EditableFlowEdge = RFEdge<{
  description: string;
  inserting: boolean;
  insert: (button: HTMLButtonElement) => void;
  disconnect: () => void;
}>;

function FlowConnection({ id, markerEnd, style, label, data, ...position }: EdgeProps<EditableFlowEdge>) {
  const [path, x, y] = getBezierPath(position);
  return <>
    <BaseEdge id={id} path={path} markerEnd={markerEnd} style={style} />
    {(data || label) && <EdgeLabelRenderer>
      <div className={`nodrag nopan absolute z-[1001] flex items-center gap-1 ${data ? "pointer-events-auto" : "pointer-events-none"}`} style={{ transform: `translate(-50%, -50%) translate(${x}px, ${y}px)` }}>
        {label && <span className="rounded bg-[var(--nx-surface)] px-1 text-[10px] text-[var(--nx-muted)]">{label}</span>}
        {data && <>
          <button type="button" className={`${triggerControl} ${data.inserting ? triggerRemoveTone : triggerAddTone}`} aria-label={`${data.inserting ? "Cancel inserting a step between" : "Insert step between"} ${data.description}`} onClick={(event) => { event.stopPropagation(); data.insert(event.currentTarget); }}>
            {data.inserting ? <X size={16} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
          </button>
          <button type="button" className={`${triggerControl} ${triggerRemoveTone}`} aria-label={`Disconnect ${data.description}`} onClick={(event) => { event.stopPropagation(); data.disconnect(); }}><X size={16} aria-hidden="true" /></button>
        </>}
      </div>
    </EdgeLabelRenderer>}
  </>;
}

const edgeTypes = { editable: FlowConnection };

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

function stepName(node: NexaNode) {
  const name = (node.config._editor as { name?: unknown } | undefined)?.name;
  return typeof name === "string" ? name : "";
}

/** How a step reads in a "go to" list: its own name, or what it does plus its text. */
function stepOption(node: NexaNode) {
  const action = node.type.toLowerCase().replaceAll("_", " ");
  return stepName(node) || `${action.charAt(0).toUpperCase()}${action.slice(1)} · ${makeSubtitle(node) || node.id}`;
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
  if (node.type === "PAYMENT_LINK") return c.amount ? `₹${String(c.amount)} · waits until paid` : "enter an amount";
  if (node.type === "BOOK_APPOINTMENT") return `next ${Number(c.days ?? 7)} days · holds, then confirms`;
  if (node.type === "SET_CHAT_STATUS") return c.status === "done" ? "Mark done" : "Mark open";
  if (node.type === "MOVE_DEAL_STAGE" && typeof c.status === "string") return `→ ${c.status}`;
  if (node.type === "ASSIGN") return c.mode === "team" ? "Team round-robin" : c.mode === "agent" ? "Specific agent" : "Next available agent";
  if (node.type === "CONDITION") {
    if (node.config.conditions) {
      const groups = readConditionGroups(node.config.conditions).groups.length;
      return `${groups} ${groups === 1 ? "group" : "groups"}`;
    }
    const rules = c.rules as unknown[] | undefined;
    return `${rules?.length ?? 0} rule(s)`;
  }
  return undefined;
}

function makeChoices(node: NexaNode): string[] | undefined {
  if (node.type === "LIST" && Array.isArray(node.config.rows)) return node.config.rows.map((row, index) => typeof row.title === "string" && row.title.trim() ? row.title : `List ${index + 1}`);
  if (node.type === "BUTTONS") return configuredButtons(node.config).map((button, index) => button.title?.trim() || `Button ${index + 1}`);
  return undefined;
}

function makeCanvasNode(node: NexaNode, action: string, position: EditorPosition, selected = false): RFNode {
  const title = stepName(node).trim() || action;
  return {
    id: node.id,
    type: "nexa",
    className: "group",
    ariaLabel: `${title}: ${node.id}`,
    deletable: node.type !== "START",
    position,
    selected,
    data: {
      label: node.id,
      action: title,
      type: node.type,
      isEntry: node.isEntry,
      subtitle: makeSubtitle(node),
      choices: makeChoices(node),
      outputs: branchOutputs(node),
    },
  };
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
      if (n.type === "CONDITION" && n.next && !n.branches?.no) {
        implicit.push({ id: `next_${n.id}_${n.next}`, source: n.id, sourceHandle: "no", target: n.next, markerEnd: { type: MarkerType.ArrowClosed } });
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
  triggerSettings,
  triggerSummary,
  triggerDirty = false,
  cartReminderHref,
  stepStats,
}: FlowEditorProps) {
  const { dark } = usePortalAppearance();
  const actionLabels = useMemo(() => new Map(availableNodeTypes.map(({ type, label }) => [type, label])), [availableNodeTypes]);
  const actionCategories = useMemo(() => new Map(availableNodeTypes.map(({ type, category }) => [type, category])), [availableNodeTypes]);
  const [nexaNodes, setNexaNodes] = useState<NexaNode[]>(initialNodes);
  const [rfNodes, setRfNodes] = useState<RFNode[]>(() => {
    // Templates and AI drafts arrive without positions, so lay those out in reading order.
    const arranged = tidyLayout(initialNodes, initialEdges);
    return initialNodes.map((node) => makeCanvasNode(
      node, actionLabels.get(node.type) ?? node.type, getNodePosition(node, arranged[node.id]),
    ));
  });
  const [rfEdges, setRfEdges] = useState<RFEdge[]>(() =>
    toRFEdges(initialEdges, initialNodes),
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showTrigger, setShowTrigger] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState("");
  const [stepQuery, setStepQuery] = useState("");
  const [connectedAdd, setConnectedAdd] = useState<{ id: string; output: string | null; edgeId?: string } | null>(null);
  const addingAfterId = connectedAdd?.id ?? null;
  const addingAfterOutput = connectedAdd?.output ?? null;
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
  const editorRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const connectedAddButtonRef = useRef<HTMLButtonElement | null>(null);
  const triggerButtonRef = useRef<HTMLButtonElement>(null);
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
  const [historyPosition, setHistoryPosition] = useState({ index: -1, length: 0 });
  const clipboard = useRef<NexaNode | null>(null);
  const [hasClipboard, setHasClipboard] = useState(false);
  const [problems, setProblems] = useState<FlowProblem[] | null>(null);
  const checkDialogRef = useRef<HTMLDialogElement>(null);
  const [showStats, setShowStats] = useState(false);
  const [showConnectionHint, setShowConnectionHint] = useState(true);
  const [openDialog, setOpenDialog] = useState<"check" | "find" | "test" | null>(null);
  const messageDrafts = useRef(new Map<string, Map<string, Record<string, unknown>>>());
  const messageTypes = useMemo(() => Object.entries(MESSAGE_TYPES).filter(([type]) => actionLabels.has(type)), [actionLabels]);

  const selectedNode = useMemo(
    () => nexaNodes.find((n) => n.id === selectedId) ?? null,
    [nexaNodes, selectedId],
  );
  const startNode = nexaNodes.find((node) => node.type === "START" && node.isEntry) ?? nexaNodes.find((node) => node.type === "START");
  const triggerOpen = showTrigger || Boolean(startNode && selectedId === startNode.id);
  const selectedNextId = selectedNode ? rfEdges.find((edge) => edge.source === selectedNode.id)?.target ?? "" : "";
  const query = paletteQuery.trim().toLowerCase();
  const visibleNodeTypes = availableNodeTypes.filter((node) => !HIDDEN_PALETTE_ACTIONS.has(node.type) && (node.type !== "START" || (!startNode && !connectedAdd)) && `${node.label} ${node.type}`.toLowerCase().includes(query));
  const showCartReminder = cartReminderHref && "abandoned cart reminder shopify commerce".includes(query);
  const beginConnectedAdd = useCallback((nodeId: string, output: ConnectedOutput = null, button?: HTMLButtonElement, edgeId?: string) => {
    connectedAddButtonRef.current = button ?? null;
    setPaletteQuery("");
    if (connectedAdd?.id === nodeId && connectedAdd.output === output && connectedAdd.edgeId === edgeId) {
      setConnectedAdd(null);
    } else {
      setConnectedAdd({ id: nodeId, output, edgeId });
      paletteSearchRef.current?.focus();
    }
  }, [connectedAdd]);
  const previewPath = useMemo(() => preview?.steps.map((step) => step.nodeId) ?? [], [preview]);
  const canvasNodes = useMemo(() => {
    const byId = new Map(nexaNodes.map((node) => [node.id, node]));
    const canAddTriggerStep = !rfEdges.some(({ source }) => source === startNode?.id);
    return rfNodes.map((canvasNode) => {
      const node = byId.get(canvasNode.id);
      if (!node) return canvasNode;
      const isTrigger = node.id === startNode?.id;
      return {
        ...canvasNode,
        data: {
          ...canvasNode.data,
          category: actionCategories.get(node.type),
          inPreview: previewPath.includes(node.id),
          ...(isTrigger && triggerSummary ? { subtitle: triggerSummary } : {}),
          canAddTriggerStep: isTrigger && canAddTriggerStep,
          addingTriggerStep: isTrigger && connectedAdd?.id === node.id && !connectedAdd.edgeId,
          // eslint-disable-next-line react-hooks/refs -- runs only on click; no ref is read while rendering
          beginConnectedAdd: isTrigger ? (button: HTMLButtonElement) => beginConnectedAdd(node.id, null, button) : undefined,
        },
      };
    });
  }, [actionCategories, beginConnectedAdd, connectedAdd, nexaNodes, previewPath, rfEdges, rfNodes, startNode?.id, triggerSummary]);
  const matchingSteps = useMemo(() => {
    const search = stepQuery.trim().toLowerCase();
    return nexaNodes.map((node) => ({
      node,
      label: actionLabels.get(node.type) ?? node.type,
      subtitle: makeSubtitle(node),
      choices: makeChoices(node),
    })).filter(({ node, label, subtitle }) => [node.id, node.type, label, stepName(node), subtitle, node.config.text, node.config.body]
      .some((value) => typeof value === "string" && value.toLowerCase().includes(search)));
  }, [actionLabels, nexaNodes, stepQuery]);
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
      setHistoryPosition({ index: h.index, length: h.list.length });
    }, 350);
    return () => clearTimeout(timer);
  }, [nexaNodes, rfNodes, rfEdges]);

  const canUndo = historyPosition.index > 0;
  const canRedo = historyPosition.index < historyPosition.length - 1;

  const applySnapshot = useCallback((snap: EditorSnapshot) => {
    restoringHistory.current = true;
    setNexaNodes(snap.nexa);
    setRfNodes(snap.nodes);
    setRfEdges(snap.edges);
    setSelectedId(null);
    setConnectedAdd(null);
    setHistoryPosition({ index: history.current.index, length: history.current.list.length });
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

  const duplicateNode = useCallback((source: NexaNode | null) => {
    if (!source || !availableNodeTypes.some((t) => t.type === source.type)) return;
    nodeCounter.current += 1;
    const newId = `n_${nodeCounter.current}_${Date.now().toString(36)}`;
    const original = rfNodes.find((n) => n.id === source.id);
    const position = placeNode(original ? { x: original.position.x + 40, y: original.position.y + 40 } : { x: 120, y: 120 }, rfNodes);
    const config = JSON.parse(JSON.stringify(source.config)) as Record<string, unknown>;
    config._editor = { ...(config._editor as object | undefined), position };
    // A pasted step starts unconnected; outputs are wired again by the user.
    const copy: NexaNode = { id: newId, type: source.type, config };
    setNexaNodes((p) => [...p, copy]);
    setRfNodes((p) => [
      ...p.map((node) => (node.selected ? { ...node, selected: false } : node)),
      makeCanvasNode(copy, actionLabels.get(copy.type) ?? copy.type, position, true),
    ]);
    setSelectedId(newId);
    markDirty();
  }, [actionLabels, availableNodeTypes, markDirty, rfNodes]);

  const pasteClipboard = useCallback(() => duplicateNode(clipboard.current), [duplicateNode]);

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
    setOpenDialog("check");
  }, [nexaNodes, rfEdges, rfNodes]);

  // Keyboard shortcuts on the canvas: Ctrl/Cmd+Z, Shift+Ctrl/Cmd+Z (or Ctrl+Y), Ctrl/Cmd+C, Ctrl/Cmd+V.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.closest("input, textarea, select, [contenteditable=true]") || target.closest("dialog"))) return;
      if (!editorRef.current?.contains(target) && target !== document.body) return;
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
    const safeChanges = changes.filter((change) => change.type !== "remove" ||
      !nexaNodes.some((node) => node.id === change.id && node.type === "START"));
    setRfNodes((nodes) => applyNodeChanges(safeChanges, nodes));
    for (const change of safeChanges) {
      if (change.type === "select") {
        setSelectedId((id) => change.selected ? change.id : id === change.id ? null : id);
      }
    }
    const removed = new Set(safeChanges.flatMap((change) => change.type === "remove" ? [change.id] : []));
    if (removed.size > 0) {
      const remaining = removeNodeRoutingReferences(nexaNodes, removed);
      setNexaNodes(remaining);
      const byId = new Map(remaining.map((node) => [node.id, node]));
      setRfNodes((nodes) => nodes.map((canvasNode) => {
        const node = byId.get(canvasNode.id);
        return node ? { ...canvasNode, data: { ...canvasNode.data, subtitle: makeSubtitle(node),
      choices: makeChoices(node), outputs: branchOutputs(node) } } : canvasNode;
      }));
      setRfEdges((edges) => edges.filter((edge) => !removed.has(edge.source) && !removed.has(edge.target)));
      setSelectedId((id) => id && removed.has(id) ? null : id);
      setConnectedAdd((state) => state && removed.has(state.id) ? null : state);
    }
    if (removed.size > 0 || safeChanges.some((change) => change.type === "position")) markDirty();
  }, [markDirty, nexaNodes]);

  const onEdgesChange = useCallback((changes: EdgeChange[]) => {
    setRfEdges((edges) => applyEdgeChanges(changes, edges));
    if (changes.some((change) => change.type === "remove")) markDirty();
  }, [markDirty]);

  const canvasEdges = useMemo(() => {
    const nodeNames = new Map(rfNodes.map((node) => [node.id, String(node.data.action ?? node.id)]));
    const startEdge = rfEdges.find((edge) => edge.source === startNode?.id);
    return rfEdges.map((edge): EditableFlowEdge => {
      const source = nodeNames.get(edge.source) ?? edge.source;
      const target = nodeNames.get(edge.target) ?? edge.target;
      const followed = previewPath.some((nodeId, index) => nodeId === edge.source && previewPath[index + 1] === edge.target);
      return { ...edge, ...(followed && { style: { ...edge.style, stroke: "var(--ag-green-strong)", strokeWidth: 3 } }),
        type: "editable", ariaLabel: `Connection from ${source} to ${target}`,
        data: edge.id === startEdge?.id ? {
          description: `${source} and ${target}`,
          inserting: connectedAdd?.edgeId === edge.id,
          insert: (button) => beginConnectedAdd(edge.source, edge.sourceHandle ?? null, button, edge.id),
          disconnect: () => {
            if (connectedAdd?.edgeId === edge.id) setConnectedAdd(null);
            onEdgesChange([{ id: edge.id, type: "remove" }]);
            canvasRef.current?.focus();
          },
        } : undefined,
      };
    });
  }, [beginConnectedAdd, connectedAdd?.edgeId, onEdgesChange, previewPath, rfEdges, rfNodes, startNode?.id]);

  const isValidConnection = useCallback((connection: Connection | RFEdge) => {
    const source = nexaNodes.find((node) => node.id === connection.source);
    if (!source || connection.source === connection.target) return false;
    const outputs = branchOutputs(source);
    return outputs ? outputs.some(({ key }) => key === connection.sourceHandle) : canSetNext(source);
  }, [nexaNodes]);

  const onConnect = useCallback(({ source, target, sourceHandle }: Connection) => {
    setRfEdges((edges) => connectNext(edges, source, target, sourceHandle));
    setConnectedAdd(null);
    markDirty();
  }, [markDirty]);

  const addNodeOfType = useCallback(
    (type: string, dropPosition?: EditorPosition) => {
      if (!availableNodeTypes.some((node) => node.type === type)) return;
      if (type === "START" && (startNode || addingAfterId)) return;
      nodeCounter.current += 1;
      const newId = `n_${nodeCounter.current}_${Date.now().toString(36)}`;
      const extraDefaults: Record<string, Record<string, unknown>> = {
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
        PAYMENT_LINK: { amount: "", description: "", timeoutMinutes: 1440 },
        LOOKUP_ORDER: { orderReference: "", saveAs: "order" },
        BOOK_APPOINTMENT: { question: "Choose a time that suits you.", serviceId: "", days: 7, timeoutMinutes: 60 },
      };
      const defaultConfig: Record<string, unknown> = MESSAGE_TYPES[type]?.defaults ?? extraDefaults[type] ?? (
        type === "CREATE_LEAD"
              ? { title: "New lead from workflow" }
              : type === "ADD_TAG"
                ? { tag: "" }
                : type === "DELAY"
                  ? { seconds: 60 }
                  : type === "CONDITION"
                    ? { conditions: { mode: "all", groups: [newConditionGroup()] } }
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
          : {});
      const source = nexaNodes.find((node) => node.id === addingAfterId);
      const allowsConnection = source && (addingAfterOutput ? branchOutputs(source)?.some(({ key }) => key === addingAfterOutput) : canSetNext(source));
      const originalEdge = rfEdges.find((edge) => edge.source === source?.id && (edge.sourceHandle ?? null) === addingAfterOutput);
      const inserting = originalEdge && originalEdge.id === connectedAdd?.edgeId ? originalEdge : undefined;
      const attachAfter = source && allowsConnection && (!originalEdge || inserting) && (!connectedAdd?.edgeId || inserting)
        ? rfNodes.find((node) => node.id === source.id)
        : undefined;
      if (addingAfterId && !attachAfter) {
        setConnectedAdd(null);
        return;
      }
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
        config: { ...defaultConfig, ...(FALLBACK_MESSAGE_TYPES.has(type) ? stopOutsideWindow : {}), _editor: { position } },
        isEntry: type === "START" && !nexaNodes.some((n) => n.isEntry || n.type === "START"),
      };
      if (inserting && !canSetNext(newNode)) {
        setSaveError("Choose a step with a next connection to insert between these steps.");
        return;
      }
      setSaveError(null);
      setNexaNodes((p) => [...p, newNode]);
      setRfNodes((p) => [
        ...p.map((node) => node.selected ? { ...node, selected: false } : node),
        makeCanvasNode(newNode, actionLabels.get(type) ?? type, position, true),
      ]);
      if (attachAfter) {
        setRfEdges((edges) => {
          const next = connectNext(edges, attachAfter.id, newId, addingAfterOutput).map((edge) =>
            inserting && edge.source === attachAfter.id && edge.target === newId ? { ...edge, label: inserting.label } : edge,
          );
          return inserting ? connectNext(next, newId, inserting.target) : next;
        });
      }
      setConnectedAdd(null);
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
    [actionLabels, addingAfterId, addingAfterOutput, availableNodeTypes, connectedAdd?.edgeId, markDirty, nexaNodes, rfEdges, rfInstance, rfNodes, startNode],
  );

  const onNodeClick = useCallback((_: unknown, node: RFNode) => {
    setShowTrigger(false);
    setConnectedAdd(null);
    setSelectedId(node.id);
  }, []);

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
    let dropBranches = false;
    if (["BUTTONS", "AB_SPLIT", "RANDOMIZER", "ASK_QUESTION", "ASK_LOCATION", "WEBHOOK", "BOOK_APPOINTMENT", "LOOKUP_ORDER", "PAYMENT_LINK", "CONDITION"].includes(selectedNode.type)) {
      setRfEdges((edges) => edges.filter((edge) => edge.source !== nextNode.id ||
        (outputs ? outputs.some(({ key }) => key === edge.sourceHandle) : !edge.sourceHandle)));
      if (!outputs && (isReplyBranchNode(selectedNode) || selectedNode.type === "WEBHOOK" || selectedNode.type === "CONDITION")) dropBranches = true;
    }
    updateNode(dropBranches ? { ...nextNode, branches: undefined } : nextNode);
  }

  function updateNode(nextNode: NexaNode) {
    const action = stepName(nextNode).trim() || actionLabels.get(nextNode.type) || nextNode.type;
    setNexaNodes((prev) =>
      prev.map((n) => (n.id === nextNode.id ? nextNode : n)),
    );
    setRfNodes((prev) =>
      prev.map((rn) =>
        rn.id === nextNode.id
          ? {
              ...rn,
              ariaLabel: `${action}: ${nextNode.id}`,
              data: {
                ...(rn.data as object),
                action,
                type: nextNode.type,
                subtitle: makeSubtitle(nextNode),
                choices: makeChoices(nextNode),
                outputs: branchOutputs(nextNode),
              },
            }
          : rn,
      ),
    );
    markDirty();
  }

  function changeMessageType(type: string) {
    const selected = selectedNode;
    if (!selected || selected.type === type || !actionLabels.has(type) || !MESSAGE_TYPES[type]) return;
    const outgoing = rfEdges.filter((edge) => edge.source === selected.id);
    const hasNext = outgoing.some((edge) => !edge.sourceHandle);
    const previousDrafts = messageDrafts.current.get(selected.id) ?? new Map<string, Record<string, unknown>>();
    const config = { ...(previousDrafts.get(type) ?? {
      ...MESSAGE_TYPES[type].defaults,
      ...(FALLBACK_MESSAGE_TYPES.has(type) ? stopOutsideWindow : {}),
    }), _editor: selected.config._editor };
    if (type === "BUTTONS" && hasNext) Object.assign(config, { waitForButtonReply: false });
    const converted = { ...selected, type, config, next: undefined, branches: undefined };
    const outputs = branchOutputs(converted);
    const isCompatible = (edge: RFEdge) => edge.source !== selected.id ||
      (outputs ? outputs.some(({ key }) => edge.sourceHandle === key) : !edge.sourceHandle && canSetNext(converted));
    if (outgoing.some((edge) => !isCompatible(edge)) && !confirm("Changing the message type removes incompatible outgoing paths. Continue?")) return;
    const { _editor, ...savedConfig } = selected.config;
    previousDrafts.set(selected.type, savedConfig);
    messageDrafts.current.set(selected.id, previousDrafts);
    setRfEdges((edges) => edges.filter(isCompatible));
    setConnectedAdd(null);
    updateNode(converted);
  }

  function deleteSelectedNode() {
    if (!selectedNode || selectedNode.type === "START") return false;
    const name = stepName(selectedNode).trim() || actionLabels.get(selectedNode.type) || selectedNode.id;
    if (!confirm(`Delete "${name}" and its connections?`)) return false;
    onNodesChange([{ id: selectedNode.id, type: "remove" }]);
    return true;
  }

  function onCanvasKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.defaultPrevented || event.repeat || event.altKey || event.metaKey || event.ctrlKey ||
      (event.key !== "Delete" && event.key !== "Backspace")) return;
    const target = event.target;
    if (!(target instanceof Element) || target.closest("input, textarea, select, [contenteditable]:not([contenteditable=false]), button, dialog, a")) return;
    const focusedNode = target.closest(".react-flow__node");
    if (focusedNode?.getAttribute("data-id") === selectedId && selectedNode?.type !== "START") {
      event.preventDefault();
      if (deleteSelectedNode()) canvasRef.current?.focus();
      return;
    }
    const selectedEdge = target.closest(".react-flow__edge.selected");
    const edge = rfEdges.find(({ id }) => id === selectedEdge?.getAttribute("data-id"));
    if (!edge) return;
    event.preventDefault();
    if (connectedAdd?.edgeId === edge.id) setConnectedAdd(null);
    onEdgesChange([{ type: "remove", id: edge.id }]);
    canvasRef.current?.focus();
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

  const readiness = useMemo(() => {
    const edges = fromRFEdges(rfEdges);
    return checkFlow(syncNodeRoutingFromEdges(fromRFNodes(rfNodes, nexaNodes), edges), edges);
  }, [nexaNodes, rfEdges, rfNodes]);
  const errorCount = readiness.filter(problem => problem.severity === "error").length;
  const selectedProblem = readiness.find(problem => problem.nodeId === selectedId);

  function focusCanvasStep(id: string) {
    setConnectedAdd(null);
    setSelectedId(id);
    setRfNodes((nodes) => nodes.map((node) => node.selected === (node.id === id) ? node : { ...node, selected: node.id === id }));
    setRfEdges((edges) => edges.map((edge) => edge.selected ? { ...edge, selected: false } : edge));
    findStepDialogRef.current?.close();
    void rfInstance?.fitView({ nodes: [{ id }], maxZoom: 1 });
  }

  function clearCanvasSelection() {
    setShowTrigger(false);
    setSelectedId(null);
    setConnectedAdd(null);
    setRfNodes((nodes) => nodes.map((node) => node.selected ? { ...node, selected: false } : node));
  }

  function cancelConnectedAdd() {
    setConnectedAdd(null);
    const button = connectedAddButtonRef.current;
    connectedAddButtonRef.current = null;
    if (button?.isConnected) button.focus();
  }

  function closeTriggerSettings() {
    clearCanvasSelection();
    triggerButtonRef.current?.focus();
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

  function resetTest() {
    previewSession.current = null;
    setPreview(null);
    setPreviewTextReply("");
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
    <section ref={editorRef} aria-label="Chatbot canvas" className="flex min-h-0 flex-col gap-2 xl:flex-1">
      <div role="group" aria-label="Chatbot builder controls" className="nx-scroll sticky top-0 z-10 flex min-w-0 shrink-0 items-center gap-1 overflow-x-auto overscroll-x-contain rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-1.5 xl:flex-wrap xl:overflow-visible [&>button]:!min-h-8 [&>button]:!px-2 [&>button]:!text-xs">
        {triggerSettings && <button ref={triggerButtonRef} type="button" aria-expanded={triggerOpen} onClick={() => {
          if (triggerOpen) clearCanvasSelection();
          else if (startNode) focusCanvasStep(startNode.id);
          else setShowTrigger(true);
        }} className={editorControl}><Play aria-hidden="true" className="h-4 w-4" /> Trigger settings</button>}
        <button type="button" onClick={() => { setConnectedAdd(null); setPaletteQuery(""); paletteSearchRef.current?.focus(); }} className={editorControl}>
          <Plus aria-hidden="true" className="h-4 w-4" /> Add step
        </button>
        <button type="button" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!canUndo} onClick={undo} className={editorControl}>
          <Undo2 aria-hidden="true" className="h-4 w-4" />
        </button>
        <button type="button" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={!canRedo} onClick={redo} className={editorControl}>
          <Redo2 aria-hidden="true" className="h-4 w-4" />
        </button>
        <button type="button" aria-label="Copy step" title="Copy the selected step (Ctrl+C)" disabled={!selectedNode || selectedNode.type === "START"} onClick={copySelected} className={editorControl}>
          <Copy aria-hidden="true" className="h-4 w-4" />
        </button>
        <button type="button" aria-label="Paste step" title="Paste (Ctrl+V)" disabled={!hasClipboard} onClick={pasteClipboard} className={editorControl}>
          <ClipboardPaste aria-hidden="true" className="h-4 w-4" />
        </button>
        <button type="button" aria-label="Tidy up" title="Tidy up (auto-layout)" disabled={rfNodes.length === 0} onClick={tidyUp} className={editorControl}>
          <LayoutGrid aria-hidden="true" className="h-4 w-4" />
        </button>
        <button type="button" onClick={runCheck} disabled={rfNodes.length === 0} aria-haspopup="dialog" aria-expanded={openDialog === "check"} className={editorControl}>
          <ListChecks aria-hidden="true" className="h-4 w-4" /> Check
        </button>
        {stepStats && (
          <button type="button" aria-pressed={showStats} onClick={() => setShowStats((v) => !v)}
            title="Sessions per step, from the latest 1,000 sessions"
            className={editorControl}>
            <BarChart3 aria-hidden="true" className="h-4 w-4" /> Stats
          </button>
        )}
        <button
          type="button"
          aria-label="Find a step"
          aria-haspopup="dialog"
          aria-expanded={openDialog === "find"}
          title="Find a step"
          disabled={rfNodes.length === 0}
          onClick={() => {
            setStepQuery("");
            findStepDialogRef.current?.showModal();
            setOpenDialog("find");
            findStepInputRef.current?.focus();
          }}
          className={editorControl}
        >
          <Search aria-hidden="true" className="h-4 w-4" />
        </button>
        <button
          type="button"
          aria-label="Test chatbot"
          aria-haspopup="dialog"
          aria-expanded={openDialog === "test"}
          disabled={rfNodes.length === 0}
          onClick={() => {
            resetTest();
            previewDialogRef.current?.showModal();
            setOpenDialog("test");
          }}
          className={`sm:ms-auto ${editorControl}`}
        >
          <FlaskConical aria-hidden="true" className="h-4 w-4" /> Test
        </button>
        <button
          type="button"
          onClick={handleSave}
          disabled={saving || (!dirty && !triggerDirty)}
          className={editorControl}
        >
          <Save aria-hidden="true" className="h-4 w-4" /> {saving ? "Saving…" : "Save draft"}
        </button>
        {readiness.length > 0 && <button type="button" onClick={runCheck} aria-haspopup="dialog"
          className={`${editorControl} ${errorCount ? "nx-action-danger" : "text-[var(--nx-warning)]"}`}>
          <AlertTriangle aria-hidden="true" size={16} /> {errorCount ? `${errorCount} to fix` : `${readiness.length} to review`}
        </button>}
        {publishAction?.(dirty || saving, getDefinition)}
        <span role="status" className={`shrink-0 whitespace-nowrap rounded-full px-2 py-1 text-[11px] font-medium ${dirty || triggerDirty ? "bg-amber-100 text-amber-800" : "bg-emerald-50 text-emerald-800"}`}>
          {dirty || triggerDirty ? "Unsaved changes" : "Draft up to date"}
        </span>
        {saveError && <span role="alert" className="rounded-md bg-red-50 px-2 py-1 text-xs text-red-700">{saveError}</span>}
      </div>
      <div className="grid min-w-0 gap-2 xl:min-h-0 xl:flex-1 xl:grid-rows-[minmax(0,1fr)] xl:grid-cols-[14rem_minmax(0,1fr)_21rem]">
      {/* Left palette */}
      <aside aria-label="Bot actions" className="flex max-h-40 min-h-0 flex-col overflow-hidden rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] xl:max-h-none">
        <div className="border-b border-[var(--nx-border)] p-2">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold text-[var(--nx-text)]">Bot actions</h2>
            {addingAfterId && <button type="button" onClick={cancelConnectedAdd} aria-label="Cancel connected add" title="Cancel connected add" className="grid size-7 shrink-0 place-items-center rounded-lg text-[var(--nx-text)] hover:bg-[var(--nx-control-selected)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ag-green-strong)]"><X aria-hidden="true" className="size-4" /></button>}
          </div>
          <div className="relative">
            <Search aria-hidden="true" className="pointer-events-none absolute inset-y-0 start-2.5 my-auto h-4 w-4 text-[var(--nx-muted)]" />
            <input ref={paletteSearchRef} type="search" aria-label="Search bot actions" placeholder="Find an action"
              value={paletteQuery} onChange={(event) => setPaletteQuery(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Escape" && connectedAdd) { event.preventDefault(); cancelConnectedAdd(); } }}
              className={`min-h-9 w-full scroll-mt-48 ps-8 pe-2 text-sm ${editorField}`} />
          </div>
          {addingAfterId && (
            <p role="status" className="mt-2 rounded-lg border border-[var(--nx-control-selected-border)] bg-[var(--nx-live-soft)] px-2 py-1.5 text-xs text-[var(--nx-text)]">Choose an action to connect.</p>
          )}
        </div>
        <div className="space-y-2 overflow-y-auto p-1.5">
            {PALETTE_GROUP_ORDER.flatMap((group) => {
              const inGroup = visibleNodeTypes.filter((nt) => (nt.category ?? "Other") === group ||
                (group === "Other" && !PALETTE_GROUP_ORDER.includes(nt.category ?? "Other")));
              if (!inGroup.length && !(group === "Commerce" && showCartReminder)) return [];
              const GroupIcon = GROUP_ICONS[group as keyof typeof GROUP_ICONS] ?? Workflow;
              return <div key={group} className="space-y-0.5">
                <h3 className="flex items-center gap-1.5 px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--nx-muted)]">
                  <GroupIcon aria-hidden="true" className="h-3 w-3 text-[var(--ag-green-strong)]" />{group}
                </h3>
                {inGroup.map((nt) => {
                  const Icon = ACTION_ICONS[nt.type] ?? GroupIcon;
                  return <button key={nt.type} type="button" draggable aria-label={nt.label}
                    title={ACTION_DESCRIPTIONS[nt.type] ? `${nt.label}: ${ACTION_DESCRIPTIONS[nt.type]}` : nt.label}
                    onDragStart={(event) => {
                      event.dataTransfer.setData("application/reactflow", nt.type);
                      event.dataTransfer.effectAllowed = "move";
                    }}
                    onClick={() => addNodeOfType(nt.type)}
                    className="flex min-h-9 w-full cursor-grab items-center gap-2 rounded-lg px-2 py-1 text-start text-[var(--nx-text)] transition-colors hover:bg-[var(--nx-surface-raised)] active:cursor-grabbing active:bg-[var(--nx-live-soft)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ag-green-strong)]">
                    <span className={`grid size-6 shrink-0 place-items-center rounded-md ${GROUP_TONES[group] ?? GROUP_TONES.Data}`}><Icon aria-hidden="true" className="size-3.5" /></span>
                    <span className="min-w-0">
                      <span className="block whitespace-normal text-left text-xs font-medium">{nt.label}</span>
                      {ACTION_DESCRIPTIONS[nt.type] && <span className="sr-only">{ACTION_DESCRIPTIONS[nt.type]}</span>}
                    </span>
                  </button>;
                })}
                {group === "Commerce" && showCartReminder && (
                  <Link href={cartReminderHref} target="_blank" rel="noreferrer" className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-start text-[var(--nx-text)] hover:bg-[var(--nx-surface-raised)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ag-green-strong)]">
                    <span className={`grid size-7 shrink-0 place-items-center rounded-lg ${GROUP_TONES.Commerce}`}><ShoppingCart aria-hidden="true" size={16} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-semibold">Abandoned cart reminder</span>
                      <span className="block text-[11px] text-[var(--nx-muted)]">Set up in Auto reminders</span>
                    </span>
                    <ExternalLink aria-hidden="true" size={13} />
                  </Link>
                )}
              </div>;
            })}
            {visibleNodeTypes.length === 0 && !showCartReminder && <p role="status" className="px-2 py-1 text-xs text-[var(--nx-muted)]">No matching actions.</p>}
        </div>
      </aside>

      {/* Canvas */}
      <div
        ref={canvasRef}
        role="group" aria-label="Flow diagram" tabIndex={0} onKeyDown={onCanvasKeyDown}
        className="relative h-[max(32rem,65dvh)] min-w-0 overflow-hidden rounded-xl border border-[var(--nx-border)] bg-[var(--nx-canvas)] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--ag-green-strong)] xl:h-full xl:min-h-0"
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
          nodes={canvasNodes}
          edges={canvasEdges}
          colorMode={dark ? "dark" : "light"}
          style={flowSurfaceStyle}
          defaultMarkerColor="var(--nx-subtle)"
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          isValidConnection={isValidConnection}
          onNodeClick={onNodeClick}
          onPaneClick={clearCanvasSelection}
          onInit={setRfInstance}
          deleteKeyCode={null}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          fitView
        >
          <Background gap={18} size={1.25} />
          <MiniMap pannable zoomable style={{ width: 144, height: 96 }} className="hidden overflow-hidden rounded-lg border border-[var(--nx-border)] sm:block" />
          <Controls position="bottom-left" orientation="horizontal" aria-label="Canvas zoom and view"
            className="gap-0.5 rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-1 [&_.react-flow__controls-button]:!size-9 [&_.react-flow__controls-button]:!rounded-xl [&_.react-flow__controls-button]:!border-0 [&_.react-flow__controls-button:active]:!bg-[var(--nx-control-selected)] [&_.react-flow__controls-button:focus-visible]:outline [&_.react-flow__controls-button:focus-visible]:outline-2 [&_.react-flow__controls-button:focus-visible]:-outline-offset-2 [&_.react-flow__controls-button:focus-visible]:outline-[var(--ag-green-strong)] [&_.react-flow__controls-button_svg]:!max-h-4 [&_.react-flow__controls-button_svg]:!max-w-4" />
        </ReactFlow>
        {showConnectionHint && (
          <div className="pointer-events-none absolute inset-x-3 top-3 flex justify-center">
            <div className="pointer-events-auto flex max-w-full items-center gap-2 rounded-full border border-[var(--nx-border)] bg-[var(--nx-surface)] px-2.5 py-1 text-xs text-[var(--nx-muted)] shadow-sm">
              <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--nx-live)]" aria-hidden="true" />
              Drag between dots or use + to connect the next step.
              <button type="button" aria-label="Dismiss connection hint" onClick={() => setShowConnectionHint(false)}
                className="grid h-7 w-7 shrink-0 place-items-center rounded-full hover:bg-[var(--nx-live-soft)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ag-green-strong)]"><X aria-hidden="true" className="h-4 w-4" /></button>
            </div>
          </div>
        )}
        <dialog
          ref={checkDialogRef}
          aria-labelledby="chatbot-check-title"
          onClose={() => setOpenDialog(null)}
          className={`${editorDialog} max-w-lg`}
        >
          <div className="flex items-center justify-between gap-3">
            <h2 id="chatbot-check-title" className="font-semibold">Check chatbot</h2>
            <button type="button" onClick={() => checkDialogRef.current?.close()} className={editorControl}>Close</button>
          </div>
          {problems && problems.length === 0 && (
            <p role="status" className="mt-3 rounded-md bg-emerald-50 p-3 text-sm text-emerald-800">No problems found. Every step is set up and reachable.</p>
          )}
          {problems && problems.length > 0 && (
            <>
              <p className="mt-2 text-xs text-[var(--nx-muted)]">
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
                      {problem.nodeId && <span className="ms-1 text-xs text-[var(--nx-muted)]">({problem.nodeId})</span>}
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
          onClose={() => setOpenDialog(null)}
          onKeyDown={(event) => {
            if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            event.currentTarget.close();
          }}
          className={`${editorDialog} max-w-lg`}
        >
          <div className="flex items-center justify-between gap-3">
            <h2 id="chatbot-find-step-title" className="font-semibold">Find a step</h2>
            <button type="button" onClick={() => findStepDialogRef.current?.close()} className={editorControl}>Close</button>
          </div>
          <input
            ref={findStepInputRef}
            type="search"
            aria-label="Search canvas steps"
            placeholder="Search by action, step ID or message"
            value={stepQuery}
            onChange={(event) => setStepQuery(event.target.value)}
            className={`mt-3 min-h-9 w-full px-3 text-sm ${editorField}`}
          />
          {matchingSteps.length ? (
            <ul className="mt-3 space-y-1">
              {matchingSteps.map(({ node, label, subtitle }) => (
                <li key={node.id}>
                  <button type="button" onClick={() => focusCanvasStep(node.id)}
                    className="block w-full text-start nx-workspace-button min-h-10 rounded-xl px-4">
                    <span className="font-semibold">{label}</span>
                    <span className="ms-2 text-xs text-[var(--nx-muted)]">{node.id}</span>
                    {subtitle && <span className="mt-0.5 block truncate text-xs text-[var(--nx-muted)]">{subtitle}</span>}
                  </button>
                </li>
              ))}
            </ul>
          ) : <p role="status" className="mt-3 text-sm text-[var(--nx-muted)]">No steps match your search.</p>}
        </dialog>
        <dialog
          ref={previewDialogRef}
          aria-labelledby="chatbot-preview-title"
          onClose={() => setOpenDialog(null)}
          className={`${editorDialog} max-w-xl`}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id="chatbot-preview-title" className="font-semibold">Test chatbot</h2>
              <p className="mt-1 text-sm text-[var(--nx-muted)]">Preview the current canvas safely. Test runs send no WhatsApp messages.</p>
            </div>
            <button type="button" onClick={() => previewDialogRef.current?.close()} className={editorControl}>Close</button>
          </div>
          {!preview && (
            <form className="mt-4 flex flex-wrap items-end gap-2" onSubmit={(event) => {
              event.preventDefault();
              void handleTest();
            }}>
              <label className="min-w-40 flex-1 text-sm text-[var(--nx-text)]">
                Sample incoming message
                <input value={sampleMessage} maxLength={2000} placeholder="Optional, e.g. hello"
                  onChange={(event) => setSampleMessage(event.target.value)} className={fieldInput} />
              </label>
              <button type="submit" disabled={previewing} className="nx-workspace-button nx-workspace-button-primary min-h-9">
                {previewing ? "Starting…" : "Start"}
              </button>
            </form>
          )}
          {preview && (
            <>
              <div className="mt-4 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3 text-sm" aria-live="polite">
                {(preview.transcript?.length ? preview.transcript : preview.steps.filter((step) => step.detail).map((step) => ({
                  speaker: "bot" as const, text: step.detail!,
                }))).map(({ speaker, text }, index) => (
                  <p key={index} className={`mb-2 max-w-[90%] whitespace-pre-wrap break-words rounded-xl px-3 py-2 ${speaker === "customer" ? "ms-auto bg-[var(--nx-live-soft)]" : "bg-[var(--nx-surface)]"}`}>
                    <span className="sr-only">{speaker === "customer" ? "Customer: " : "Chatbot: "}</span>{text}
                  </p>
                ))}
                <p className="text-xs font-semibold text-[var(--nx-muted)]">
                  {preview.awaitingReply ? "Waiting for the customer’s reply" : preview.status === "COMPLETED" ? "Preview completed" : preview.status === "PAUSED" ? "Preview paused" : "Preview failed"}
                </p>
                {preview.error && <p className="mt-1 text-red-700">{preview.error}</p>}
              </div>
              {preview.awaitingReply && (
                <div className="mt-3 space-y-2">
                  <div className="flex flex-wrap gap-2">
                    {preview.awaitingReply.buttons.map((button) => (
                      <button key={button.id} type="button" disabled={previewing}
                        onClick={() => void handleTest({ kind: "button", nodeId: preview.awaitingReply!.nodeId, buttonId: button.id })}
                        className={editorControl}>{button.title}</button>
                    ))}
                  </div>
                  <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
                    event.preventDefault();
                    if (previewTextReply.trim()) void handleTest({ kind: "text", nodeId: preview.awaitingReply!.nodeId, text: previewTextReply });
                  }}>
                    <label className="min-w-40 flex-1 text-sm text-[var(--nx-text)]">
                      Typed reply
                      <input className={fieldInput} value={previewTextReply} maxLength={2000} placeholder="Reply as the customer"
                        onChange={(event) => setPreviewTextReply(event.target.value)} />
                    </label>
                    <button type="submit" disabled={previewing || !previewTextReply.trim()}
                      className="nx-workspace-button nx-workspace-button-primary min-h-9">Send test reply</button>
                  </form>
                </div>
              )}
              {preview.savedAnswers && Object.keys(preview.savedAnswers).length > 0 && (
                <details className="mt-3 rounded-lg border border-[var(--nx-border)] px-3 py-2 text-sm">
                  <summary className="cursor-pointer font-semibold">Saved answers</summary>
                  <dl className="mt-2 space-y-1">
                    {Object.entries(preview.savedAnswers).map(([key, value]) => (
                      <div key={key} className="grid grid-cols-2 gap-2 break-words"><dt className="text-[var(--nx-muted)]">{key}</dt><dd>{value}</dd></div>
                    ))}
                  </dl>
                </details>
              )}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <button type="button" disabled={previewing} onClick={resetTest} className={editorControl}>Start over</button>
                <details className="text-xs text-[var(--nx-muted)]">
                  <summary className="cursor-pointer">Steps tested ({preview.steps.length})</summary>
                  <ol className="list-decimal space-y-1 ps-5 pt-1">
                    {preview.steps.map((step, index) => <li key={`${step.nodeId}-${index}`}>{step.label}</li>)}
                  </ol>
                </details>
              </div>
            </>
          )}
        </dialog>
      </div>

      {/* Right config panel */}
      <aside aria-label="Step settings" className="min-h-0 overflow-y-auto rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-3">
        {triggerSettings && triggerOpen && <div className="mb-3 space-y-3 border-b border-[var(--nx-border)] pb-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[var(--nx-text)]">Trigger settings</h2>
            <button type="button" aria-label="Close trigger settings" onClick={closeTriggerSettings} className={`${editorControl} w-8 px-0`}><X aria-hidden="true" className="h-4 w-4" /></button>
          </div>
          {/* eslint-disable-next-line react-hooks/refs -- save and update run only from the panel's event handlers */}
          {triggerSettings({ start: startNode, update: (options) => {
            if (!startNode) return;
            updateNode({ ...startNode, config: { ...startNode.config, triggerOptions: options } });
          }, save: handleSave, dirty, disabled: saving })}
        </div>}
        {selectedNode ? (
          <div className="space-y-3">
            <div className="sticky -top-3 z-10 -mx-3 -mt-3 flex flex-wrap items-start justify-between gap-2 border-b border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 py-2">
              <div className="min-w-0 flex-1">
                <h2 className="text-xs font-medium text-[var(--nx-muted)]">Step settings</h2>
                <p className="mt-1 flex flex-wrap items-center gap-2 break-words text-sm font-semibold text-[var(--nx-text)]">{actionLabels.get(selectedNode.type) ?? selectedNode.type}
                  {actionCategories.get(selectedNode.type) && <span className={`rounded-full px-2 py-0.5 text-[10px] ${GROUP_TONES[actionCategories.get(selectedNode.type) ?? ""] ?? GROUP_TONES.Data}`}>{actionCategories.get(selectedNode.type)}</span>}
                </p>
                {selectedNode.id === startNode?.id && triggerSummary && <p className="text-xs text-[var(--nx-muted)]">{triggerSummary}</p>}
              </div>
              <div className="flex gap-1">
                <button type="button" aria-label="Duplicate step" title="Duplicate step" disabled={selectedNode.type === "START"}
                  onClick={() => duplicateNode(selectedNode)} className={`${editorControl} w-8 px-0`}><Copy aria-hidden="true" className="h-4 w-4" /></button>
                <button type="button" aria-label="Delete node" title={selectedNode.type === "START" ? "The trigger is required" : "Delete step"} onClick={deleteSelectedNode} disabled={selectedNode.type === "START"}
                  className={`${editorControl} w-8 px-0`}><Trash2 aria-hidden="true" className="h-4 w-4" /></button>
                <button type="button" aria-label="Close step settings" title="Close step settings" onClick={() => { clearCanvasSelection(); canvasRef.current?.focus(); }}
                  className={`${editorControl} w-8 px-0`}><X aria-hidden="true" className="h-4 w-4" /></button>
              </div>
            </div>

            {selectedProblem && <p className={`flex gap-2 rounded-lg border border-[var(--nx-border)] px-3 py-2 text-xs ${selectedProblem.severity === "error" ? "nx-action-danger" : "text-[var(--nx-warning)]"}`}>
              <AlertTriangle aria-hidden="true" size={15} className="shrink-0" /> {selectedProblem.message}
            </p>}
            <label className="block text-xs font-medium text-[var(--nx-text)]">
              <span aria-hidden="true">Name on the canvas</span>
              <input aria-label="Step name" value={stepName(selectedNode)} maxLength={80} placeholder={actionLabels.get(selectedNode.type) ?? selectedNode.type}
                className={fieldInput} onChange={(event) => updateNode({ ...selectedNode, config: { ...selectedNode.config,
                  _editor: { ...(selectedNode.config._editor as object | undefined), name: event.target.value },
                } })} />
            </label>

            {MESSAGE_TYPES[selectedNode.type] && (
              <fieldset>
                <legend className="mb-1.5 text-xs font-medium text-[var(--nx-text)]">Message type</legend>
                <div className="grid grid-cols-3 gap-1">
                  {messageTypes.map(([type, { label }]) => {
                    const Icon = ACTION_ICONS[type] ?? MessageSquare;
                    return <button key={type} type="button" aria-pressed={selectedNode.type === type}
                      onClick={() => changeMessageType(type)}
                      className={`${editorControl} min-h-11 min-w-0 flex-col gap-0.5 whitespace-normal px-1 py-1 text-center text-[11px] leading-tight`}>
                      <Icon aria-hidden="true" size={15} />
                      {label}
                    </button>;
                  })}
                </div>
              </fieldset>
            )}

            {selectedNode.type === "MESSAGE" && <>
              <p className="text-xs text-[var(--nx-muted)]">Write a draft, then use Test chatbot. Adding a step does not send anything.</p>
              <MessageStepFields key={selectedNode.id} config={selectedNode.config} patch={patchSelectedConfig} nodes={nexaNodes} />
              <CustomerBubble text={String(selectedNode.config.text ?? "")} />
              <MessageFallbackFields key={`fallback:${selectedNode.id}`} config={selectedNode.config} patch={patchSelectedConfig} />
            </>}
            {MEDIA_MESSAGE_KINDS[selectedNode.type] && <MediaStepFields
              key={`media:${selectedNode.id}:${selectedNode.type}`} type={selectedNode.type}
              config={selectedNode.config} patch={patchSelectedConfig} />}
            {MEDIA_MESSAGE_KINDS[selectedNode.type] && <MessageFallbackFields
              key={`fallback:${selectedNode.id}:${selectedNode.type}`} config={selectedNode.config} patch={patchSelectedConfig} />}
            {selectedNode.type !== "MESSAGE" && <div>
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={!!selectedNode.isEntry}
                  onChange={toggleEntry}
                />
                Entry node (flow starts here)
              </label>
            </div>}

            {canSetNext(selectedNode) && (
              <div className="space-y-2 rounded-md border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3">
                <label className="block text-xs font-medium text-[var(--nx-text)]">
                  Next step
                  <select
                    aria-label="Next step"
                    value={selectedNextId}
                    onChange={(event) => {
                      const target = event.target.value;
                      setRfEdges((edges) => connectNext(edges, selectedNode.id, target));
                      setConnectedAdd(null);
                      markDirty();
                    }}
                    className={fieldInput}
                  >
                    <option value="">Finish this path</option>
                    {nexaNodes.filter((node) => node.id !== selectedNode.id).map((node) => (
                      <option key={node.id} value={node.id}>{stepOption(node)}</option>
                    ))}
                  </select>
                </label>
                {!selectedNextId && (
                  <button type="button" aria-pressed={addingAfterId === selectedNode.id} className={editorControl}
                    onClick={() => beginConnectedAdd(selectedNode.id)}
                  >Add next step</button>
                )}
              </div>
            )}

            {(isReplyBranchNode(selectedNode) || (selectedNode.type === "CONDITION" && selectedNode.config.conditions != null)) && (
              <div className="space-y-2 rounded-md border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3">
                <h3 className="text-xs font-semibold text-[var(--nx-text)]">{selectedNode.type === "CONDITION" ? "Condition paths" : "Reply paths"}</h3>
                <p className="text-xs text-[var(--nx-muted)]">Choose a next step or connect each output on the canvas.{selectedNode.type === "BUTTONS" && " The prompt expires after 24 hours."}</p>
                {replyOutputs(selectedNode)?.map((output) => {
                  const targetId = rfEdges.find((edge) => edge.source === selectedNode.id && edge.sourceHandle === output.key)?.target ?? "";
                  return <div key={output.key} className="flex items-end gap-1.5">
                    <label className="min-w-0 flex-1 text-xs font-medium text-[var(--nx-text)]">
                    {output.label} next step
                    <select
                      aria-label={`${output.label} next step`}
                      value={targetId}
                      onChange={(event) => {
                        const target = event.target.value;
                        setRfEdges((edges) => connectNext(edges, selectedNode.id, target, output.key));
                        markDirty();
                      }}
                      className={fieldInput}
                    >
                      <option value="">Finish this path</option>
                      {nexaNodes.filter((node) => node.id !== selectedNode.id).map((node) => (
                        <option key={node.id} value={node.id}>{stepOption(node)}</option>
                      ))}
                    </select>
                    </label>
                    {!targetId && <button type="button" aria-label={`Add ${output.label.toLowerCase()} next step`} title={`Add ${output.label.toLowerCase()} next step`}
                      aria-pressed={addingAfterId === selectedNode.id && addingAfterOutput === output.key} onClick={() => beginConnectedAdd(selectedNode.id, output.key)}
                      className={`${editorControl} px-2`}><Plus aria-hidden="true" className="h-4 w-4" /></button>}
                  </div>;
                })}
              </div>
            )}

            {selectedNode.type === "SWITCH" && (
              <div className="space-y-2 rounded-md border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3">
                <h3 className="text-xs font-semibold text-[var(--nx-text)]">Switch paths</h3>
                <label className="block text-xs font-medium text-[var(--nx-text)]">
                  Variable to match
                  <input
                    value={typeof selectedNode.config.field === "string" ? selectedNode.config.field : ""}
                    placeholder="triggerText"
                    onChange={(event) => patchSelectedConfig({ field: event.target.value || undefined })}
                    className={fieldInput}
                  />
                </label>
                {nexaNodes.some(node=>node.type==="AI_CLASSIFY_INTENT") && <button type="button" className={editorControl} onClick={()=>patchSelectedConfig({field:"aiIntent"})}>Match AI intent</button>}
                <p className="text-xs text-[var(--nx-muted)]">Match the whole value, ignoring case. Choose a next step or connect an output on the canvas.</p>
                {"branches" in selectedNode.config && (
                  <p className="text-xs text-amber-800">Older config-only branches were inactive. Use these controls to add their paths.</p>
                )}
                {branchOutputs(selectedNode)?.map((output) => {
                  const target = rfEdges.find((edge) => edge.source === selectedNode.id && edge.sourceHandle === output.key)?.target ?? "";
                  const emptyLabel = output.key === switchNextHandle ? "Finish this path" :
                    output.key === switchBranchHandle("default") ? (selectedNode.next ? "Use the legacy next step" : "Finish this path") : "Use the default route";
                  return (
                    <label key={output.key} className="block text-xs font-medium text-[var(--nx-text)]">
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
                          <option key={node.id} value={node.id}>{stepOption(node)}</option>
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
                <label className="block text-xs font-medium text-[var(--nx-text)]">
                  No-reply timeout in seconds
                  <input type="number" min={0} max={2592000} step={1}
                    value={typeof selectedNode.config.timeoutSeconds === "number" ? selectedNode.config.timeoutSeconds : 0}
                    onChange={(event) => patchSelectedConfig({ timeoutSeconds: Number(event.target.value) })}
                    className={fieldInput} />
                </label>
                <p className="text-xs text-[var(--nx-muted)]">Use 0 to wait without a deadline. A reply follows the normal connection.</p>
                <label className="block text-xs font-medium text-[var(--nx-text)]">
                  If there is no reply
                  <select value={typeof selectedNode.config.timeoutNodeId === "string" ? selectedNode.config.timeoutNodeId : ""}
                    onChange={(event) => patchSelectedConfig({ timeoutNodeId: event.target.value })}
                    className={fieldInput}>
                    <option value="">Finish the run</option>
                    {nexaNodes.filter((node) => node.id !== selectedNode.id).map((node) => (
                      <option key={node.id} value={node.id}>{stepOption(node)}</option>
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
                <label className="mt-2 block text-xs font-medium text-[var(--nx-text)]">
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
                    className={fieldInput}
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
                  <p className="mt-2 text-[10px] text-[var(--nx-muted)]">
                    No active agents yet. Create and publish one in{" "}
                    <a className="font-semibold text-violet-700 underline" href="/dashboard/ai-agents">
                      AI Agents
                    </a>
                    .
                  </p>
                )}
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <label className="block text-xs font-medium text-[var(--nx-text)]">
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
                  <label className="block text-xs font-medium text-[var(--nx-text)]">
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
                  <label className="block text-xs font-medium text-[var(--nx-text)]">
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
                  <label className="block text-xs font-medium text-[var(--nx-text)]">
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
                <p className="mt-2 text-[10px] leading-4 text-[var(--nx-muted)]">
                  Wire this node into a MESSAGE node that sends{" "}
                  <code>{"{{aiAgentReply}}"}</code>. Tool calls mutate CRM state
                  through the existing backend allowlist.
                </p>
              </div>
            )}

            {selectedNode.type === "CONDITION" && selectedNode.config.conditions != null && <ConditionGroupFields allowAnswers value={selectedNode.config.conditions} onChange={(conditions) => patchSelectedConfig({ conditions })} />}
            {selectedNode.type === "CONDITION" && selectedNode.config.conditions == null && <LegacyConditionFields config={selectedNode.config} steps={nexaNodes.filter((node) => node.id !== selectedNode.id)} patch={patchSelectedConfig} />}
            {selectedNode.type !== "AI_AGENT" && selectedNode.type !== "MESSAGE" && selectedNode.type !== "CONDITION" && !MEDIA_MESSAGE_KINDS[selectedNode.type] && (
              <NodeConfigForm
                key={`settings:${selectedNode.id}:${selectedNode.type}`}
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
            {FALLBACK_MESSAGE_TYPES.has(selectedNode.type) && selectedNode.type !== "MESSAGE" && !MEDIA_MESSAGE_KINDS[selectedNode.type] && <MessageFallbackFields key={`fallback:${selectedNode.id}:${selectedNode.type}`} config={selectedNode.config} patch={patchSelectedConfig} />}

            <div className="sticky bottom-0 flex justify-end gap-1.5 border-t border-[var(--nx-border)] bg-[var(--nx-surface)] pt-2">
              <button type="button" onClick={clearCanvasSelection} className={`${editorControl} nx-action-positive`}>Done</button>
            </div>
          </div>
        ) : (
          <div>
            <h2 className="text-sm font-semibold text-[var(--nx-text)]">Step settings</h2>
            <p className="mt-1 text-xs text-[var(--nx-muted)]">Select a step on the canvas to edit it.</p>
          </div>
        )}
      </aside>
      </div>
    </section>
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
      <label className="block text-xs font-medium text-[var(--nx-text)]">
        Case value
        <input value={value} maxLength={80} onChange={(event) => { setValue(event.target.value); setError(null); }} className={fieldInput} />
      </label>
      <label className="block text-xs font-medium text-[var(--nx-text)]">
        New case next step
        <select value={target} onChange={(event) => setTarget(event.target.value)} className={fieldInput}>
          <option value="">Choose a step</option>
          {nodes.map((node) => <option key={node.id} value={node.id}>{stepOption(node)}</option>)}
        </select>
      </label>
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
      <button type="submit" disabled={!value.trim() || !target}
        className="nx-workspace-button min-h-8 rounded-lg px-3 text-xs">
        Add case
      </button>
    </form>
  );
}

const fieldInput =
  `mt-1 w-full px-2 py-1.5 text-xs ${editorField}`;

type ConditionRule = {
  field: "message" | "answer" | "contactName" | "contactPhone" | "contactTag" | "conversationStatus" |
    "businessHours" | "serviceWindow" | "localTime" | "weekday" | "whatsappNumber";
  operator: "equals" | "notEquals" | "contains" | "startsWith" | "exists" | "regex";
  path?: string;
  value?: string;
};
type ConditionGroup = { mode: "all" | "any"; rules: ConditionRule[] };
type ConditionGroups = { mode: "all" | "any"; groups: ConditionGroup[] };
const conditionFields: Record<ConditionRule["field"], string> = {
  message: "Customer message", answer: "Field / answer", contactTag: "Contact tag", contactName: "Contact name", contactPhone: "Contact phone",
  conversationStatus: "Conversation status", businessHours: "Business hours", serviceWindow: "24-hour window",
  localTime: "Time of day", weekday: "Day of week", whatsappNumber: "WhatsApp number",
};
const conditionOperators: Record<ConditionRule["operator"], string> = {
  equals: "Exactly matches", notEquals: "Does not match", contains: "Contains", startsWith: "Starts with", exists: "Exists", regex: "Regex",
};
const equalityOperators: ConditionRule["operator"][] = ["equals", "notEquals"];
const fullConditionOperators = Object.keys(conditionOperators) as ConditionRule["operator"][];
const fixedConditionFields = new Set<ConditionRule["field"]>(["conversationStatus", "businessHours", "serviceWindow", "localTime", "weekday", "whatsappNumber"]);
function operatorsForCondition(field: ConditionRule["field"], saved?: ConditionRule["operator"]): ConditionRule["operator"][] {
  if (field === "contactTag" || fixedConditionFields.has(field)) {
    return saved && !equalityOperators.includes(saved) ? [...equalityOperators, saved] : equalityOperators;
  }
  return fullConditionOperators;
}
const newConditionRule = (): ConditionRule => ({ field: "message", operator: "contains", value: "" });
const newConditionGroup = (): ConditionGroup => ({ mode: "all", rules: [newConditionRule()] });
const dayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const conditionValueOptions: Partial<Record<ConditionRule["field"], Array<{ value: string; label: string }>>> = {
  conversationStatus: [{ value: "open", label: "Open" }, { value: "pending", label: "Pending" }, { value: "done", label: "Done" }],
  businessHours: [{ value: "open", label: "Within business hours" }, { value: "closed", label: "Outside business hours" }],
  serviceWindow: [{ value: "open", label: "Window open" }, { value: "closed", label: "Window closed" }],
  weekday: dayNames.map((day) => ({ value: day, label: day })),
};

function ConditionRuleValue({ rule, name, onChange }: { rule: ConditionRule; name: string; onChange: (value: string) => void }) {
  const label = rule.operator === "regex" ? "Pattern" : rule.field === "contactTag" ? "Tag name" : "Value";
  const equality = equalityOperators.includes(rule.operator);
  const choices = equality ? conditionValueOptions[rule.field] : undefined;
  const value = rule.value ?? "";
  const comparableChoice = choices?.find((choice) => choice.value.toLowerCase() === value.toLowerCase())?.value;
  return <label className="block text-xs text-[var(--nx-text)]">{label}
    {choices ? <select aria-label={name} className={fieldInput} value={comparableChoice ?? value} onChange={(event) => onChange(event.target.value)}>
      <option value="">Choose a value</option>
      {value && !comparableChoice && <option value={value}>{value}</option>}
      {choices.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
    </select> : equality && rule.field === "localTime" ? (
      <input aria-label={name} type="time" className={fieldInput} value={value} onChange={(event) => onChange(event.target.value)} />
    ) : (
      <input aria-label={name} className={fieldInput} value={value} maxLength={200}
        inputMode={rule.field === "whatsappNumber" && equality ? "tel" : undefined}
        placeholder={rule.field === "whatsappNumber" && equality ? "+91 98765 43210" : undefined}
        onChange={(event) => onChange(event.target.value)} />
    )}
    {(rule.field === "localTime" || rule.field === "weekday") && <span className="mt-1 block text-[var(--nx-muted)]">Uses your business hours time zone.</span>}
  </label>;
}

function readConditionGroups(value: unknown): ConditionGroups {
  if (!value || typeof value !== "object") return { mode: "all", groups: [] };
  const { mode, groups } = value as Partial<ConditionGroups>;
  return { mode: mode === "any" ? "any" : "all", groups: Array.isArray(groups) ? groups.filter((group) => group && Array.isArray(group.rules)) : [] };
}

export function ConditionGroupFields({ value, onChange, allowAnswers = false }: {
  value: unknown;
  onChange: (value: ConditionGroups) => void;
  allowAnswers?: boolean;
}) {
  const { mode, groups } = readConditionGroups(value);
  const changeGroup = (index: number, next: ConditionGroup) => onChange({ mode, groups: groups.map((group, offset) => offset === index ? next : group) });

  return <fieldset className="min-w-0 space-y-2.5 rounded-lg border border-[var(--nx-border)] p-2.5">
    <legend className="px-1 text-xs font-semibold text-[var(--nx-text)]">Only if</legend>
    {groups.length > 0 && <label className="block text-xs font-medium text-[var(--nx-text)]">
      Match groups
      <select className={fieldInput} value={mode} onChange={(event) => onChange({ mode: event.target.value === "any" ? "any" : "all", groups })}>
        <option value="all">All groups</option><option value="any">Any group</option>
      </select>
    </label>}
    {groups.map((group, index) => <fieldset key={index} className="min-w-0 space-y-2 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-canvas)] p-2">
      <legend className="px-1 text-xs font-semibold text-[var(--nx-text)]">Group {index + 1}</legend>
      <div className="flex items-end gap-1.5">
        <label className="min-w-0 flex-1 text-xs font-medium text-[var(--nx-text)]">Match rules in group {index + 1}
          <select className={fieldInput} value={group.mode} onChange={(event) => changeGroup(index, { ...group, mode: event.target.value === "any" ? "any" : "all" })}>
            <option value="all">All rules</option><option value="any">Any rule</option>
          </select>
        </label>
        <button type="button" aria-label={`Remove group ${index + 1}`} title={`Remove group ${index + 1}`} onClick={() => onChange({ mode, groups: groups.filter((_, offset) => offset !== index) })}
          className={`${editorControl} px-2`}><X aria-hidden="true" className="h-4 w-4" /></button>
      </div>
      {group.rules.map((rule, ruleIndex) => {
        const ruleName = `Rule ${ruleIndex + 1} in group ${index + 1}`;
        function changeRule(next: ConditionRule) {
          changeGroup(index, { ...group, rules: group.rules.map((existing, offset) => offset === ruleIndex ? next : existing) });
        }
        return <div key={ruleIndex} className="space-y-1.5 rounded-md border border-[var(--nx-border)] bg-[var(--nx-surface)] p-2">
          <label className="block text-xs text-[var(--nx-text)]">Field
            <select aria-label={`${ruleName} field`} className={fieldInput} value={rule.field} onChange={(event) => {
              const field = event.target.value as ConditionRule["field"];
              const operator = operatorsForCondition(field).includes(rule.operator) ? rule.operator : "equals";
              changeRule({ field, operator, ...(field === "answer" ? { path: "" } : {}), ...(operator === "exists" ? {} : { value: "" }) });
            }}>
              {Object.entries(conditionFields).filter(([field]) => allowAnswers || field !== "answer").map(([field, label]) => <option key={field} value={field}>{label}</option>)}
            </select>
          </label>
          {rule.field === "answer" && <label className="block text-xs text-[var(--nx-text)]">Saved variable path
            <input aria-label={`${ruleName} variable path`} className={fieldInput} value={rule.path ?? ""} placeholder="e.g. answer or response.city" maxLength={100}
              onChange={(event) => changeRule({ ...rule, path: event.target.value })} />
            <span className="mt-1 block text-[var(--nx-muted)]">Use the variable saved by an earlier step.</span>
          </label>}
          <label className="block text-xs text-[var(--nx-text)]">Operator
            <select aria-label={`${ruleName} operator`} className={fieldInput} value={rule.operator} onChange={(event) => {
              const operator = event.target.value as ConditionRule["operator"];
              changeRule({ field: rule.field, operator, ...(rule.field === "answer" ? { path: rule.path ?? "" } : {}), ...(operator !== "exists" ? { value: rule.value ?? "" } : {}) });
            }}>
              {operatorsForCondition(rule.field, rule.operator).map((operator) => <option key={operator} value={operator}>{
                rule.field === "contactTag" && operator === "equals" ? "Has tag" : rule.field === "contactTag" && operator === "notEquals" ? "Does not have tag" : conditionOperators[operator]
              }</option>)}
            </select>
          </label>
          {rule.operator !== "exists" && <ConditionRuleValue rule={rule} name={`${ruleName} value`} onChange={(value) => changeRule({ ...rule, value })} />}
          <button type="button" aria-label={`Remove ${ruleName.toLowerCase()}`} className={`${editorControl} px-2`} disabled={group.rules.length <= 1}
            onClick={() => changeGroup(index, { ...group, rules: group.rules.filter((_, offset) => offset !== ruleIndex) })}>
            <X aria-hidden="true" className="h-3 w-3" /> Remove rule
          </button>
        </div>;
      })}
      <button type="button" className={editorControl} aria-label={`Add rule to group ${index + 1}`} disabled={group.rules.length >= 8}
        onClick={() => changeGroup(index, { ...group, rules: [...group.rules, newConditionRule()] })}><Plus aria-hidden="true" className="h-4 w-4" /> Add rule</button>
    </fieldset>)}
    <button type="button" className={editorControl} disabled={groups.length >= 5}
      onClick={() => onChange({ mode, groups: [...groups, newConditionGroup()] })}><Plus aria-hidden="true" className="h-4 w-4" /> Add group</button>
  </fieldset>;
}

function LegacyConditionFields({ config, steps, patch }: { config: NexaNode["config"]; steps: NexaNode[]; patch: (value: NexaNode["config"]) => void }) {
  type Rule = { path: string; op: string; value?: unknown; goto: string };
  const rules = Array.isArray(config.rules) ? config.rules.filter((rule): rule is Rule => !!rule && typeof rule === "object") : [];
  const choices = <><option value="">Finish this path</option>{steps.map((node) => <option key={node.id} value={node.id}>{stepOption(node)}</option>)}</>;
  return <fieldset className="min-w-0 space-y-2 rounded-lg border border-[var(--nx-border)] p-2.5">
    <legend className="px-1 text-xs font-semibold text-[var(--nx-text)]">Condition rules</legend>
    <p className="text-xs text-[var(--nx-muted)]">Checks each rule in order and follows the first matching path.</p>
    {rules.map((rule, index) => {
      const change = (fields: Partial<Rule>) => patch({ rules: rules.map((item, offset) => offset === index ? { ...item, ...fields } : item) });
      return <fieldset key={index} className="min-w-0 space-y-1.5 rounded border border-[var(--nx-border)] p-2">
        <legend className="px-1 text-xs">Rule {index + 1}</legend>
        <label className="block text-xs">Variable path<input className={fieldInput} value={rule.path ?? ""} placeholder="triggerText" onChange={(event) => change({ path: event.target.value })} /></label>
        <label className="block text-xs">Operator<select className={fieldInput} value={rule.op} onChange={(event) => change({ op: event.target.value })}>
          <option value="equals">Exactly matches</option><option value="contains">Contains</option><option value="startsWith">Starts with</option><option value="gt">Greater than</option><option value="lt">Less than</option><option value="exists">Exists</option>
        </select></label>
        {rule.op !== "exists" && <label className="block text-xs">Value<input className={fieldInput} value={String(rule.value ?? "")} onChange={(event) => change({ value: event.target.value })} /></label>}
        <label className="block text-xs">When matched<select className={fieldInput} value={rule.goto ?? ""} onChange={(event) => change({ goto: event.target.value })}>{choices}</select></label>
        <button type="button" className={editorControl} onClick={() => patch({ rules: rules.filter((_, offset) => offset !== index) })}>Remove rule {index + 1}</button>
      </fieldset>;
    })}
    <button type="button" className={editorControl} onClick={() => patch({ rules: [...rules, { path: "triggerText", op: "contains", value: "", goto: "" }] })}>Add rule</button>
    <label className="block text-xs">When no rule matches<select className={fieldInput} value={typeof config.default === "string" ? config.default : ""} onChange={(event) => patch({ default: event.target.value })}>{choices}</select></label>
  </fieldset>;
}

interface FallbackTemplate {
  id: string;
  name: string;
  language: string;
  bodyText: string;
  bodyParamsCount: number;
}

const messageVariableGroups = [
  { label: "Contact", variables: [{ key: "name", label: "Full name" }, { key: "first_name", label: "First name" }, { key: "phone", label: "WhatsApp number" }] },
  { label: "Conversation", variables: [{ key: "triggerText", label: "Incoming message" }, { key: "lastReplyText", label: "Last reply" }] },
];

function CustomerBubble({ text, buttons }: {text:string; buttons?:{title?:string}[]}) {
  const samples = new Map([["first_name","Asha"],["name","Asha Patel"],["phone","+919000000000"]]);
  const token = /\{\{\s*([\w.]+)\s*\}\}/g;
  const sampleFor = (key:string) => buttons ? undefined : samples.get(key);
  const render = (value:string) => value.replace(token, (match,key:string) => sampleFor(key) ?? match);
  const dynamic = [text, ...(buttons?.map(b=>b.title ?? "") ?? [])].some(value => [...value.matchAll(token)].some(([,key]) => !sampleFor(key)));
  const body = render(text);
  const choices = buttons?.map(b=>render(b.title ?? "").trim().slice(0,20)).filter(Boolean).slice(0,3);
  return <section aria-label="Customer preview" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-slate-900">
    <strong>Customer preview · sample</strong>
    <div className="mt-2 max-h-48 overflow-auto rounded-lg rounded-tl-none bg-white p-3 shadow-sm">
      <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{body.trim()?body:"Write a message above to preview it."}</p>
      {choices?.map((title,index)=><div key={index} className="mt-2 border-t pt-2 text-center font-medium text-emerald-800">{title}</div>)}
    </div>
    {dynamic && <p className="mt-2">Braced values depend on earlier steps. Missing values are blank when sent.</p>}
  </section>;
}

function MessageStepFields({ config, patch, nodes }: {
  config: NexaNode["config"];
  patch: (config: NexaNode["config"]) => void;
  nodes: NexaNode[];
}) {
  const text = typeof config.text === "string" ? config.text : "";
  const textarea = useRef<HTMLTextAreaElement>(null);
  const selection = useRef<{ start: number; end: number } | null>(null);
  const insertedCaret = useRef<number | null>(null);
  const stepVariables = Array.from(new Set(nodes.flatMap((node) => {
    if (node.type === "AI_CLASSIFY_INTENT") return ["aiIntent","aiIntentConfidence"];
    if (node.type === "AI_SUMMARIZE") return [typeof node.config.outputVar === "string" ? node.config.outputVar : "aiSummary"];
    const name = node.type === "SET_VARIABLE" || node.type === "SAVE_WHATSAPP_NUMBER" ? node.config.name
      : node.type === "ASK_QUESTION" || node.type === "ASK_LOCATION" ? node.config.saveAs : null;
    return typeof name === "string" && /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) ? [name] : [];
  })));

  function insertVariable(key: string) {
    const placeholder = `{{${key}}}`;
    const { start, end } = selection.current ?? { start: text.length, end: text.length };
    const nextText = `${text.slice(0, start)}${placeholder}${text.slice(end)}`;
    if (nextText.length > 4096) return;
    insertedCaret.current = start + placeholder.length;
    patch({ text: nextText });
  }

  return (
    <div className="space-y-3">
      <div className="relative pe-9">
      <label className="block text-xs font-medium text-[var(--nx-text)]">
        Message
        <textarea ref={textarea} aria-label="Message text" rows={6} value={text} maxLength={4096}
          onChange={(event) => patch({ text: event.target.value })} placeholder="Thanks for messaging us!"
          onSelect={(event) => { selection.current = { start: event.currentTarget.selectionStart, end: event.currentTarget.selectionEnd }; }}
          className={fieldInput} />
      </label>
      <Popover.Root>
        <Popover.Trigger asChild>
          <button type="button" aria-label="Insert a variable" title="Insert a variable" className={`${editorControl} absolute end-0 top-5 w-8 px-0`}><Braces aria-hidden="true" className="h-4 w-4" /></button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content data-portal-appearance-overlay aria-label="Message variables" align="start" sideOffset={5} collisionPadding={8}
            className="z-50 max-h-72 w-60 overflow-y-auto rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] p-2 text-[var(--nx-text)] shadow-lg"
            onCloseAutoFocus={(event) => {
              if (insertedCaret.current === null) return;
              event.preventDefault();
              textarea.current?.focus();
              textarea.current?.setSelectionRange(insertedCaret.current, insertedCaret.current);
              insertedCaret.current = null;
            }}>
            {messageVariableGroups.map((group) => (
              <div key={group.label}>
                <p className="px-2 py-1 text-xs font-semibold text-[var(--nx-muted)]">{group.label}</p>
                {group.variables.map(({ key, label }) => (
                  <Popover.Close asChild key={key}>
                    <button type="button" onClick={() => insertVariable(key)} className={`mb-1 w-full !justify-between ${editorControl}`}>
                      {label}<code className="text-[10px] text-[var(--nx-muted)]">{key}</code>
                    </button>
                  </Popover.Close>
                ))}
              </div>
            ))}
            {stepVariables.length > 0 && <>
              <p className="px-2 py-1 text-xs font-semibold text-[var(--nx-muted)]">Saved by steps</p>
              {stepVariables.map((key) => (
                <Popover.Close asChild key={key}>
                  <button type="button" onClick={() => insertVariable(key)} className={`mb-1 w-full !justify-start ${editorControl}`}><code>{key}</code></button>
                </Popover.Close>
              ))}
            </>}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      </div>
      <label className="flex cursor-pointer items-center justify-between gap-2 text-xs font-medium text-[var(--nx-text)]">
        Show link preview
        <input type="checkbox" role="switch" checked={config.previewUrl === true} className="peer sr-only"
          onChange={(event) => patch({ previewUrl: event.target.checked })} />
        <span aria-hidden="true" className={messageToggle} />
      </label>
    </div>
  );
}

function MessageFallbackFields({ config, patch }: { config: NexaNode["config"]; patch: (config: NexaNode["config"]) => void }) {
  const fallbackId = typeof config.fallbackTemplateId === "string" ? config.fallbackTemplateId : "";
  const fallbackValues = Array.isArray(config.fallbackBodyParams) ? config.fallbackBodyParams : [];
  const [choosingTemplate, setChoosingTemplate] = useState(Boolean(fallbackId));
  const [retry, setRetry] = useState(0);
  const [templates, setTemplates] = useState<FallbackTemplate[] | null>(null);
  const [templateError, setTemplateError] = useState(false);
  const fallback = templates?.find(({ id }) => id === fallbackId);
  const useTemplate = Boolean(fallbackId) || choosingTemplate;
  useEffect(() => {
    if (!useTemplate) return;
    const controller = new AbortController();
    void api.get<FallbackTemplate[]>("/api/v1/flows/fallback-templates", { signal: controller.signal }).then(
      (items) => { if (!controller.signal.aborted) setTemplates(items); },
      () => { if (!controller.signal.aborted) setTemplateError(true); },
    );
    return () => controller.abort();
  }, [useTemplate, retry]);

  return (
    <div className="space-y-2 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-canvas)] p-2.5">
      <label className="block text-xs font-medium text-[var(--nx-text)]">
        Outside the 24-hour messaging window
        <select className={fieldInput} value={useTemplate ? "template" : "stop"} onChange={(event) => {
          const enable = event.target.value === "template";
          setChoosingTemplate(enable);
          if (!enable) {
            setTemplates(null);
            setTemplateError(false);
            patch(stopOutsideWindow);
          }
        }}>
          <option value="stop">Stop this path</option>
          <option value="template">Send an approved template</option>
        </select>
      </label>
      {useTemplate && (templateError ? (
        <div className="space-y-1">
          <p role="alert" className="text-xs text-red-700">Could not load approved templates.</p>
          <button type="button" className={editorControl} onClick={() => { setTemplateError(false); setRetry((value) => value + 1); }}>Retry templates</button>
        </div>
      ) : templates === null ? <p role="status" className="text-xs text-[var(--nx-muted)]">Loading approved templates…</p>
        : templates.length === 0 && !fallbackId ? <p role="status" className="text-xs text-[var(--nx-muted)]">No eligible approved templates on the primary WhatsApp number.</p>
        : <>
          <label className="block text-xs font-medium text-[var(--nx-text)]">
            Approved template
            <select className={fieldInput} value={fallbackId} onChange={(event) => {
              const id = event.target.value;
              const template = templates.find((item) => item.id === id);
              patch({ fallbackTemplateId: id || null, fallbackBodyParams: template ? Array.from({ length: template.bodyParamsCount }, () => "") : [] });
            }}>
              <option value="">Choose a template</option>
              {fallbackId && !fallback && <option value={fallbackId} disabled>Saved template unavailable</option>}
              {templates.map((template) => <option key={template.id} value={template.id}>{template.name} · {template.language}</option>)}
            </select>
          </label>
          {fallback && <p className="whitespace-pre-wrap break-words text-xs text-[var(--nx-muted)]">{fallback.bodyText}</p>}
          {fallback && Array.from({ length: fallback.bodyParamsCount }, (_, index) => (
            <label key={index} className="block text-xs font-medium text-[var(--nx-text)]">
              Template body value {index + 1}
              <input className={fieldInput} maxLength={1000} placeholder="Text or {{variable}}" value={String(fallbackValues[index] ?? "")}
                onChange={(event) => patch({ fallbackBodyParams: Array.from({ length: fallback.bodyParamsCount }, (_, offset) =>
                  index === offset ? event.target.value : String(fallbackValues[offset] ?? "")) })} />
            </label>
          ))}
        </>)}
    </div>
  );
}

function MediaStepFields({ type, config, patch }: { type: string; config: NexaNode["config"]; patch: (config: NexaNode["config"]) => void }) {
  const kind = MEDIA_MESSAGE_KINDS[type];
  const label = MESSAGE_TYPES[type].label;
  const spec = WA_MEDIA[kind];
  const mediaUrl = typeof config.mediaUrl === "string" ? config.mediaUrl : "";
  const [uploading, setUploading] = useState(false);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState("");
  const [library, setLibrary] = useState<FlowMediaAsset[] | null>(null);
  const [libraryError, setLibraryError] = useState("");
  const uploadInput = useRef<HTMLInputElement>(null);
  const libraryDialog = useRef<HTMLDialogElement>(null);
  const libraryRequest = useRef<AbortController | null>(null);
  const active = useRef(false);
  const currentConfig = useRef({ config, patch });
  useEffect(() => { currentConfig.current = { config, patch }; }, [config, patch]);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; libraryRequest.current?.abort(); };
  }, []);

  function selectMedia(url: string, name: string) {
    const current = currentConfig.current;
    current.patch({ mediaUrl: url, ...(kind === "document" && !current.config.filename ? { filename: name } : {}) });
    setFileName(name);
  }

  async function openLibrary() {
    if (!libraryDialog.current?.open) libraryDialog.current?.showModal();
    libraryRequest.current?.abort();
    const request = new AbortController();
    libraryRequest.current = request;
    setLibrary(null);
    setLibraryError("");
    try {
      const assets = await listFlowMedia(kind, request.signal);
      if (!request.signal.aborted) setLibrary(assets);
    } catch (cause) {
      if (!request.signal.aborted) setLibraryError(cause instanceof Error ? cause.message : "Unable to load uploads.");
    }
  }

  async function upload(file: File) {
    const problems = validateMediaUpload(kind, file.type, file.size);
    if (file.size > 20 * 1024 * 1024 && spec.maxBytes > 20 * 1024 * 1024) problems.push("Upload a file of 20 MB or smaller.");
    if (problems.length) {
      setError(problems.join(" "));
      return;
    }
    setUploading(true);
    setError("");
    try {
      const { url } = await uploadFlowMedia(file, kind);
      if (!active.current) return;
      selectMedia(url, file.name);
    } catch (cause) {
      if (active.current) setError(cause instanceof Error ? cause.message : "Upload failed. Try again.");
    } finally {
      if (active.current) setUploading(false);
    }
  }

  return <div className="space-y-2">
    <fieldset>
      <legend className="mb-1.5 text-xs font-medium text-[var(--nx-text)]">File</legend>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" disabled={uploading} onClick={() => uploadInput.current?.click()} className={editorControl}>
          <Upload size={15} aria-hidden="true" /> Upload
        </button>
        <button type="button" aria-haspopup="dialog" disabled={uploading} onClick={() => void openLibrary()} className={editorControl}>
          <ImageIcon size={15} aria-hidden="true" /> Library
        </button>
      </div>
      <input ref={uploadInput} type="file" aria-label={`${label} file upload`} accept={spec.mime.join(",")} disabled={uploading} hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void upload(file);
        }} />
    </fieldset>
    <dialog ref={libraryDialog} onClose={() => libraryRequest.current?.abort()} aria-label={`${label} library`} className={`${editorDialog} max-w-md`}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="font-semibold">{label} library</h3>
        <button type="button" onClick={() => libraryDialog.current?.close()} aria-label="Close media library" className={editorControl}><X size={16} aria-hidden="true" /></button>
      </div>
      {libraryError ? <div className="space-y-2"><p role="alert" className="text-sm">{libraryError}</p><button type="button" onClick={() => void openLibrary()} className={editorControl}>Retry</button></div>
        : library === null ? <p role="status" className="text-sm text-[var(--nx-muted)]">Loading recent uploads…</p>
        : library.length === 0 ? <p className="text-sm text-[var(--nx-muted)]">No recent uploads of this type.</p>
        : <ul className="grid gap-1.5">
          {library.map((asset) => <li key={asset.id}>
            <button type="button" className={`${editorControl} w-full justify-start break-all text-start`} onClick={() => {
              selectMedia(asset.url, asset.fileName);
              libraryDialog.current?.close();
            }}>
              <span className="min-w-0 flex-1">{asset.fileName}</span>
              <span className="shrink-0 text-xs text-[var(--nx-muted)]">{Math.max(1, Math.round(asset.sizeBytes / 1024))} KB</span>
            </button>
          </li>)}
        </ul>}
    </dialog>
    {uploading && <p role="status" className="text-xs text-[var(--nx-muted)]">Uploading {label.toLowerCase()}…</p>}
    {fileName && !uploading && <p role="status" className="break-words text-xs text-[var(--ag-green-strong)]">{fileName} uploaded.</p>}
    {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
    {kind === "sticker" && <p className="text-xs text-[var(--nx-muted)]">Use a 512 × 512 WebP file up to 100 KB.</p>}
    <label className="block text-xs font-medium text-[var(--nx-text)]">
      {label} URL (public https link)
      <input value={mediaUrl} disabled={uploading} onChange={(event) => { setFileName(""); patch({ mediaUrl: event.target.value }); }}
        placeholder="https://example.com/file" className={fieldInput} />
    </label>
    {!mediaUrl.trim() && !uploading && <p className="text-xs font-medium text-amber-700">Still to do: Add the file.</p>}
    {kind !== "audio" && kind !== "sticker" && <label className="block text-xs font-medium text-[var(--nx-text)]">
      Caption (optional)
      <textarea rows={3} value={typeof config.caption === "string" ? config.caption : ""} disabled={uploading} onChange={(event) => patch({ caption: event.target.value })} className={fieldInput} />
    </label>}
    {kind === "document" && <label className="block text-xs font-medium text-[var(--nx-text)]">
      Filename (optional)
      <input value={typeof config.filename === "string" ? config.filename : ""} disabled={uploading} onChange={(event) => patch({ filename: event.target.value })}
        placeholder="brochure.pdf" className={fieldInput} />
    </label>}
  </div>;
}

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
      <label className="block text-xs font-medium text-[var(--nx-muted)]">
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
      <label className="block text-xs font-medium text-[var(--nx-muted)]">
        Message text (optional)
        <textarea
          rows={2}
          value={str("body")}
          onChange={(e) => patch({ body: e.target.value })}
          placeholder="Please fill this quick form 👇"
          className={fieldInput}
        />
      </label>
      <label className="block text-xs font-medium text-[var(--nx-muted)]">
        Button label
        <input
          value={str("ctaLabel")}
          onChange={(e) => patch({ ctaLabel: e.target.value })}
          placeholder="Fill form"
          maxLength={20}
          className={fieldInput}
        />
      </label>
      <label className="flex items-center gap-2 text-xs font-medium text-[var(--nx-muted)]">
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

function IntentSettings({config,patch}: {config: Record<string, unknown>;patch:(p:Record<string,unknown>)=>void}) {
  const [entry,setEntry]=useState("");
  const labels=Array.isArray(config.labels)?config.labels.filter((s):s is string=>typeof s==="string"):["general","sales","support"];
  const value=entry.trim().toLowerCase();
  const valid=!!value && !["unknown","default","__proto__","prototype","constructor"].includes(value)
    && labels.length<24 && !labels.some(label=>label.toLowerCase()===value);
  function add(){if(valid){patch({labels:[...labels,value]});setEntry("");}}
  return <fieldset className="space-y-2 text-xs">
    <legend className="font-semibold">Customer intents</legend>
    <div className="flex flex-wrap gap-1">{labels.map((label,i)=><button key={i} type="button" className={editorControl}
      aria-label={"Remove intent "+label} disabled={labels.length===1} onClick={()=>patch({labels:labels.filter((_,j)=>i!==j)})}>{label} ×</button>)}</div>
    <div className="flex gap-2"><input className={fieldInput} aria-label="New intent" placeholder="e.g. return request" value={entry} maxLength={60}
      onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();add();}}} onChange={e=>setEntry(e.target.value)}/>
      <button type="button" className={editorControl} onClick={add} disabled={!valid}>Add intent</button></div>
    <p className="text-[var(--nx-muted)]">{value && !valid?"Enter a unique, non-reserved intent. Maximum 24.":"Add a Switch after this step and match aiIntent. Use the default route for unknown or unmatched replies."}</p>
    <label className="block">Business context<textarea className={fieldInput} rows={3} maxLength={1500} placeholder="Explain how your team distinguishes these requests." value={typeof config.context==="string"?config.context:""} onChange={e=>patch({context:e.target.value})}/></label>
    <label className="block">Text to classify<input className={fieldInput} value={typeof config.text==="string"?config.text:""} placeholder="Incoming message by default" onChange={e=>patch({text:e.target.value})}/></label>
    <p>Outputs <code>aiIntent</code> and <code>aiIntentConfidence</code>. Real classification uses the configured AI service.</p>
  </fieldset>;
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
    case "AI_CLASSIFY_INTENT":
      return <IntentSettings config={config} patch={patch}/>;
    case "AI_SUMMARIZE":
      return <fieldset className="space-y-3 text-xs">
        <legend className="font-semibold">Conversation summary</legend>
        <label className="block">Summary focus<textarea rows={3} maxLength={1500} value={str("focus")} onChange={e=>patch({focus:e.target.value})} className={fieldInput}/></label>
        <label className="block">Recent messages<select value={num("lookback",40)} onChange={e=>patch({lookback:Number(e.target.value)})} className={fieldInput}>
          {Array.from(new Set([5,10,20,40,50,num("lookback",40)])).map(n=><option key={n} value={n}>{n}</option>)}
        </select></label>
        <label className="block">Text if there is no chat<textarea rows={2} className={fieldInput} value={str("text")} placeholder="Incoming message by default" onChange={e=>patch({text:e.target.value})}/></label>
        <p>Saved as <code>{str("outputVar","aiSummary")}</code> for later steps. Use Add note to share the summary with your team.</p>
      </fieldset>;
    case "SEND_TEMPLATE": {
      const params = Array.isArray(config.bodyParams)
        ? (config.bodyParams as unknown[]).map(String).join(", ")
        : "";
      return (
        <div className="space-y-2">
          <label className="block text-xs font-medium text-[var(--nx-muted)]">
            Template name
            <input
              value={str("templateName")}
              onChange={(e) => patch({ templateName: e.target.value })}
              className={fieldInput}
            />
          </label>
          <label className="block text-xs font-medium text-[var(--nx-muted)]">
            Language code
            <input
              value={str("languageCode", "en")}
              onChange={(e) => patch({ languageCode: e.target.value })}
              className={fieldInput}
            />
          </label>
          <label className="block text-xs font-medium text-[var(--nx-muted)]">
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
        <label className="block text-xs font-medium text-[var(--nx-muted)]">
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
        <label className="block text-xs font-medium text-[var(--nx-muted)]">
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
        <label className="block text-xs font-medium text-[var(--nx-muted)]">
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
          <label className="block text-xs font-medium text-[var(--nx-muted)]">
            URL
            <input
              value={str("url", "https://")}
              onChange={(e) => patch({ url: e.target.value })}
              className={fieldInput}
            />
          </label>
          <label className="block text-xs font-medium text-[var(--nx-muted)]">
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
    case "LOOKUP_ORDER": {
      const prefix = str("saveAs") || "order";
      return (
        <div className="space-y-2 text-xs text-[var(--nx-text)]">
          <label className="block font-medium">Order reference (optional)
            <input value={str("orderReference")} maxLength={120} onChange={(event) => patch({ orderReference: event.target.value })}
              placeholder="{{order_reference}}" className={fieldInput} />
          </label>
          <p className="text-[var(--nx-muted)]">Leave blank to check the latest order linked to this contact.</p>
          <label className="block font-medium">Save order as
            <input value={str("saveAs", "order")} maxLength={40}
              onChange={(event) => patch({ saveAs: event.target.value })} className={fieldInput} />
          </label>
          <p className="text-[var(--nx-muted)]">Use {`{{${prefix}.status}}`} and {`{{${prefix}.reference}}`} after Found.</p>
        </div>
      );
    }
    case "PAYMENT_LINK":
      return (
        <div className="space-y-2 text-xs">
          <label className="block font-medium text-[var(--nx-muted)]">Amount in rupees
            <input inputMode="decimal" value={str("amount")} maxLength={80} onChange={(e) => patch({ amount: e.target.value })} placeholder="499" className={fieldInput} />
          </label>
          <label className="block font-medium text-[var(--nx-muted)]">What the payment is for
            <input value={str("description")} maxLength={200} onChange={(e) => patch({ description: e.target.value })} placeholder="Consultation fee" className={fieldInput} />
          </label>
          <label className="block font-medium text-[var(--nx-muted)]">Wait for the payment (hours)
            <input type="number" min={1} max={168} value={Math.round(num("timeoutMinutes", 1440) / 60)} onChange={(e) => patch({ timeoutMinutes: Math.min(168, Math.max(1, Number(e.target.value) || 1)) * 60 })} className={fieldInput} />
          </label>
          <p className="text-[var(--nx-muted)]">Uses your own Razorpay account. Set up its webhook under Payment links so the chatbot continues as soon as the customer pays; without it, the payment is checked when the wait ends.</p>
        </div>
      );
    case "BOOK_APPOINTMENT":
      return <BookingStepForm config={config} patch={patch} />;
    case "ASK_QUESTION":
    case "ASK_LOCATION": {
      const answerType = str("answerType", "text");
      const options = Array.isArray(config.options) ? (config.options as string[]) : [];
      return (
        <div className="space-y-2">
          <label className="block text-xs font-medium text-[var(--nx-muted)]">{type === "ASK_LOCATION" ? "Message above the Send location button" : "Question"}
            <textarea rows={3} value={str("question")} onChange={(e) => patch({ question: e.target.value })} placeholder={type === "ASK_LOCATION" ? "Please share your location." : "What is your email address?"} className={fieldInput} />
          </label>
          {type === "ASK_QUESTION" && (
            <label className="block text-xs font-medium text-[var(--nx-muted)]">Answer must be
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
            <label className="block text-xs font-medium text-[var(--nx-muted)]">Options (one per line; customers can reply with the number)
              <textarea rows={3} value={options.join("\n")} onChange={(e) => patch({ options: e.target.value.split("\n").slice(0, 20) })} className={fieldInput} />
            </label>
          )}
          {type === "ASK_QUESTION" && answerType === "number" && (
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-xs font-medium text-[var(--nx-muted)]">Minimum
                <input type="number" value={String(config.min ?? "")} onChange={(e) => patch({ min: e.target.value === "" ? undefined : Number(e.target.value) })} className={fieldInput} />
              </label>
              <label className="block text-xs font-medium text-[var(--nx-muted)]">Maximum
                <input type="number" value={String(config.max ?? "")} onChange={(e) => patch({ max: e.target.value === "" ? undefined : Number(e.target.value) })} className={fieldInput} />
              </label>
            </div>
          )}
          <label className="block text-xs font-medium text-[var(--nx-muted)]">Save the answer as variable
            <input value={str("saveAs")} onChange={(e) => patch({ saveAs: e.target.value.replace(/[^A-Za-z0-9_]/g, "") })} placeholder="email" className={fieldInput} />
          </label>
          {type === "ASK_QUESTION" && (
            <label className="block text-xs font-medium text-[var(--nx-muted)]">Also save on the contact as field (optional)
              <input value={str("saveToContactField")} onChange={(e) => patch({ saveToContactField: e.target.value.replace(/[^A-Za-z0-9_]/g, "") })} placeholder="email" className={fieldInput} />
            </label>
          )}
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs font-medium text-[var(--nx-muted)]">Retries
              <input type="number" min={0} max={5} value={num("retries", 2)} onChange={(e) => patch({ retries: Math.min(5, Math.max(0, Number(e.target.value) || 0)) })} className={fieldInput} />
            </label>
            <label className="block text-xs font-medium text-[var(--nx-muted)]">No-reply timeout (minutes, 0 = wait)
              <input type="number" min={0} value={Math.round(num("timeoutSeconds", 0) / 60)} onChange={(e) => patch({ timeoutSeconds: Math.min(43200, Math.max(0, Number(e.target.value) || 0)) * 60 })} className={fieldInput} />
            </label>
          </div>
          <label className="block text-xs font-medium text-[var(--nx-muted)]">Message when the answer is not valid (optional)
            <input value={str("retryMessage")} onChange={(e) => patch({ retryMessage: e.target.value })} placeholder="Sorry, I didn't get that. Please try again." className={fieldInput} />
          </label>
          <p className="text-[10px] text-[var(--nx-muted)]">Outputs: Answered, Gave up after the retries{num("timeoutSeconds", 0) > 0 ? ", and No reply" : ""}.</p>
        </div>
      );
    }
    case "LOCATION": {
      const latitude = String(config.latitude ?? "");
      const longitude = String(config.longitude ?? "");
      const invalidCoordinates = !latitude.trim() || !longitude.trim() ||
        !Number.isFinite(Number(latitude)) || Math.abs(Number(latitude)) > 90 ||
        !Number.isFinite(Number(longitude)) || Math.abs(Number(longitude)) > 180;
      return (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs font-medium text-[var(--nx-muted)]">Latitude
              <input inputMode="decimal" value={latitude} onChange={(e) => patch({ latitude: e.target.value })} placeholder="28.6139" className={fieldInput} />
            </label>
            <label className="block text-xs font-medium text-[var(--nx-muted)]">Longitude
              <input inputMode="decimal" value={longitude} onChange={(e) => patch({ longitude: e.target.value })} placeholder="77.2090" className={fieldInput} />
            </label>
          </div>
          {invalidCoordinates && <p className="text-xs font-medium text-amber-700">Still to do: Set the location.</p>}
          <label className="block text-xs font-medium text-[var(--nx-muted)]">Place name (optional)
            <input value={str("name")} onChange={(e) => patch({ name: e.target.value })} className={fieldInput} />
          </label>
          <label className="block text-xs font-medium text-[var(--nx-muted)]">Address (optional)
            <input value={str("address")} onChange={(e) => patch({ address: e.target.value })} className={fieldInput} />
          </label>
        </div>
      );
    }
    case "CONTACT_CARD": {
      const contacts = Array.isArray(config.contacts) ? config.contacts.filter((contact): contact is Record<string, string> => Boolean(contact && typeof contact === "object")) : [];
      const setContact = (index: number, key: string, value: string) =>
        patch({ contacts: contacts.map((c, i) => (i === index ? { ...c, [key]: value } : c)) });
      return (
        <div className="space-y-2">
          {contacts.map((c, index) => (
            <fieldset key={index} className="space-y-1 rounded-md border border-slate-200 p-2">
              <legend className="px-1 text-[10px] font-semibold text-[var(--nx-muted)]">Contact {index + 1}</legend>
              <label className="block text-xs text-[var(--nx-text)]">Name<input aria-label={`Contact ${index + 1} name`} value={c.name ?? ""} onChange={(e) => setContact(index, "name", e.target.value)} className={fieldInput} /></label>
              <label className="block text-xs text-[var(--nx-text)]">Phone<input aria-label={`Contact ${index + 1} phone`} inputMode="tel" value={c.phone ?? ""} onChange={(e) => setContact(index, "phone", e.target.value)} placeholder="+91 98100 00000" className={fieldInput} /></label>
              <label className="block text-xs text-[var(--nx-text)]">Email (optional)<input aria-label={`Contact ${index + 1} email`} inputMode="email" value={c.email ?? ""} onChange={(e) => setContact(index, "email", e.target.value)} className={fieldInput} /></label>
              <label className="block text-xs text-[var(--nx-text)]">Organization (optional)<input aria-label={`Contact ${index + 1} organization`} value={c.organization ?? ""} onChange={(e) => setContact(index, "organization", e.target.value)} className={fieldInput} /></label>
              <button type="button" aria-label={`Remove contact ${index + 1}`} onClick={() => patch({ contacts: contacts.filter((_, i) => i !== index) })} className={editorControl}><X aria-hidden="true" className="h-4 w-4" /> Remove</button>
            </fieldset>
          ))}
          {contacts.length < 5 && (
            <button type="button" onClick={() => patch({ contacts: [...contacts, { name: "", phone: "" }] })} className={editorControl}><Plus aria-hidden="true" className="h-4 w-4" /> Add contact</button>
          )}
          {!contacts.some(({ name, phone }) => String(name ?? "").trim() && String(phone ?? "").trim()) && <p className="text-xs font-medium text-amber-700">Still to do: Add a contact name and phone.</p>}
        </div>
      );
    }
    case "GO_TO_STEP":
      return (
        <label className="block text-xs font-medium text-[var(--nx-muted)]">Jump to step
          <select value={str("targetNodeId")} onChange={(e) => patch({ targetNodeId: e.target.value })} className={fieldInput}>
            <option value="">Choose a step</option>
            {steps.map((step) => <option key={step.id} value={step.id}>{step.label}</option>)}
          </select>
          <span className="mt-1 block text-[10px] text-[var(--nx-muted)]">A run stops after its step limit, so loops cannot run forever.</span>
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
          <p className="text-[11px] text-[var(--nx-muted)]">
            {type === "AB_SPLIT" ? "Each contact always gets the same path." : "Each run picks a path at random."} Connect each path from its dot on the step.
          </p>
          {paths.map((p, index) => (
            <div key={p.id} className="grid grid-cols-[1fr_4.5rem_auto] items-end gap-1">
              <label className="block text-[11px] text-[var(--nx-muted)]">Path name
                <input value={p.label ?? ""} onChange={(e) => setPath(index, { label: e.target.value })} className={fieldInput} />
              </label>
              <label className="block text-[11px] text-[var(--nx-muted)]">Weight
                <input type="number" min={1} value={p.weight ?? 1} onChange={(e) => setPath(index, { weight: Math.max(1, Number(e.target.value) || 1) })} className={fieldInput} />
              </label>
              <span className="pb-2 text-[11px] text-[var(--nx-muted)]">{total ? Math.round(((Number(p.weight) || 0) / total) * 100) : 0}%</span>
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
      return <p className="text-xs text-[var(--nx-muted)]">Follows <strong>Open</strong> during your business hours and <strong>Closed</strong> outside them. If business hours are switched off, the chat counts as open.</p>;
    case "SET_VARIABLE":
      return (
        <div className="space-y-2">
          <label className="block text-xs font-medium text-[var(--nx-muted)]">Variable name
            <input value={str("name")} onChange={(e) => patch({ name: e.target.value.replace(/[^A-Za-z0-9_]/g, "") })} placeholder="city" className={fieldInput} />
          </label>
          <label className="block text-xs font-medium text-[var(--nx-muted)]">Value
            <input value={str("value")} onChange={(e) => patch({ value: e.target.value })} placeholder="{{lastReplyText}}" className={fieldInput} />
          </label>
          <label className="flex items-center gap-2 text-xs text-[var(--nx-muted)]">
            <input type="checkbox" checked={config.saveToContact === true} onChange={(e) => patch({ saveToContact: e.target.checked })} />
            Also save it on the contact as a custom field
          </label>
        </div>
      );
    case "SAVE_WHATSAPP_NUMBER":
      return (
        <div className="space-y-2">
          <label className="block text-xs font-medium text-[var(--nx-muted)]">Save in variable
            <input value={str("name", "whatsapp_number")} onChange={(e) => patch({ name: e.target.value.replace(/[^A-Za-z0-9_]/g, "") })} className={fieldInput} />
          </label>
          <label className="flex items-center gap-2 text-xs text-[var(--nx-muted)]">
            <input type="checkbox" checked={config.saveToContact === true} onChange={(e) => patch({ saveToContact: e.target.checked })} />
            Also save it on the contact as a custom field
          </label>
          <p className="text-xs text-[var(--nx-muted)]">Saves the customer&apos;s WhatsApp number, e.g. to send to a sheet or another system.</p>
        </div>
      );
    case "SHEETS_ADD_ROW":
      return <SheetsAddRowFields config={config} patch={patch} />;
    case "REMOVE_TAG":
      return (
        <label className="block text-xs font-medium text-[var(--nx-muted)]">Tag to remove
          <input value={str("tag")} onChange={(e) => patch({ tag: e.target.value })} placeholder="vip" className={fieldInput} />
        </label>
      );
    case "UPDATE_CONTACT": {
      const fields = config.fields && typeof config.fields === "object" ? (config.fields as Record<string, string>) : {};
      const entries = Object.entries(fields);
      return (
        <div className="space-y-2">
          <label className="block text-xs font-medium text-[var(--nx-muted)]">Name (leave empty to keep)
            <input value={str("name")} onChange={(e) => patch({ name: e.target.value })} placeholder="{{full_name}}" className={fieldInput} />
          </label>
          <label className="block text-xs font-medium text-[var(--nx-muted)]">Email (leave empty to keep)
            <input value={str("email")} onChange={(e) => patch({ email: e.target.value })} placeholder="{{email}}" className={fieldInput} />
          </label>
          <p className="text-[11px] font-medium text-[var(--nx-muted)]">Custom fields</p>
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
          <label className="block text-xs font-medium text-[var(--nx-muted)]">Assign to
            <select value={str("mode", "next_available")} onChange={(e) => patch({ mode: e.target.value })} className={fieldInput}>
              <option value="next_available">Next available agent</option>
              <option value="team">A team (round-robin)</option>
              <option value="agent">A specific agent</option>
            </select>
          </label>
          {str("mode") === "team" && (
            <label className="block text-xs font-medium text-[var(--nx-muted)]">Team ID
              <input value={str("teamId")} onChange={(e) => patch({ teamId: e.target.value })} className={fieldInput} />
            </label>
          )}
          {str("mode") === "agent" && (
            <label className="block text-xs font-medium text-[var(--nx-muted)]">Agent user ID
              <input value={str("agentId")} onChange={(e) => patch({ agentId: e.target.value })} className={fieldInput} />
            </label>
          )}
        </div>
      );
    case "ADD_NOTE":
      return (
        <label className="block text-xs font-medium text-[var(--nx-muted)]">Internal note (customers never see it)
          <textarea rows={3} value={str("text")} onChange={(e) => patch({ text: e.target.value })} placeholder="Asked for a callback about {{service}}" className={fieldInput} />
        </label>
      );
    case "NOTIFY_AGENT":
      return (
        <div className="space-y-2">
          <p className="text-[11px] text-[var(--nx-muted)]">Alerts the assigned agent, or Business Admins and Team Leads when nobody is assigned.</p>
          <label className="block text-xs font-medium text-[var(--nx-muted)]">Title
            <input value={str("title")} onChange={(e) => patch({ title: e.target.value })} placeholder="{{contactName}} wants a person" className={fieldInput} />
          </label>
          <label className="block text-xs font-medium text-[var(--nx-muted)]">Details (optional)
            <textarea rows={2} value={str("body")} onChange={(e) => patch({ body: e.target.value })} className={fieldInput} />
          </label>
        </div>
      );
    case "SET_CHAT_STATUS":
      return (
        <label className="block text-xs font-medium text-[var(--nx-muted)]">Chat status
          <select value={str("status", "done")} onChange={(e) => patch({ status: e.target.value })} className={fieldInput}>
            <option value="open">Open</option>
            <option value="done">Done</option>
          </select>
        </label>
      );
    case "MOVE_DEAL_STAGE":
      return (
        <label className="block text-xs font-medium text-[var(--nx-muted)]">Move the contact&apos;s open deal to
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
          <label className="block text-xs font-medium text-[var(--nx-muted)]">
            Body text
            <textarea
              rows={3}
              value={str("body")}
              onChange={(e) => patch({ body: e.target.value })}
              className={fieldInput}
            />
          </label>
          <label className="block text-xs font-medium text-[var(--nx-muted)]">
            Button label
            <input
              value={str("displayText", "Open")}
              maxLength={20}
              onChange={(e) => patch({ displayText: e.target.value })}
              className={fieldInput}
            />
          </label>
          <label className="block text-xs font-medium text-[var(--nx-muted)]">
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
          <label className="block text-xs font-medium text-[var(--nx-muted)]">
            Body text
            <textarea
              rows={3}
              value={str("body")}
              onChange={(e) => patch({ body: e.target.value })}
              className={fieldInput}
            />
          </label>
          <label className="block text-xs font-medium text-[var(--nx-muted)]">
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
          <label className="block text-xs font-medium text-[var(--nx-muted)]">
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
          <label className="block text-xs font-medium text-[var(--nx-muted)]">
            Header
            <input
              value={str("header")}
              onChange={(e) => patch({ header: e.target.value })}
              placeholder="Shop with us"
              className={fieldInput}
            />
          </label>
          <label className="block text-xs font-medium text-[var(--nx-muted)]">
            Body text
            <textarea
              rows={2}
              value={str("body")}
              onChange={(e) => patch({ body: e.target.value })}
              placeholder="Browse our products and add to cart:"
              className={fieldInput}
            />
          </label>
          <label className="block text-xs font-medium text-[var(--nx-muted)]">
            Section title
            <input
              value={str("sectionTitle")}
              onChange={(e) => patch({ sectionTitle: e.target.value })}
              placeholder="Products"
              className={fieldInput}
            />
          </label>
          <label className="block text-xs font-medium text-[var(--nx-muted)]">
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
        <label className="block text-xs font-medium text-[var(--nx-muted)]">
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
          <label className="block text-xs font-medium text-[var(--nx-muted)]">
            API URL
            <input
              value={str("url", "https://")}
              onChange={(e) => patch({ url: e.target.value })}
              className={fieldInput}
            />
          </label>
          <label className="block text-xs font-medium text-[var(--nx-muted)]">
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
          <label className="block text-xs font-medium text-[var(--nx-muted)]">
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
  // ADR-091: booking staff for the optional "With" person.
  const [staff, setStaff] = useState<Array<{ userId: string; displayName: string; active: boolean; memberActive: boolean }>>([]);
  useEffect(() => {
    api.get<typeof services>("/api/v1/services").then((list) => setServices(list.filter((s) => s.isActive))).catch(() => setServices([]));
    api.get<{ staff: typeof staff }>("/api/v1/appointments/staff").then((r) => setStaff(r.staff.filter((s) => s.active && s.memberActive))).catch(() => setStaff([]));
  }, []);
  const str = (k: string) => (typeof config[k] === "string" ? (config[k] as string) : "");
  return (
    <div className="space-y-2">
      <p className="text-[11px] text-[var(--nx-muted)]">
        Offers up to 10 free times from Appointments → Availability, holds the chosen one while the customer confirms, then books it without double-booking.
        Use {"{{appointment_day}}"}, {"{{appointment_time}}"}, {"{{appointment_service}}"} and {"{{appointment_staff}}"} (who it is with) after Booked.
      </p>
      <label className="block text-xs font-medium text-[var(--nx-muted)]">Message above the list
        <textarea rows={2} value={str("question")} onChange={(e) => patch({ question: e.target.value })} className={fieldInput} />
      </label>
      <label className="block text-xs font-medium text-[var(--nx-muted)]">Service
        <select value={str("serviceId")} onChange={(e) => patch({ serviceId: e.target.value })} className={fieldInput}>
          <option value="">Default service from Availability</option>
          {services.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.durationMinutes} min</option>)}
        </select>
      </label>
      {(staff.length > 0 || str("staffUserId")) && (
        <label className="block text-xs font-medium text-[var(--nx-muted)]">With
          <select value={str("staffUserId")} onChange={(e) => patch({ staffUserId: e.target.value })} className={fieldInput}>
            <option value="">Anyone free (fairest share)</option>
            {staff.map((s) => <option key={s.userId} value={s.userId}>{s.displayName}</option>)}
            {str("staffUserId") && !staff.some((s) => s.userId === str("staffUserId")) && (
              <option value={str("staffUserId")}>Someone no longer taking bookings (anyone free is offered)</option>
            )}
          </select>
        </label>
      )}
      <div className="grid grid-cols-2 gap-2">
        <label className="block text-xs font-medium text-[var(--nx-muted)]">Offer days ahead
          <input type="number" min={1} max={30} value={Number(config.days ?? 7)} onChange={(e) => patch({ days: Math.min(30, Math.max(1, Number(e.target.value) || 1)) })} className={fieldInput} />
        </label>
        <label className="block text-xs font-medium text-[var(--nx-muted)]">No reply after (minutes, 0 = wait)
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
      <p className="text-[11px] font-medium text-[var(--nx-muted)]">Save response fields as variables</p>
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
      <label className="flex items-center gap-2 text-xs text-[var(--nx-muted)]">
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
      <CustomerBubble text={body} buttons={buttons} />
      <p className="text-xs text-[var(--nx-muted)]">{branching ? "Each reply can open a different branch. Test each button before publishing." : "The bot continues immediately. Enable waiting to route each button separately."}</p>
      <label className="block text-xs font-medium text-[var(--nx-muted)]">
        Body text
        <textarea
          rows={3}
          value={body}
          onChange={(e) => patch({ body: e.target.value })}
          className={fieldInput}
        />
      </label>
      <label className="flex items-center gap-2 text-xs font-medium text-[var(--nx-text)]">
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
          patch({ waitForButtonReply: true, buttons: normalized.length ? normalized : [{ id: "btn_1", title: `Button ${buttons.length + 1}` }] });
        }} />
        Wait for a reply and use separate paths
      </label>
      <p className="text-xs text-[var(--nx-muted)]">Changing this option clears this step’s outgoing connections.</p>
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
            patch({ buttons: [...buttons, { id: nextButtonId(new Set(buttons.map(({ id }) => id))), title: `Button ${buttons.length + 1}` }] })
          }
          className="nx-workspace-button min-h-8 rounded-lg px-3 text-xs"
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
      <label className="block text-xs font-medium text-[var(--nx-muted)]">
        Body text
        <textarea
          rows={3}
          value={body}
          onChange={(e) => patch({ body: e.target.value })}
          className={fieldInput}
        />
      </label>
      <label className="block text-xs font-medium text-[var(--nx-muted)]">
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
              aria-label={`List ${i + 1} title`} placeholder={`List ${i + 1}`}
              onChange={(e) => setRow(i, { title: e.target.value })}
              className={fieldInput}
            />
            <button
              type="button"
              aria-label={`Remove list ${i + 1}`}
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
          onClick={() => patch({ rows: [...rows, { id: `row_${Date.now().toString(36)}`, title: `List ${rows.length + 1}` }] })}
          className="nx-workspace-button min-h-8 rounded-lg px-3 text-xs"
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
      <label className="block text-xs font-medium text-[var(--nx-muted)]">
        Body text
        <textarea
          rows={2}
          value={str("body")}
          onChange={(e) => patch({ body: e.target.value })}
          className={fieldInput}
        />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="block text-xs font-medium text-[var(--nx-muted)]">
          Currency
          <input
            value={str("currency", "INR")}
            onChange={(e) => patch({ currency: e.target.value })}
            className={fieldInput}
          />
        </label>
        <label className="block text-xs font-medium text-[var(--nx-muted)]">
          Reference ID
          <input
            value={str("referenceId")}
            onChange={(e) => patch({ referenceId: e.target.value })}
            placeholder="auto"
            className={fieldInput}
          />
        </label>
      </div>
      <label className="block text-xs font-medium text-[var(--nx-muted)]">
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
        className="nx-workspace-button min-h-8 rounded-lg px-3 text-xs"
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
      <label className="block text-xs font-medium text-[var(--nx-muted)]">Sheet
        <select value={typeof config.integrationId === "string" ? config.integrationId : ""} onChange={(e) => patch({ integrationId: e.target.value })} className={input}>
          <option value="">{sheets === null ? "Loading…" : sheets.length ? "Choose a sheet" : "No sheet connected with Google sign-in"}</option>
          {(sheets ?? []).map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
      </label>
      <label className="block text-xs font-medium text-[var(--nx-muted)]">Tab (optional)
        <input value={typeof config.tab === "string" ? config.tab : ""} onChange={(e) => patch({ tab: e.target.value })} placeholder="Leads" className={input} />
      </label>
      <p className="text-xs font-medium text-[var(--nx-muted)]">Values for each column, left to right</p>
      {values.map((v, i) => (
        <div key={i} className="flex gap-1">
          <input value={v} onChange={(e) => { const next = [...values]; next[i] = e.target.value; patch({ values: next }); }} placeholder={`Column ${String.fromCharCode(65 + i)}, e.g. {{name}}`} className={input} />
          <button type="button" onClick={() => patch({ values: values.filter((_, j) => j !== i) })} className="mt-1 rounded border border-slate-300 px-2 text-xs" aria-label={`Remove column ${i + 1}`}>✕</button>
        </div>
      ))}
      {values.length < 26 && <button type="button" onClick={() => patch({ values: [...values, ""] })} className="text-xs font-semibold text-emerald-800 underline">Add column</button>}
      <p className="text-xs text-[var(--nx-muted)]">Values are saved as plain text. Connect the sheet under Integrations with Google sign-in. Follows <strong>Added</strong> or <strong>Failed</strong>.</p>
    </div>
  );
}
