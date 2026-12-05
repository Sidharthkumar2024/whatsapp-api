import { ApiError, ErrorCodes } from "@nexaflow/shared";
import type { NativeAiChannel } from "../aiAgentChannelBinding.service";
import type { FlowNode } from "./types";

export const NATIVE_FLOW_NODE_TYPES = [
  "START", "END", "MESSAGE", "IMAGE", "BUTTONS", "ASK_QUESTION", "WAIT_FOR_REPLY", "DELAY", "CONDITION", "SWITCH", "FILTER",
  "SET_VARIABLE", "ADD_TAG", "REMOVE_TAG", "UPDATE_CONTACT", "CREATE_LEAD", "ASSIGN", "AGENT_TRANSFER", "ADD_NOTE", "NOTIFY_AGENT", "SET_CHAT_STATUS",
  "BUSINESS_HOURS_CHECK", "AB_SPLIT", "RANDOMIZER", "GO_TO_STEP", "AI_AGENT", "LINK_BOT", "WEBHOOK",
] as const;
export const NATIVE_FLOW_TRIGGERS = ["keyword", "message_received", "first_message", "outside_business_hours", "unmatched_message", "manual"] as const;

export function nativeFlowCapabilities() {
  return { channels: (["INSTAGRAM", "FACEBOOK", "WEBCHAT", "TELEGRAM"] as const).map(channel => ({
    channel, nodeTypes: NATIVE_FLOW_NODE_TYPES.filter(type => channel !== "TELEGRAM" || type !== "IMAGE" && type !== "BUTTONS"), triggers: [...NATIVE_FLOW_TRIGGERS],
    textLimit: 1000, replyButtonLimit: channel === "TELEGRAM" ? 0 : 3, replyButtonTitleLimit: 20, media: channel === "TELEGRAM" ? [] : ["image"],
    sessionHours: channel === "WEBCHAT" || channel === "TELEGRAM" ? null : 24,
  })) };
}

export function nativeGraphIssues(nodes: FlowNode[], channel: NativeAiChannel, trigger?: string) {
  const issues: Array<{ channel: string; nodeId?: string; code: string; message: string }> = [];
  if (trigger && !NATIVE_FLOW_TRIGGERS.includes(trigger as typeof NATIVE_FLOW_TRIGGERS[number])) issues.push({ channel, code: "unsupported_trigger", message: `${channel} cannot use trigger ${trigger}.` });
  for (const node of nodes) {
    const error = (code: string, message: string) => issues.push({ channel, nodeId: node.id, code, message: `${channel} step ${node.id}: ${message}` });
    if (channel === "TELEGRAM" && (node.type === "IMAGE" || node.type === "BUTTONS")) { error("unsupported_node", "Telegram currently supports plain text only."); continue; }
    if (!NATIVE_FLOW_NODE_TYPES.includes(node.type as typeof NATIVE_FLOW_NODE_TYPES[number])) { error("unsupported_node", `${node.type} is not supported on this channel.`); continue; }
    if (node.config.fallbackTemplateId || Array.isArray(node.config.fallbackBodyParams) && node.config.fallbackBodyParams.length) error("whatsapp_fallback", "WhatsApp template fallback is unavailable.");
    if ((node.type === "MESSAGE" || node.type === "ASK_QUESTION") && typeof node.config.text === "string" && node.config.text.length > 1000) error("text_limit", "Use at most 1000 characters.");
    if (node.type === "BUTTONS" && (node.config.header || node.config.footer)) error("button_format", "Native reply choices support body and text titles; remove WhatsApp header/footer.");
    if (node.type === "BUTTONS" && (typeof node.config.body !== "string" || !node.config.body.trim() || node.config.body.length > 1000 || !Array.isArray(node.config.buttons) || node.config.buttons.length < 1 || node.config.buttons.length > 3)) error("button_choices", "Use a body of 1–1000 characters and one to three reply choices.");
    if (node.type === "ASK_QUESTION" && (typeof node.config.question !== "string" || !node.config.question.trim() || node.config.question.length > 1000)) error("question_text", "Use a question of 1–1000 characters.");
    if (node.type === "IMAGE" && node.config.caption) error("image_caption", "Send the caption in a separate MESSAGE step.");
    if (node.type === "UPDATE_CONTACT" && /phone|opt.?in|whatsapp/i.test(String(node.config.field ?? node.config.key ?? ""))) error("phone_field", "Native identity cannot overwrite WhatsApp phone/consent.");
  }
  return issues;
}

export function assertNativeGraph(nodes: FlowNode[], channel: NativeAiChannel, trigger?: string): void {
  const issues = nativeGraphIssues(nodes, channel, trigger);
  if (issues.length) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, issues.map(issue => issue.message).join(" "));
}

export function isNativeFlowCompatible(flow: { nodes: string; trigger?: string }, channel: NativeAiChannel): boolean {
  try { return nativeGraphIssues(JSON.parse(flow.nodes) as FlowNode[], channel, flow.trigger).length === 0; } catch { return false; }
}
