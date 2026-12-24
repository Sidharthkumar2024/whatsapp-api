import { maybeSendAway, maybeSendWelcome } from "../inboxAutoReply.service";
import { prisma } from "@nexaflow/db";
import { isPartnerBasicPlanTenant } from "../features.service";
import { findFlowForInbound, startFlowRun } from "./engine";
import { maybeRunDefaultAgentReply } from "../aiAgentInbound.service";
import { getBusinessHours, isWithinBusinessHours } from "../businessHours.service";
import { findBotByIntent, maybeSendChatbotFallback } from "../chatbotFallback.service";
import { isConversationChatbotPaused } from "../chatbotPause.service";
import { groupedInboundTriggers, loadConditionFields, matchesConditionGroups, storedTriggerOptions } from "./conditionGroups";

/** Matches `ChatbotFlow.trigger` string values. */
export type FlowTriggerType =
  | "keyword"
  | "message_received"
  | "ad_referral"
  | "first_message"
  | "outside_business_hours"
  | "unmatched_message"
  | "lead_created"
  | "lead_stage_changed"
  | "tag_added"
  | "form_submitted"
  | "opt_in"
  | "order_created"
  | "order_status_changed"
  | "payment_confirmed"
  | "shopify_order_created"
  | "shopify_order_paid"
  | "shopify_order_fulfilled"
  | "shopify_payment_failed"
  | "woo_order_created"
  | "woo_order_completed"
  | "woo_order_cancelled"
  | "shopify_order_cancelled"
  | "cod_order_created"
  | "calendly_booked"
  | "calendly_cancelled"
  | "shiprocket_shipment_status"
  | "appointment_booked"
  | "contact_date"
  | "no_reply"
  | "payment_failed";

export const MAX_RUNS_PER_EVENT = 5;

export async function dispatchFlowTriggers(args: {
  tenantId: string;
  trigger: Exclude<FlowTriggerType, "payment_confirmed">;
  contactId?: string | null;
  conversationId?: string | null;
  triggerText?: string;
  conditionMessage?: string;
  inboundAt?: Date;
  /** For tag_added: the tag that was newly applied. */
  tag?: string;
  initialVars?: Record<string, unknown>;
}): Promise<number> {
  if (args.trigger === "keyword") {
    return 0;
  }

  let started = 0;
  try {
    if (await isConversationChatbotPaused(args)) return 0;
    // Partner-sold BASIC plans have no chatbots or automation.
    if (await isPartnerBasicPlanTenant(args.tenantId)) return 0;
    const flows = await prisma.chatbotFlow.findMany({
      where: {
        tenantId: args.tenantId,
        isActive: true,
        whatsappEnabled: true,
        trigger: args.trigger,
      },
      select: { id: true, triggerKeywords: true, ...(groupedInboundTriggers.has(args.trigger) ? { nodes: true } : {}) },
      // Bots for other tags are filtered out below, so a limit here could hide the matching one.
      ...(groupedInboundTriggers.has(args.trigger) || args.trigger === "tag_added" ? {} : { take: MAX_RUNS_PER_EVENT + 1 }),
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });

    const matched =
      args.trigger === "tag_added" && args.tag
        ? flows.filter((f) => {
            if (f.triggerKeywords.length === 0) return true;
            return f.triggerKeywords.includes(args.tag!);
          })
        : flows;

    let initialVars = args.initialVars;
    if (args.trigger === "outside_business_hours") {
      if (!args.inboundAt || matched.length === 0) return 0;
      const hours = await getBusinessHours(args.tenantId);
      if (isWithinBusinessHours(hours, args.inboundAt)) return 0;
      initialVars = { ...initialVars, businessHoursTimezone: hours.timezone };
    }

    const candidates = matched.map((flow) => ({
      ...flow,
      conditions: "nodes" in flow ? storedTriggerOptions(flow.nodes)?.conditions : undefined,
    }));
    const conditions = candidates.flatMap((candidate) => candidate.conditions?.groups.length ? [candidate.conditions] : []);
    const fields = conditions.length ? await loadConditionFields({
      tenantId: args.tenantId, contactId: args.contactId, conversationId: args.conversationId,
      message: args.conditionMessage ?? args.triggerText, at: args.inboundAt, conditions,
    }) : {};
    for (const flow of candidates) {
      if (started >= MAX_RUNS_PER_EVENT) break;
      if (flow.conditions && !matchesConditionGroups(flow.conditions, fields)) continue;
      await startFlowRun({
        tenantId: args.tenantId,
        flowId: flow.id,
        contactId: args.contactId,
        conversationId: args.conversationId,
        triggerText: args.triggerText,
        initialVars: {
          ...initialVars,
          ...(args.tag ? { triggerTag: args.tag } : {}),
        },
      });
      started += 1;
    }
  } catch (err) {
    console.error(`[flow-trigger:${args.trigger}]`, err);
  }
  return started;
}

export function dispatchLeadStageChange(lead: {
  id: string;
  tenantId: string;
  contactId: string;
  status: string;
}, previousStatus: string): void {
  if (lead.status === previousStatus) return;
  void dispatchFlowTriggers({
    tenantId: lead.tenantId,
    trigger: "lead_stage_changed",
    contactId: lead.contactId,
    initialVars: { leadId: lead.id, previousStatus, leadStatus: lead.status },
  });
}

/**
 * Inbound WhatsApp:
 *   1. Keyword flow match → start run.
 *   2. Otherwise, an ad referral can start an `ad_referral` flow.
 *   3. Otherwise, try first message, then outside business hours.
 *   4. Otherwise, a keyword flow with AI intent on whose topic fits.
 *   5. Otherwise, try `message_received`, then `unmatched_message`.
 *   6. Otherwise, if `Tenant.aiAgentAutoReply` and a default AI agent
 *      is configured → run the agent and send its reply.
 *   7. Otherwise, the away message, then a chatbot's fallback message.
 *
 * The T-052 AI fallback fires only when the preceding steps
 * matched nothing, so an operator who's set up an explicit flow keeps
 * the predictable scripted path; the AI is the "if nothing else, just
 * answer" net.
 */
export async function dispatchInboundMessageFlows(args: {
  tenantId: string;
  contactId: string;
  conversationId: string;
  text: string;
  label?: string;
  adReferral?: { adId: string | null; headline: string | null };
  firstMessage?: boolean;
  inboundAt?: Date;
}): Promise<void> {
  try {
    if (await isConversationChatbotPaused(args)) return;
    // Partner-sold BASIC plans have no chatbots, automation or AI replies.
    if (await isPartnerBasicPlanTenant(args.tenantId)) return;
    const flowId = args.text ? await findFlowForInbound(args.tenantId, args.text, args.contactId, args.conversationId, args.inboundAt, args.label) : null;
    if (flowId) {
      await startFlowRun({
        tenantId: args.tenantId,
        flowId,
        contactId: args.contactId,
        conversationId: args.conversationId,
        triggerText: args.text,
      });
      return;
    }

    const event = {
      tenantId: args.tenantId,
      contactId: args.contactId,
      conversationId: args.conversationId,
      triggerText: args.text,
      conditionMessage: args.label,
      inboundAt: args.inboundAt,
    };
    if (args.text && args.adReferral) {
      const started = await dispatchFlowTriggers({
        ...event,
        trigger: "ad_referral",
        initialVars: { adReferral: args.adReferral },
      });
      if (started > 0) return;
    }
    if (args.firstMessage) {
      const started = await dispatchFlowTriggers({ ...event, trigger: "first_message" });
      if (started > 0) return;
      // No welcome chatbot answered: the built-in welcome message may.
      if (await maybeSendWelcome({ ...event, text: args.text })) return;
    }
    // First inbound media can start a welcome flow. Existing reply-driven
    // automations and the default AI agent still require routable text.
    if (!args.text) return;
    if (args.inboundAt) {
      const started = await dispatchFlowTriggers({
        ...event,
        trigger: "outside_business_hours",
        inboundAt: args.inboundAt,
      });
      if (started > 0) return;
    }
    // The keywords missed: a bot with "AI intent" on may still fit the question.
    const intentFlowId = await findBotByIntent({ tenantId: args.tenantId, text: args.label || args.text });
    if (intentFlowId) {
      await startFlowRun({
        tenantId: args.tenantId, flowId: intentFlowId, contactId: args.contactId,
        conversationId: args.conversationId, triggerText: args.text, initialVars: { matchedBy: "ai_intent" },
      });
      return;
    }
    for (const trigger of ["message_received", "unmatched_message"] as const) {
      const started = await dispatchFlowTriggers({ ...event, trigger });
      if (started > 0) return;
    }

    // Nothing matched — try the default-agent auto-reply.
    const ai = await maybeRunDefaultAgentReply({
      tenantId: args.tenantId,
      contactId: args.contactId,
      conversationId: args.conversationId,
      text: args.text,
    });
    if (!ai.fired) {
      // Nothing answered: outside business hours the built-in away message may.
      const chat = { tenantId: args.tenantId, contactId: args.contactId, conversationId: args.conversationId };
      const away = await maybeSendAway({ ...chat, now: args.inboundAt });
      // With no AI agent in charge of the chat, the chatbot's fallback message may answer.
      if (!away && (ai.reason === "skipped_autoreply_off" || ai.reason === "skipped_no_default_agent")) {
        await maybeSendChatbotFallback(chat);
      }
      // Log the skip reason at debug level; this is the most common
      // codepath for tenants who haven't opted into auto-reply, so we
      // don't want to spam at info.
      if (process.env.AI_AGENT_LOG_SKIPS === "true") {
        console.log(`[ai-agent:inbound] skip=${ai.reason}`);
      }
    }
  } catch (err) {
    console.error("[flow-trigger:inbound]", err);
  }
}

/** Returns tags present in `next` but not in `prev`. */
export function tagsAdded(prev: string[], next: string[]): string[] {
  const before = new Set(prev);
  return next.filter((t) => t && !before.has(t));
}
