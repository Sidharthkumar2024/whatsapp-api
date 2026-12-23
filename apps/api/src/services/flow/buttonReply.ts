import type { FlowNode } from "./types";

export const TYPED_REPLY_BRANCH = "typed";
const promptButtonId = /^nxb_[0-9a-f-]{36}_(?:[1-9]|10)$/;

export type ButtonReply =
  | { kind: "button"; buttonId: string }
  | { kind: "text"; text: string };

export interface WaitingButtonPrompt {
  nodeId: string;
  at: string;
  buttons: Record<string, { id: string; title: string }>;
}

/** Steps whose choices can each open their own path: reply buttons and lists. */
export function isChoiceStep(type: string | undefined): boolean {
  return type === "BUTTONS" || type === "LIST";
}

export function waitsForButtonReply(node: Pick<FlowNode, "type" | "config">): boolean {
  return isChoiceStep(node.type) && node.config.waitForButtonReply === true;
}

export function buttonBranch(id: string): string {
  return `button:${id}`;
}

export function isPromptButtonId(id: string): boolean {
  return promptButtonId.test(id);
}

export function readWaitingButtonPrompt(trail: string): WaitingButtonPrompt | undefined {
  try {
    const step = JSON.parse(trail).at(-1);
    if (!isChoiceStep(step?.type) || step.result?.waiting !== true || !step.result?.promptButtons) return;
    return { nodeId: step.nodeId, at: step.at, buttons: step.result.promptButtons };
  } catch {
    return;
  }
}

export function routeButtonReply(
  node: FlowNode,
  reply: ButtonReply,
  buttonTitle?: string,
): { nextNodeId: string | null; vars: Record<string, unknown> } {
  const branch = reply.kind === "button" ? buttonBranch(reply.buttonId) : TYPED_REPLY_BRANCH;
  const text = reply.kind === "button" ? buttonTitle ?? reply.buttonId : reply.text;
  return {
    nextNodeId: node.branches?.[branch] ?? null,
    vars: {
      waitingForReply: false,
      waitOutcome: "reply",
      lastReplyText: text,
      triggerText: text,
      lastButtonId: reply.kind === "button" ? reply.buttonId : null,
    },
  };
}
