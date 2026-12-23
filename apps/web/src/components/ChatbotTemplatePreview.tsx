"use client";

import { useMemo, useState } from "react";
import { Bot, GitBranch, MessageCircle, Play, RotateCcw, Square, Workflow } from "lucide-react";
import { Background, Controls, Handle, MarkerType, Position, ReactFlow, type Node, type NodeProps } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type { FlowDefinition, NexaNode } from "./FlowEditor";
import { tidyLayout } from "../lib/flowTools";
import { usePortalAppearance } from "./PortalAppearance";

export type StarterDefinition = Omit<FlowDefinition, "edges"> & {
  edges?: FlowDefinition["edges"];
  starterTrigger?: { trigger?: string; triggerKeywords?: string[] };
};

type PreviewOption = { id: string; title: string };

type PreviewStep = Node<{ label: string; detail?: string; entry: boolean; end: boolean; branches: boolean }, "step">;

function DiagramStep({ data }: NodeProps<PreviewStep>) {
  const Icon = data.entry ? Play : data.end ? Square : data.branches ? GitBranch : MessageCircle;
  const tone = data.entry ? "text-emerald-700 dark:text-emerald-300" : data.branches ? "text-violet-700 dark:text-violet-300" : "text-[var(--nx-muted)]";
  return <div className="w-[208px] rounded-xl border border-[var(--nx-border-strong)] bg-[var(--nx-surface)] px-3 py-2.5 text-[var(--nx-text)] shadow-sm">
    {!data.entry && <Handle type="target" position={Position.Left} isConnectable={false} />}
    <div className="flex items-center gap-2 text-xs font-semibold">
      <span className={`grid size-7 shrink-0 place-items-center rounded-lg bg-[var(--nx-surface-raised)] ${tone}`}><Icon size={15} aria-hidden="true" /></span>
      {data.label}
    </div>
    {data.detail && <p title={data.detail} className="mt-1.5 line-clamp-2 text-[11px] leading-4 text-[var(--nx-muted)]">{data.detail}</p>}
    {!data.end && <Handle type="source" position={Position.Right} isConnectable={false} />}
  </div>;
}

const nodeTypes = { step: DiagramStep };

function describeStep(node: NexaNode, definition: StarterDefinition): PreviewStep["data"] {
  const entry = node.type === "START" || Boolean(node.isEntry);
  const customName = (node.config._editor as { name?: string } | undefined)?.name;
  const label = customName?.trim() || (entry ? "Start" : node.type.toLowerCase().replaceAll("_", " ").replace(/^./, value => value.toUpperCase()));
  const text = [node.config.text, node.config.question, node.config.body, node.config.caption, node.config.title, node.config.tag].find(value => typeof value === "string" && value.trim());
  const detail = entry ? definition.starterTrigger?.triggerKeywords?.join(", ") || definition.starterTrigger?.trigger?.replaceAll("_", " ") : typeof text === "string" ? text : undefined;
  return { label, detail, entry, end: node.type === "END", branches: Boolean(Object.keys(node.branches ?? {}).length) };
}

export function ChatbotTemplatePreview({ definition }: { definition: StarterDefinition }) {
  const [view, setView] = useState<"chat" | "diagram">("chat");
  const [replies, setReplies] = useState<Record<string, string>>({});
  const { dark } = usePortalAppearance();
  const { nodes, edges } = useMemo(() => {
    const edges = definition.edges ?? [];
    const positions = tidyLayout(definition.nodes, edges);
    const links = new Map<string, { from: string; to: string; label?: string }>();
    for (const node of definition.nodes) {
      if (node.next) links.set(JSON.stringify([node.id, node.next]), { from: node.id, to: node.next });
      for (const [label, to] of Object.entries(node.branches ?? {})) {
        links.set(JSON.stringify([node.id, to, label]), { from: node.id, to, label });
      }
    }
    for (const edge of edges) {
      if (![...links.values()].some(link => link.from === edge.from && link.to === edge.to)) {
        links.set(JSON.stringify([edge.from, edge.to, edge.label]), edge);
      }
    }
    return {
      nodes: definition.nodes.map((node): PreviewStep => ({
        id: node.id,
        type: "step",
        position: positions[node.id],
        sourcePosition: Position.Right,
        targetPosition: Position.Left,
        data: describeStep(node, definition),
      })),
      edges: [...links].map(([id, link]) => ({
        id, source: link.from, target: link.to, label: link.label?.replace(/^button:/, "").replaceAll("_", " "),
        labelStyle: { fill: "var(--nx-text)", fontSize: 11 },
        labelBgStyle: { fill: "var(--nx-surface)" },
        style: { stroke: "var(--nx-muted)", strokeWidth: 1.5 },
        markerEnd: { type: MarkerType.ArrowClosed, color: "var(--nx-muted)" },
      })),
    };
  }, [definition]);

  const messages: { id: string; content: string; options: PreviewOption[]; reply?: PreviewOption }[] = [];
  const seen = new Set<string>();
  const byId = new Map(definition.nodes.map(node => [node.id, node]));
  let step: NexaNode | undefined = definition.nodes.find(node => node.isEntry || node.type === "START") ?? definition.nodes[0];
  while (step && !seen.has(step.id) && messages.length < 10) {
    seen.add(step.id);
    const content = step.config.text ?? step.config.question ?? step.config.body;
    const options: PreviewOption[] = Array.isArray(step.config.buttons)
      ? step.config.buttons.flatMap((button: { id?: string; title?: string }, index: number) =>
          button?.title ? [{ id: button.id ?? `btn_${index + 1}`, title: button.title }] : [])
      : [];
    const chosenId: string | undefined = replies[step.id];
    const reply: PreviewOption | undefined = options.find(option => option.id === chosenId);
    if (["MESSAGE", "ASK_QUESTION", "BUTTONS", "LIST", "CTA_URL", "AGENT_TRANSFER"].includes(step.type) && typeof content === "string" && content.trim()) {
      messages.push({ id: step.id, content, options, reply });
    }
    if (step.type === "BUTTONS" && reply) {
      const target: string | undefined = step.branches?.[`button:${reply.id}`];
      step = target ? byId.get(target) : undefined;
      continue;
    }
    if (["WAIT_FOR_REPLY", "ASK_QUESTION", "BUTTONS", "LIST", "BOOK_APPOINTMENT", "PAYMENT_LINK", "LOOKUP_ORDER", "CONDITION", "SWITCH", "BUSINESS_HOURS_CHECK"].includes(step.type)) break;
    const stepId: string = step.id;
    const next: string | undefined = step.next ?? definition.edges?.find(edge => edge.from === stepId)?.to;
    step = next ? byId.get(next) : undefined;
  }

  const keywords = definition.starterTrigger?.triggerKeywords;
  return <>
    <div className="grid grid-cols-2 gap-1 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-1" aria-label="Template preview">
      {([["chat", "Chat preview"], ["diagram", "Chatbot diagram"]] as const).map(([id, label]) =>
        <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)} className={`flex min-h-10 items-center justify-center gap-2 rounded-lg px-2 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current ${view === id ? "bg-[var(--nx-surface)] text-[var(--nx-text)] shadow-sm" : "text-[var(--nx-muted)] hover:text-[var(--nx-text)]"}`}>{id === "chat" ? <MessageCircle size={16} aria-hidden="true" /> : <Workflow size={16} aria-hidden="true" />}{label}</button>
      )}
    </div>
    {view === "chat" ? (
      <div aria-label="Sample chat" className="overflow-hidden rounded-xl border border-[var(--nx-border)]">
        <div className="flex items-center gap-3 border-b border-[var(--nx-border)] bg-[var(--nx-surface)] px-4 py-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[var(--nx-live-soft)] nx-action-positive"><Bot aria-hidden="true" size={19} /></span>
          <div className="flex-1"><p className="text-sm font-semibold">Sample conversation</p><p className="text-xs text-[var(--nx-muted)]">No messages are sent</p></div>
          {Object.keys(replies).length > 0 && <button type="button" onClick={() => setReplies({})} aria-label="Restart preview" title="Restart preview" className="nx-workspace-button size-9 px-0"><RotateCcw aria-hidden="true" size={15} /></button>}
        </div>
        <div aria-live="polite" className="min-h-72 max-h-[55dvh] space-y-3 overflow-y-auto bg-[var(--nx-surface-raised)] bg-[radial-gradient(var(--nx-border)_1px,transparent_1px)] bg-[size:16px_16px] p-4">
        {keywords?.[0] && <p className="ml-auto w-fit rounded-xl rounded-tr-sm bg-[var(--nx-live-soft)] px-3 py-2 text-sm shadow-sm">{keywords[0]}</p>}
        {messages.map(({ id, content, options, reply }) => <div key={id} className="space-y-2">
          <div className="max-w-[92%] overflow-hidden rounded-xl rounded-tl-sm border border-[var(--nx-border)] bg-[var(--nx-surface)] text-sm shadow-sm">
            <p className="whitespace-pre-wrap break-words px-3 py-2.5">{content}</p>
            {options.map(option => <button key={option.id} type="button" disabled={Boolean(reply)}
              onClick={() => setReplies(previous => ({ ...previous, [id]: option.id }))}
              className="flex min-h-9 w-full items-center justify-center border-t border-[var(--nx-border)] px-3 py-1.5 text-xs font-semibold text-[var(--nx-text)] hover:bg-[var(--nx-live-soft)] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 disabled:opacity-60">{option.title}</button>)}
          </div>
          {reply && <p className="ml-auto w-fit rounded-xl rounded-tr-sm bg-[var(--nx-live-soft)] px-3 py-2 text-sm shadow-sm">{reply.title}</p>}
        </div>)}
        {!messages.length && <p className="text-sm text-[var(--nx-muted)]">This starter begins with setup or a workflow action. Open the diagram to see its steps.</p>}
        </div>
      </div>
    ) : (
      <div role="region" aria-label="Chatbot diagram" className="h-[min(55dvh,460px)] rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)]">
        <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} colorMode={dark ? "dark" : "light"} fitView minZoom={0.08} nodesDraggable={false} nodesConnectable={false} elementsSelectable={false} deleteKeyCode={null}>
          <Background />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
    )}
  </>;
}
