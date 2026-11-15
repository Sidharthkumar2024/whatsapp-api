export interface FlowRoutingNode {
  id: string;
  type?: string;
  config?: Record<string, unknown>;
  next?: string;
  branches?: Record<string, string>;
}

export interface FlowRoutingEdge {
  from: string;
  to: string;
  label?: string;
}

export const switchNextHandle = "switch-next";

export function switchBranchHandle(key: string): string {
  return `switch:${encodeURIComponent(JSON.stringify(key))}`;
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
    if (node.type === "SWITCH") {
      if (node.config && "branches" in node.config) {
        nextNode.config = { ...node.config };
        delete nextNode.config.branches;
      }
      const routes = new Map(edges.filter((edge) => edge.from === node.id).map((edge) => [edge.label, edge.to]));
      const caseKeys = new Set([...Object.keys(node.branches ?? {}), "default"]);
      const branches = Object.fromEntries([...caseKeys].flatMap((key) => {
        const target = routes.get(switchBranchHandle(key));
        return target ? [[key, target]] : [];
      }));
      if (Object.keys(branches).length) nextNode.branches = branches;
      else delete nextNode.branches;
      const next = routes.get(switchNextHandle);
      if (next) nextNode.next = next;
      else delete nextNode.next;
      return nextNode;
    }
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
  removedNodes: string | ReadonlySet<string>,
): T[] {
  const removedIds = typeof removedNodes === "string" ? new Set([removedNodes]) : removedNodes;
  const remainingIds = new Set(
    nodes.filter((node) => !removedIds.has(node.id)).map((node) => node.id),
  );
  const wasRemoved = (target: unknown) => typeof target === "string" && removedIds.has(target);

  return nodes
    .filter((node) => !removedIds.has(node.id))
    .map((node) => {
      const nextNode = { ...node };
      if (wasRemoved(nextNode.next)) {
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

      const config = node.config;
      if (node.type === "WAIT_FOR_REPLY" && config && wasRemoved(config.timeoutNodeId)) {
        nextNode.config = { ...config, timeoutNodeId: "" };
      } else if (node.type === "GO_TO_STEP" && config && wasRemoved(config.targetNodeId)) {
        nextNode.config = { ...config, targetNodeId: "" };
      } else if (node.type === "CONDITION" && config) {
        const originalRules: unknown[] = Array.isArray(config.rules) ? config.rules : [];
        const rules = originalRules.filter((rule) =>
          !(rule && typeof rule === "object" && "goto" in rule && wasRemoved(rule.goto)));
        const clearDefault = wasRemoved(config.default);
        const changedRules = rules.length !== originalRules.length;
        if (clearDefault || changedRules) {
          nextNode.config = {
            ...config,
            ...(changedRules ? { rules } : {}),
            ...(clearDefault ? { default: "" } : {}),
          };
        }
      }

      return nextNode;
    });
}
