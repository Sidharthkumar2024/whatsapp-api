import { MAX_NODES_PER_RUN, findEntryNode, parseDefinition } from "./engine";
import { nodeRegistry, previewFlowNode } from "./nodes";

interface PreviewStep {
  nodeId: string;
  label: string;
  detail?: string;
}

interface FlowPreview {
  status: "COMPLETED" | "PAUSED" | "FAILED";
  steps: PreviewStep[];
  error?: string;
}

/** Runs only preview logic. There are no FlowRun rows or live node calls. */
export function simulateFlow(
  flow: { nodes: string; edges: string | null },
  input: { triggerText?: string; vars?: Record<string, unknown> },
): FlowPreview {
  const steps: PreviewStep[] = [];
  try {
    const definition = parseDefinition(flow);
    const nodes = new Map(definition.nodes.map((node) => [node.id, node]));
    const triggerText = input.triggerText ?? (typeof input.vars?.triggerText === "string" ? input.vars.triggerText : undefined);
    const vars = { ...input.vars, triggerText };
    let nodeId: string | null = findEntryNode(definition).id;

    while (nodeId && steps.length < MAX_NODES_PER_RUN) {
      const node = nodes.get(nodeId);
      if (!node) return { status: "FAILED", steps, error: `Missing node ${nodeId}` };
      if (!Object.prototype.hasOwnProperty.call(nodeRegistry, node.type)) {
        return { status: "FAILED", steps, error: `Unknown node type ${node.type}` };
      }
      const step: PreviewStep = { nodeId, label: nodeRegistry[node.type].label };
      steps.push(step);
      const result = previewFlowNode(node, vars, triggerText);
      step.detail = result.detail;
      if (result.paused) return { status: "PAUSED", steps };
      nodeId = result.nextNodeId;
    }

    return nodeId
      ? { status: "FAILED", steps, error: `Stopped after ${MAX_NODES_PER_RUN} steps. Check for a loop.` }
      : { status: "COMPLETED", steps };
  } catch (error) {
    return { status: "FAILED", steps, error: error instanceof Error ? error.message : "Could not preview this flow." };
  }
}
