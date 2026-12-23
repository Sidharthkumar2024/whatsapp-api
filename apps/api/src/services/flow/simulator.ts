import { MAX_NODES_PER_RUN, findEntryNode, parseDefinition } from "./engine";
import { askQuestionText, askVariable, nodeRegistry, previewFlowNode, renderListMenu, renderReplyButtons } from "./nodes";
import { routeButtonReply, waitsForButtonReply, type ButtonReply } from "./buttonReply";
import { askRetryText, decideAskReply } from "./askResume";
import { readAnswerRules } from "./askValidation";
import { FlowRuntimeError } from "./types";

interface PreviewStep {
  nodeId: string;
  label: string;
  detail?: string;
}

type ReplyOption = { id: string; title: string };
type TranscriptEntry = { speaker: "bot" | "customer"; text: string };
const PREVIEW_MESSAGES = new Set(["MESSAGE", "CTA_URL", "CATALOG", "PRODUCT_LIST"]);

interface FlowPreview {
  status: "COMPLETED" | "PAUSED" | "FAILED";
  steps: PreviewStep[];
  error?: string;
  awaitingReply?: { nodeId: string; buttons: ReplyOption[] };
  transcript?: TranscriptEntry[];
  savedAnswers?: Record<string, string>;
}

/** Runs only preview logic. There are no FlowRun rows or live node calls. */
export function simulateFlow(
  flow: { nodes: string; edges: string | null },
  input: { triggerText?: string; vars?: Record<string, unknown>; replies?: (ButtonReply & { nodeId: string })[] },
): FlowPreview {
  const steps: PreviewStep[] = [];
  const transcript: TranscriptEntry[] = [];
  const answers = new Map<string, string>();
  const messages = () => ({ transcript, savedAnswers: Object.fromEntries(answers) });
  const fail = (error: string): FlowPreview => ({ status: "FAILED", steps, error, ...messages() });
  const pause = (nodeId?: string, buttons: ReplyOption[] = []): FlowPreview => ({
    status: "PAUSED", steps, ...(nodeId && { awaitingReply: { nodeId, buttons } }), ...messages(),
  });
  try {
    const definition = parseDefinition(flow);
    const nodes = new Map(definition.nodes.map((node) => [node.id, node]));
    const triggerText = input.triggerText ?? (typeof input.vars?.triggerText === "string" ? input.vars.triggerText : undefined);
    if (triggerText?.trim()) transcript.push({ speaker: "customer", text: triggerText });
    const vars: Record<string, unknown> = { ...input.vars, triggerText };
    const replies = input.replies ?? [];
    let nextReply = 0;
    let nodeId: string | null = findEntryNode(definition).id;
    let listOptions: ReplyOption[] = [];
    let retryPrompt: string | undefined;

    while (nodeId && steps.length < MAX_NODES_PER_RUN) {
      const node = nodes.get(nodeId);
      if (!node) return fail(`Missing node ${nodeId}`);
      if (!Object.prototype.hasOwnProperty.call(nodeRegistry, node.type)) {
        return fail(`Unknown node type ${node.type}`);
      }
      const step: PreviewStep = { nodeId, label: nodeRegistry[node.type].label };
      steps.push(step);
      if (node.type === "LIST" && !waitsForButtonReply(node)) {
        const { body, rows } = renderListMenu(node, vars);
        step.detail = body;
        transcript.push({ speaker: "bot", text: body });
        nodeId = node.next ?? null;
        listOptions = rows.map(({ id, title }) => ({ id, title }));
        continue;
      }
      const branchingButtons = waitsForButtonReply(node);
      if (node.type === "BUTTONS" && !branchingButtons) {
        const { body, buttons } = renderReplyButtons(node, vars);
        step.detail = [body, ...buttons.map(button => `[${button.title}]`)].join("\n");
        transcript.push({ speaker: "bot", text: step.detail });
        nodeId = node.next ?? null;
        listOptions = [];
        continue;
      }
      const askQuestion = node.type === "ASK_QUESTION";
      if (branchingButtons || askQuestion || node.type === "WAIT_FOR_REPLY") {
        const rendered = !branchingButtons ? undefined
          : node.type === "LIST" ? (({ body, rows }) => ({ body, buttons: rows.map(({ id, title }) => ({ id, title })) }))(renderListMenu(node, vars))
            : renderReplyButtons(node, vars);
        const rules = askQuestion ? readAnswerRules(node.config ?? {}) : undefined;
        const choices = rules?.kind === "choice" ? rules.options ?? [] : [];
        const buttons = rendered?.buttons ?? (askQuestion
          ? choices.map((title, index) => ({ id: String(index + 1), title }))
          : listOptions);
        const body = rendered?.body ?? (askQuestion ? retryPrompt ?? askQuestionText(node, vars) : undefined);
        const saveAs = askQuestion ? askVariable(node) : undefined;
        if (askQuestion && !body) throw new FlowRuntimeError("ASK_QUESTION node missing 'question' config", node.id);
        if (askQuestion && !retryPrompt) vars.askAttempts = 0;
        if (body) transcript.push({ speaker: "bot", text: body });
        step.detail = askQuestion ? `Asks: ${body}` : body ?? previewFlowNode(node, vars).detail;
        const reply = replies[nextReply];
        if (!reply) return pause(nodeId, buttons);
        const button = reply.kind === "button" ? buttons.find(({ id }) => id === reply.buttonId) : undefined;
        if (reply.nodeId !== nodeId || (reply.kind === "button" && !button)) {
          return fail("The reply does not match this prompt. Run the preview again.");
        }
        const text = reply.kind === "text" ? reply.text : reply.buttonId;
        const display = button?.title ?? text;
        transcript.push({ speaker: "customer", text: display });
        step.detail = [step.detail, display].filter(Boolean).join(" → ");
        nextReply += 1;
        listOptions = [];
        if (branchingButtons) {
          const result = routeButtonReply(node, reply, button?.title);
          Object.assign(vars, result.vars);
          nodeId = result.nextNodeId;
        } else if (askQuestion && saveAs) {
          const result = decideAskReply(node, vars, { text });
          Object.assign(vars, result.vars, { triggerText: text });
          if (result.kind === "retry") {
            retryPrompt = askRetryText(node, vars);
            continue;
          }
          retryPrompt = undefined;
          const saved = result.vars[saveAs];
          if (result.kind === "answered" && typeof saved === "string") answers.set(saveAs, saved);
          nodeId = result.nextNodeId;
        } else {
          Object.assign(vars, { triggerText: text, lastReplyText: text, waitingForReply: false, waitOutcome: "reply" });
          nodeId = node.next ?? null;
        }
        continue;
      }
      listOptions = [];
      const result = previewFlowNode(node, vars, typeof vars.triggerText === "string" ? vars.triggerText : undefined);
      step.detail = result.detail;
      if (PREVIEW_MESSAGES.has(node.type) && result.detail) transcript.push({ speaker: "bot", text: result.detail });
      if (result.vars) Object.assign(vars, result.vars);
      if (result.paused) {
        return nextReply < replies.length
          ? fail("The preview ended before the supplied replies were reached.")
          : pause();
      }
      nodeId = result.nextNodeId;
    }

    if (nextReply < replies.length) {
      return fail("The preview ended before the supplied replies were reached.");
    }
    return nodeId
      ? fail(`Stopped after ${MAX_NODES_PER_RUN} steps. Check for a loop.`)
      : { status: "COMPLETED", steps, ...messages() };
  } catch (error) {
    return fail(error instanceof Error ? error.message : "Could not preview this flow.");
  }
}
