// =====================================================================
// Call-flow / IVR graph core — pure helpers for validating an IVR node graph
// and resolving the next node from caller input (DTMF digit). Dependency-free
// so the routing logic is unit-tested without a live call. Node JSON mirrors the
// chatbot flow shape: { id, type, config, next?, options? }.
// =====================================================================

export const CALL_NODE_TYPES = [
  "GREETING", // play a message, then → next
  "MENU", // prompt + DTMF options → branch
  "FORWARD", // forward to an agent / number
  "VOICEMAIL", // record a message
  "ASSISTANT", // hand to an AI call assistant
  "HANGUP", // end the call
] as const;
export type CallNodeType = (typeof CALL_NODE_TYPES)[number];

export interface CallMenuOption {
  digit: string;
  to: string;
}

export interface CallNode {
  id: string;
  type: string;
  isEntry?: boolean;
  config?: Record<string, unknown>;
  next?: string;
  options?: CallMenuOption[];
}

export interface GraphValidation {
  valid: boolean;
  errors: string[];
}

/**
 * Validate an IVR graph: non-empty, exactly one entry, unique ids, every `next`
 * and menu-option target resolves to a real node, and every MENU has options.
 */
export function validateCallGraph(nodes: CallNode[]): GraphValidation {
  const errors: string[] = [];
  if (!Array.isArray(nodes) || nodes.length === 0) {
    return { valid: false, errors: ["Flow has no nodes."] };
  }

  const ids = new Set<string>();
  for (const n of nodes) {
    if (!n.id) errors.push("A node is missing an id.");
    else if (ids.has(n.id)) errors.push(`Duplicate node id: ${n.id}`);
    else ids.add(n.id);
    if (!(CALL_NODE_TYPES as readonly string[]).includes(n.type)) {
      errors.push(`Node ${n.id} has unknown type: ${n.type}`);
    }
  }

  const entries = nodes.filter((n, i) => n.isEntry || i === 0).length;
  if (nodes.some((n) => n.isEntry) && nodes.filter((n) => n.isEntry).length > 1) {
    errors.push("Flow has more than one entry node.");
  }
  void entries;

  for (const n of nodes) {
    if (n.next && !ids.has(n.next)) {
      errors.push(`Node ${n.id} points next → ${n.next}, which doesn't exist.`);
    }
    if (n.type === "MENU") {
      if (!n.options || n.options.length === 0) {
        errors.push(`Menu node ${n.id} has no options.`);
      }
      for (const opt of n.options ?? []) {
        if (!ids.has(opt.to)) {
          errors.push(`Menu ${n.id} option ${opt.digit} → ${opt.to}, which doesn't exist.`);
        }
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

/** The entry node (explicit isEntry, else the first node). */
export function entryNode(nodes: CallNode[]): CallNode | null {
  return nodes.find((n) => n.isEntry) ?? nodes[0] ?? null;
}

/** Resolve the next node id from a node + caller DTMF digit. */
export function resolveNext(node: CallNode, digit?: string): string | null {
  if (node.type === "MENU") {
    if (digit == null) return null;
    return node.options?.find((o) => o.digit === digit)?.to ?? null;
  }
  return node.next ?? null;
}

/** A minimal greeting → menu → (forward / voicemail) starter graph. */
export function buildStarterCallFlow(): { nodes: CallNode[]; edges: [] } {
  return {
    nodes: [
      { id: "greeting", type: "GREETING", isEntry: true, config: { text: "Thanks for calling!" }, next: "menu" },
      {
        id: "menu",
        type: "MENU",
        config: { prompt: "Press 1 for sales, 2 to leave a message." },
        options: [
          { digit: "1", to: "forward" },
          { digit: "2", to: "voicemail" },
        ],
      },
      { id: "forward", type: "FORWARD", config: { to: "agent" } },
      { id: "voicemail", type: "VOICEMAIL", config: { prompt: "Leave a message after the tone." } },
    ],
    edges: [],
  };
}
