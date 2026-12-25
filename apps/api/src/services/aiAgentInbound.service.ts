import { prisma } from "@nexaflow/db";
import { ApiError, MessageDirection, MessageStatus } from "@nexaflow/shared";
import { runAgent } from "./aiAgentRunner.service";
import { getDefaultAgent } from "./aiAgent.service";
import { sendWhatsAppText } from "./whatsapp";
import { canSendNow, recordSend } from "./sendThrottle.service";
import { assertCanAffordMessage, debitMessage } from "./billing.service";
import { resolveWhatsAppMessageBilling } from "./whatsapp/metaBilling";
import { dispatchAgentTool, type ToolDispatchResult } from "./aiAgentTool.service";
import { replyAfterTools } from "./aiAgentFollowUp";
import { normalizeReceptionist } from "./receptionist.service";
import { isConversationChatbotPaused } from "./chatbotPause.service";
import { resolveChatbotSender } from "./chatbotSender.service";
import { prepareApprovedTextTemplate } from "./conversationTemplate.service";
import { aiRepliesInChat, assertAiSpendAllowed, chatCapReached, handChatToTeam } from "./aiLimits.service";

// T-052 slice 4: inbound auto-reply fallback.
//
// When an inbound WhatsApp message:
//   (a) does NOT match any keyword/event-triggered flow, AND
//   (b) the tenant has `aiAgentAutoReply: true`, AND
//   (c) the tenant has a default AiAgent that is ACTIVE
// ...then this helper runs that agent against the conversation and sends
// the reply back via WhatsApp. Returns true if it fired, false if any
// gate skipped it.
//
// Why a separate file from `flow/flowTrigger.service.ts` (the natural-
// looking host): keeping the AI plumbing here lets us mock just this
// module from the trigger-service tests, and lets the unit tests for
// THIS path stub Whatsapp/wallet/throttle/runner all in one place.

export interface InboundAutoReplyInput {
  tenantId: string;
  contactId: string;
  conversationId: string;
  text: string;
}

export type InboundAutoReplyReason =
  | "ok_sent"
  | "skipped_autoreply_off"
  | "skipped_chatbot_paused"
  | "skipped_no_default_agent"
  | "skipped_contact_opted_out"
  | "skipped_no_waba"
  | "skipped_throttled"
  | "skipped_unfunded"
  | "skipped_token_decrypt_failed"
  | "skipped_agent_escalated"
  | "skipped_agent_empty_reply"
  | "skipped_ai_chat_limit"
  | "skipped_ai_spend_limit"
  | "send_failed";

export interface InboundAutoReplyResult {
  fired: boolean;
  reason: InboundAutoReplyReason;
  // Populated when fired === true
  metaMessageId?: string;
  reply?: string;
  agentId?: string;
}

export async function maybeRunDefaultAgentReply(
  input: InboundAutoReplyInput,
): Promise<InboundAutoReplyResult> {
  // Gate 1: tenant-level auto-reply must be ON.
  const tenant = await prisma.tenant.findUnique({
    where: { id: input.tenantId },
    select: {
      aiAgentAutoReply: true,
      aiChatReplyCap: true,
      receptionistConfig: true,
      wabaPhoneNumber: true,
      wabaAccessToken: true,
    },
  });
  if (!tenant?.aiAgentAutoReply) {
    return { fired: false, reason: "skipped_autoreply_off" };
  }
  const paused = { fired: false, reason: "skipped_chatbot_paused" } as const;
  if (await isConversationChatbotPaused(input)) return paused;

  // Gate 2: a default ACTIVE agent must exist.
  const agent = await getDefaultAgent(input.tenantId);
  if (!agent) {
    return { fired: false, reason: "skipped_no_default_agent" };
  }

  // Gate 3: contact mustn't be opted out. (We have only the contactId
  // here; refetch to get the optedOut state since the webhook caller
  // may have toggled it on this same request.)
  const contact = await prisma.contact.findUnique({
    where: { id: input.contactId, tenantId: input.tenantId },
    select: { phoneNumber: true, optedOut: true },
  });
  if (!contact || contact.optedOut) {
    return { fired: false, reason: "skipped_contact_opted_out" };
  }

  // Resolve the reply on the same number before running the model.
  const sender = await resolveChatbotSender(input, { primary: tenant });
  if ("reason" in sender) {
    return { fired: false, reason: sender.reason === "token_decrypt_failed" ? "skipped_token_decrypt_failed" : "skipped_no_waba" };
  }

  // Build the conversation snapshot for the runner. Same pattern as
  // the AI_AGENT flow node — last N messages, chronological.
  const rows = await prisma.message.findMany({
    where: { conversationId: input.conversationId },
    orderBy: { createdAt: "desc" },
    take: 12,
    select: { direction: true, content: true },
  });
  const conversation = rows.reverse().map((m) => ({
    role:
      m.direction === MessageDirection.INBOUND
        ? ("user" as const)
        : ("assistant" as const),
    content: m.content,
  }));

  // If there are no messages on this conversation yet (rare; usually
  // the webhook just persisted the inbound, so we should see it),
  // synthesize from `text`.
  if (conversation.length === 0) {
    conversation.push({ role: "user", content: input.text });
  }

  // AI limits (ADR-077): too many AI replies in this chat, or the monthly
  // spending limit reached → hand the chat to the team instead of replying.
  if (tenant.aiChatReplyCap != null &&
      chatCapReached(await aiRepliesInChat(input.tenantId, input.conversationId), tenant.aiChatReplyCap)) {
    await handChatToTeam(input.tenantId, input.conversationId, "chat_limit");
    return { fired: false, reason: "skipped_ai_chat_limit", agentId: agent.id };
  }
  try {
    await assertAiSpendAllowed(input.tenantId);
  } catch (err) {
    if (err instanceof ApiError && err.statusCode === 402) {
      await handChatToTeam(input.tenantId, input.conversationId, "monthly_limit");
      return { fired: false, reason: "skipped_ai_spend_limit", agentId: agent.id };
    }
    throw err;
  }

  const receptionist = normalizeReceptionist(tenant.receptionistConfig);
  const runResult = await runAgent({
    tenantId: input.tenantId,
    agentId: agent.id,
    conversation,
    ...(receptionist.enabled && { booking: receptionist.booking }),
  });
  if (await isConversationChatbotPaused(input)) return paused;

  // When the agent already has words to send, its tools run in the background.
  // Otherwise the customer is waiting on the action, so its result comes first.
  let followUp: Awaited<ReturnType<typeof replyAfterTools>> = null;
  if (runResult.toolCalls.length > 0) {
    const allowedTools = Array.from(
      new Set(runResult.toolCalls.map((tc) => tc.tool)),
    );
    const running = Promise.all(
      runResult.toolCalls.map((tc) =>
        dispatchAgentTool(
          {
            tenantId: input.tenantId,
            contactId: input.contactId,
            conversationId: input.conversationId,
            allowedTools,
            startsChatbots: true,
          },
          { tool: tc.tool, arguments: tc.arguments },
        ),
      ),
    ).catch((err): ToolDispatchResult[] => {
      console.error("[ai-agent:inbound] tool dispatch error", err);
      return [];
    });
    if (!runResult.reply?.trim()) {
      followUp = await replyAfterTools({
        tenantId: input.tenantId, agentId: agent.id, contactId: input.contactId, conversation,
      }, await running);
      if (await isConversationChatbotPaused(input)) return paused;
    }
  }

  // The bot asked for a person, or could not answer. What happens next is the
  // agent's own fallback setting; "Stay silent" leaves the chat alone.
  const silentAfterTools = runResult.toolCalls.length > 0 && !runResult.reply?.trim() && !followUp?.reply?.trim();
  const transfer = silentAfterTools || [...runResult.toolCalls, ...(followUp?.toolCalls ?? [])].some((call) => call.tool === "TRANSFER_TO_HUMAN");
  const fallback = runResult.escalated && runResult.reason !== "fallback_empty_user_message" ? runResult.escalationBehavior : null;
  const toTeam = async () => {
    if (transfer || fallback === "ESCALATE_TO_HUMAN" || fallback === "SEND_TEMPLATE") {
      await handChatToTeam(input.tenantId, input.conversationId, "agent_escalated");
    }
  };
  let reply = (runResult.reply?.trim() || followUp?.reply || "").trim();
  if (runResult.escalated) {
    reply = "";
    if (fallback === "SEND_TEMPLATE" && agent.fallbackTemplateId) {
      // The customer has just written, so the approved wording can go out as a
      // normal reply. A template that is gone or needs values is skipped.
      reply = await prepareApprovedTextTemplate({ tenantId: input.tenantId, templateId: agent.fallbackTemplateId })
        .then(({ content }) => content, () => "");
    }
  }
  // The receptionist's greeting opens the first reply of a new chat.
  if (reply && !runResult.escalated && receptionist.enabled && receptionist.greeting && !conversation.some((m) => m.role === "assistant")) {
    reply = `${receptionist.greeting}\n\n${reply}`;
  }
  if (!reply) {
    await toTeam();
    return { fired: false, reason: runResult.escalated ? "skipped_agent_escalated" : "skipped_agent_empty_reply", agentId: agent.id };
  }
  try {
    return await sendAgentReply(input, { reply, agent, sender, phoneNumber: contact.phoneNumber, aiGenerated: !runResult.escalated });
  } finally {
    // Even when the send fails, the team must still get the chat.
    await toTeam();
  }
}

async function sendAgentReply(
  input: InboundAutoReplyInput,
  { reply, agent, sender, phoneNumber, aiGenerated }: {
    reply: string; agent: { id: string; name: string }; sender: { phoneNumberId: string; accessToken: string }; phoneNumber: string; aiGenerated: boolean;
  },
): Promise<InboundAutoReplyResult> {
  const paused = { fired: false, reason: "skipped_chatbot_paused" } as const;
  // Throttle + wallet gates before the actual WhatsApp call. Mirror
  // the same checks MESSAGE node uses so auto-reply respects the
  // tenant's send budget exactly as a flow-driven reply would.
  const gate = await canSendNow(input.tenantId, {
    phoneNumberId: sender.phoneNumberId,
  });
  if (!gate.allowed) {
    return { fired: false, reason: "skipped_throttled", agentId: agent.id };
  }
  const billing = await resolveWhatsAppMessageBilling(input.tenantId, sender);

  try {
    await assertCanAffordMessage(input.tenantId, billing);
  } catch (err) {
    if (err instanceof ApiError && err.statusCode === 402) {
      return { fired: false, reason: "skipped_unfunded", agentId: agent.id };
    }
    throw err;
  }


  let metaMessageId: string;
  if (await isConversationChatbotPaused(input)) return paused;
  try {
    metaMessageId = await sendWhatsAppText({
      ...billing,
      ...sender,
      tenantId: input.tenantId,
      to: phoneNumber.replace(/^\+/, ""),
      body: reply,
    });
  } catch (err) {
    console.error("[ai-agent:inbound] send failed", err);
    return { fired: false, reason: "send_failed", agentId: agent.id };
  }

  await recordSend(input.tenantId, { phoneNumberId: sender.phoneNumberId });
  await debitMessage(input.tenantId, metaMessageId, {
    ...billing,
    reason: `AI agent auto-reply (${agent.name})`,
  });

  await prisma.message.create({
    data: {
      conversationId: input.conversationId,
      direction: MessageDirection.OUTBOUND,
      status: MessageStatus.SENT,
      content: reply,
      metaMessageId,
      aiGenerated,
    },
  });

  return {
    fired: true,
    reason: "ok_sent",
    metaMessageId,
    reply,
    agentId: agent.id,
  };
}
