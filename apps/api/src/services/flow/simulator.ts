import { MAX_NODES_PER_RUN, findEntryNode, parseDefinition } from "./engine";
import { nodeRegistry, previewFlowNode, renderReplyButtons } from "./nodes";
import { routeButtonReply, waitsForButtonReply, type ButtonReply } from "./buttonReply";

interface PreviewStep {
  nodeId: string;
  label: string;
  detail?: string;
}

interface FlowPreview {
  status: "COMPLETED" | "PAUSED" | "FAILED";
  steps: PreviewStep[];
  error?: string;
  awaitingReply?: { nodeId: string; buttons: { id: string; title: string }[] };
}

/** Runs only preview logic. There are no FlowRun rows or live node calls. */
export function simulateFlow(
  flow: { nodes: string; edges: string | null },
  input: { triggerText?: string; vars?: Record<string, unknown>; replies?: (ButtonReply & { nodeId: string })[] },
): FlowPreview {
  const steps: PreviewStep[] = [];
  try {
    const definition = parseDefinition(flow);
    const nodes = new Map(definition.nodes.map((node) => [node.id, node]));
    let triggerText = input.triggerText ?? (typeof input.vars?.triggerText === "string" ? input.vars.triggerText : undefined);
    const vars: Record<string, unknown> = { ...input.vars, triggerText };
    const replies = input.replies ?? [];
    let nextReply = 0;
    let nodeId: string | null = findEntryNode(definition).id;

    while (nodeId && steps.length < MAX_NODES_PER_RUN) {
      const node = nodes.get(nodeId);
      if (!node) return { status: "FAILED", steps, error: `Missing node ${nodeId}` };
      if (!Object.prototype.hasOwnProperty.call(nodeRegistry, node.type)) {
        return { status: "FAILED", steps, error: `Unknown node type ${node.type}` };
      }
      const step: PreviewStep = { nodeId, label: nodeRegistry[node.type].label };
      steps.push(step);
      if (waitsForButtonReply(node)) {
        const { body, buttons } = renderReplyButtons(node, vars);
        const reply = replies[nextReply];
        step.detail = body;
        if (!reply) return { status: "PAUSED", steps, awaitingReply: { nodeId, buttons } };
        const button = reply.kind === "button" ? buttons.find(({ id }) => id === reply.buttonId) : undefined;
        if (reply.nodeId !== nodeId || (reply.kind === "button" && !button)) {
          return { status: "FAILED", steps, error: "The reply does not match this prompt. Run the preview again." };
        }
        step.detail = `${body} → ${reply.kind === "text" ? reply.text : button?.title}`;
        const result = routeButtonReply(node, reply, button?.title);
        Object.assign(vars, result.vars);
        triggerText = typeof vars.triggerText === "string" ? vars.triggerText : undefined;
        nodeId = result.nextNodeId;
        nextReply += 1;
        continue;
      }
      const result = previewFlowNode(node, vars, triggerText);
      step.detail = result.detail;
      if (result.vars) Object.assign(vars, result.vars);
      if (result.paused) {
        return nextReply < replies.length
          ? { status: "FAILED", steps, error: "The preview ended before the supplied replies were reached." }
          : { status: "PAUSED", steps };
      }
      nodeId = result.nextNodeId;
    }

    if (nextReply < replies.length) {
      return { status: "FAILED", steps, error: "The preview ended before the supplied replies were reached." };
    }
    return nodeId
      ? { status: "FAILED", steps, error: `Stopped after ${MAX_NODES_PER_RUN} steps. Check for a loop.` }
      : { status: "COMPLETED", steps };
  } catch (error) {
    return { status: "FAILED", steps, error: error instanceof Error ? error.message : "Could not preview this flow." };
  }
}
