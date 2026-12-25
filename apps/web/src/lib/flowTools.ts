import { interactiveStepProblem, WA_LIMITS } from "@nexaflow/shared";

/**
 * Pure helpers for the chatbot builder toolbar: tidy-up layout and the Check
 * button. No React, so vitest covers them directly.
 */

export interface ToolNode {
  id: string;
  type: string;
  isEntry?: boolean;
  config: Record<string, unknown>;
  next?: string;
  branches?: Record<string, string>;
}

export interface ToolEdge {
  from: string;
  to: string;
}

export interface Position {
  x: number;
  y: number;
}

const COLUMN = 300;
const ROW = 140;
/** Each extra answer (booked, no time, …) makes a step taller on the canvas. */
const OUTPUT = 34;
const ORIGIN = { x: 80, y: 80 };

function entryOf(nodes: ToolNode[]): ToolNode | undefined {
  return nodes.find((n) => n.isEntry) ?? nodes.find((n) => n.type === "START") ?? nodes[0];
}

/** Every target a step can lead to: wired edges, next, branches and go-to targets. */
export function outgoingTargets(node: ToolNode, edges: ToolEdge[]): string[] {
  const targets = [
    ...edges.filter((e) => e.from === node.id).map((e) => e.to),
    ...(node.next ? [node.next] : []),
    ...Object.values(node.branches ?? {}),
  ];
  if (node.type === "GO_TO_STEP" && typeof node.config.targetNodeId === "string" && node.config.targetNodeId) {
    targets.push(node.config.targetNodeId);
  }
  if (node.type === "CONDITION" && !node.config.conditions) {
    if (Array.isArray(node.config.rules)) {
      for (const rule of node.config.rules as Array<{ goto?: unknown }>) if (typeof rule?.goto === "string" && rule.goto) targets.push(rule.goto);
    }
    if (typeof node.config.default === "string" && node.config.default) targets.push(node.config.default);
  }
  return [...new Set(targets)];
}

/**
 * Left-to-right layered layout: each step goes one column right of the first
 * step that reaches it (breadth-first from the entry). Unreachable steps are
 * stacked in a final column so nothing is lost.
 */
export function tidyLayout(nodes: ToolNode[], edges: ToolEdge[]): Record<string, Position> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const depth = new Map<string, number>();
  const entry = entryOf(nodes);
  const queue: string[] = [];
  if (entry) {
    depth.set(entry.id, 0);
    queue.push(entry.id);
  }
  while (queue.length) {
    const id = queue.shift()!;
    const node = byId.get(id);
    if (!node) continue;
    for (const target of outgoingTargets(node, edges)) {
      // Go-to jumps loop back; they should not push the target further right.
      if (!byId.has(target) || depth.has(target)) continue;
      depth.set(target, depth.get(id)! + 1);
      queue.push(target);
    }
  }
  const maxDepth = Math.max(-1, ...depth.values());
  const nextY = new Map<number, number>();
  const positions: Record<string, Position> = {};
  for (const node of nodes) {
    const column = depth.get(node.id) ?? maxDepth + 1;
    const y = nextY.get(column) ?? ORIGIN.y;
    nextY.set(column, y + ROW + Math.max(0, Object.keys(node.branches ?? {}).length - 1) * OUTPUT);
    positions[node.id] = { x: ORIGIN.x + column * COLUMN, y };
  }
  return positions;
}

export interface FlowProblem {
  nodeId: string | null;
  severity: "error" | "warning";
  message: string;
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const conditionVariablePath = /^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*){0,7}$/;

/** Required settings per step type. Returns a message when something is missing. */
function missingConfig(node: ToolNode): string | null {
  const c = node.config ?? {};
  switch (node.type) {
    case "CONDITION": {
      const groups = (c.conditions as { groups?: unknown[] } | undefined)?.groups;
      if (!c.conditions) return null;
      const complete = Array.isArray(groups) && groups.every((group) => {
        const rules = (group as { rules?: unknown[] } | null)?.rules;
        return Array.isArray(rules) && rules.length > 0 && rules.every((rule) => {
          const fields = rule as { field?: unknown; operator?: unknown; path?: unknown; value?: unknown } | null;
          if (fields?.field === "answer" && (typeof fields.path !== "string" || fields.path.length > 100 || !conditionVariablePath.test(fields.path))) return false;
          return fields?.operator === "exists" || Boolean(str(fields?.value));
        });
      });
      return complete ? null : "Complete each condition rule or remove its group.";
    }
    case "MESSAGE":
      return str(c.text) ? null : "Message text is empty.";
    case "SEND_TEMPLATE":
      return str(c.templateName) ? null : "Choose a template.";
    case "IMAGE":
    case "VIDEO":
    case "DOCUMENT":
    case "AUDIO":
    case "STICKER":
      return str(c.mediaUrl) ? null : "Add a file or a public media URL.";
    case "LOCATION":
      return validCoordinate(c.latitude, 90) && validCoordinate(c.longitude, 180)
        ? null : "Enter a valid latitude and longitude.";
    case "CONTACT_CARD":
      return Array.isArray(c.contacts) && (c.contacts as Array<Record<string, unknown>>).some((x) => str(x?.name) && str(x?.phone))
        ? null : "Add at least one contact with a name and phone.";
    case "ASK_QUESTION":
      if (!str(c.question)) return "Write the question.";
      if (!/^[A-Za-z_][A-Za-z0-9_]{0,40}$/.test(str(c.saveAs))) return "Name the variable that stores the answer.";
      if (c.answerType === "choice" && !(Array.isArray(c.options) && (c.options as unknown[]).some((o) => str(o)))) return "Add the options to choose from.";
      return null;
    case "ASK_LOCATION":
      return /^[A-Za-z_][A-Za-z0-9_]{0,40}$/.test(str(c.saveAs)) ? null : "Name the variable that stores the location.";
    case "SET_VARIABLE":
      return /^[A-Za-z_][A-Za-z0-9_]{0,40}$/.test(str(c.name)) ? null : "Name the variable.";
    case "SAVE_WHATSAPP_NUMBER":
      return !str(c.name) || /^[A-Za-z_][A-Za-z0-9_]{0,40}$/.test(str(c.name)) ? null : "Use letters, digits or _ for the variable name.";
    case "SHEETS_ADD_ROW":
      if (!str(c.integrationId)) return "Choose the sheet.";
      return Array.isArray(c.values) && (c.values as unknown[]).some((v) => str(v)) ? null : "Add at least one value.";
    case "ADD_TAG":
    case "REMOVE_TAG":
      return str(c.tag) ? null : "Choose a tag.";
    case "ADD_NOTE":
      return str(c.text) ? null : "Write the note.";
    case "GO_TO_STEP":
      return str(c.targetNodeId) ? null : "Choose the step to jump to.";
    case "WEBHOOK":
    case "API_CONTROLLED_MESSAGE":
      return /^https:\/\/[^\s/?#]+/i.test(str(c.url)) ? null : "Add the full https address.";
    case "LINK_BOT":
      return str(c.flowId) ? null : "Choose the chatbot to continue in.";
    case "SEND_FORM":
      return str(c.formId) ? null : "Choose a WhatsApp form.";
    case "AB_SPLIT":
    case "RANDOMIZER":
      return Array.isArray(c.paths) && (c.paths as unknown[]).length >= 2 ? null : "Add at least two paths.";
    default:
      return interactiveStepProblem(node.type, c);
  }
}

function validCoordinate(value: unknown, maximum: number) {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return false;
  return Number.isFinite(Number(value)) && Math.abs(Number(value)) <= maximum;
}

/** Named outputs a branching step should have connected. */
function expectedOutputs(node: ToolNode): string[] {
  if (node.type === "CONDITION" && node.config.conditions) return ["yes", "no"];
  if (node.type === "BOOK_APPOINTMENT") return ["booked", "no_time"];
  if (node.type === "PAYMENT_LINK") return ["paid", "unpaid"];
  if (node.type === "BUSINESS_HOURS_CHECK") return ["open", "closed"];
  if (node.type === "ASK_QUESTION" || node.type === "ASK_LOCATION") return ["answered"];
  if (node.type === "AB_SPLIT" || node.type === "RANDOMIZER") {
    return Array.isArray(node.config.paths)
      ? (node.config.paths as Array<{ id?: unknown }>).flatMap((p) => (typeof p?.id === "string" ? [`path:${p.id}`] : []))
      : [];
  }
  return [];
}

/** The Check button: errors block a working bot, warnings are worth a look. */
export function checkFlow(nodes: ToolNode[], edges: ToolEdge[]): FlowProblem[] {
  const problems: FlowProblem[] = [];
  if (nodes.length === 0) return [{ nodeId: null, severity: "error", message: "The chatbot has no steps." }];
  const ids = new Set(nodes.map((n) => n.id));
  const entry = entryOf(nodes);
  if (!nodes.some((n) => n.isEntry || n.type === "START")) {
    problems.push({ nodeId: entry?.id ?? null, severity: "warning", message: "No start step is marked; the first step will be used." });
  }

  // Reachability from the entry.
  const reached = new Set<string>();
  const stack = entry ? [entry.id] : [];
  while (stack.length) {
    const id = stack.pop()!;
    if (reached.has(id)) continue;
    reached.add(id);
    const node = nodes.find((n) => n.id === id);
    if (node) stack.push(...outgoingTargets(node, edges).filter((t) => ids.has(t)));
  }

  for (const node of nodes) {
    const missing = missingConfig(node);
    if (missing) problems.push({ nodeId: node.id, severity: "error", message: missing });
    for (const target of outgoingTargets(node, edges)) {
      if (!ids.has(target)) problems.push({ nodeId: node.id, severity: "error", message: `Leads to a step that no longer exists (${target}).` });
    }
    if (node.type === "GO_TO_STEP" && str(node.config.targetNodeId) === node.id) {
      problems.push({ nodeId: node.id, severity: "error", message: "A Go to step cannot jump to itself." });
    }
    const branches = node.branches ?? {};
    for (const output of expectedOutputs(node)) {
      if (!branches[output] && !edges.some((e) => e.from === node.id && (e as { label?: string }).label === output)) {
        problems.push({ nodeId: node.id, severity: "warning", message: `The "${output.replace(/^path:/, "path ")}" output is not connected; the chat ends there.` });
      }
    }
    if ((node.type === "BUTTONS" || node.type === "LIST") && node.config.waitForButtonReply === true) {
      const list = node.type === "LIST";
      const choices = (list ? node.config.rows : node.config.buttons) as Array<{ id?: unknown }> | undefined;
      const open = (Array.isArray(choices) ? choices : []).slice(0, list ? WA_LIMITS.list.rowsTotal : WA_LIMITS.buttons.buttons)
        .filter((choice) => !branches[`button:${String(choice?.id)}`] && !edges.some((e) => e.from === node.id && (e as { label?: string }).label === `button:${String(choice?.id)}`)).length;
      if (open) problems.push({ nodeId: node.id, severity: "warning", message: `${open} ${list ? "choice" : "button"}${open === 1 ? " has" : "s have"} no next step; the chat ends there.` });
    }
    if (!reached.has(node.id)) {
      problems.push({ nodeId: node.id, severity: "warning", message: "No step leads here, so it never runs." });
    }
  }
  return problems.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "error" ? -1 : 1));
}
