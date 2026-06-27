export interface FlowRoutingNode {
  id: string;
  next?: string;
  branches?: Record<string, string>;
}

export interface FlowRoutingEdge {
  from: string;
  to: string;
}

function firstOutgoingTargets(
  nodes: FlowRoutingNode[],
  edges: FlowRoutingEdge[],
): Map<string, string> {
  const ids = new Set(nodes.map((node) => node.id));
  const targets = new Map<string, string>();

  for (const edge of edges) {
    if (!ids.has(edge.from) || !ids.has(edge.to) || targets.has(edge.from)) {
      continue;
    }
    targets.set(edge.from, edge.to);
  }

  return targets;
}

function pruneBranches(
  branches: Record<string, string> | undefined,
  validIds: Set<string>,
): Record<string, string> | undefined {
  if (!branches) return undefined;

  const kept = Object.fromEntries(
    Object.entries(branches).filter(([, target]) => validIds.has(target)),
  );

  return Object.keys(kept).length > 0 ? kept : undefined;
}

export function syncNodeRoutingFromEdges<T extends FlowRoutingNode>(
  nodes: T[],
  edges: FlowRoutingEdge[],
): T[] {
  const ids = new Set(nodes.map((node) => node.id));
  const nextBySource = firstOutgoingTargets(nodes, edges);

  return nodes.map((node) => {
    const nextNode = { ...node };
    const branches = pruneBranches(node.branches, ids);

    if (branches) {
      nextNode.branches = branches;
      if (nextNode.next && !ids.has(nextNode.next)) {
        delete nextNode.next;
      }
      return nextNode;
    }

    delete nextNode.branches;
    const next = nextBySource.get(node.id);
    if (next) {
      nextNode.next = next;
    } else {
      delete nextNode.next;
    }
    return nextNode;
  });
}

export function removeNodeRoutingReferences<T extends FlowRoutingNode>(
  nodes: T[],
  removedNodeId: string,
): T[] {
  const remainingIds = new Set(
    nodes.filter((node) => node.id !== removedNodeId).map((node) => node.id),
  );

  return nodes
    .filter((node) => node.id !== removedNodeId)
    .map((node) => {
      const nextNode = { ...node };
      if (nextNode.next === removedNodeId) {
        delete nextNode.next;
      }

      const branches = pruneBranches(
        nextNode.branches,
        remainingIds,
      );
      if (branches) {
        nextNode.branches = branches;
      } else {
        delete nextNode.branches;
      }

      return nextNode;
    });
}
