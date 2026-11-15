// =====================================================================
// "Already paid" on payment reminders (ADR-090).
//
//   1. A quick reply to a recorded payment reminder opens a claim for that
//      due and asks the customer for a reference. That due's reminders pause.
//   2. The contact's next text in the same conversation within 24 hours is
//      saved on the claim, on the contact (payment_reference), and as a note
//      in the chat. The customer is thanked. That message doesn't start chatbots.
//   3. The team confirms or rejects the claim for that due. Both decisions
//      are audited. Older contact tags are handled separately.
// Replies use the chatbot text step, so opt-out, sending number, window and
// billing rules are the same as for bots.
// =====================================================================
import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { DEFAULT_ALREADY_PAID, matchesAlreadyPaid, parseRuleConfig, type AlreadyPaid, type RuleKind } from "./reminderRules";

const DAY = 86_400_000;
const REFERENCE_WAIT_MS = DAY;
const RECENT_REMINDER_MS = 30 * DAY;
export const CLAIM_STATUSES = ["AWAITING_REFERENCE", "CLAIMED", "CONFIRMED", "REJECTED"] as const;

type RuleConfigWithPaid = { stopIfTag?: string; alreadyPaid?: AlreadyPaid };

function configOf(rule: { kind: string; config: unknown }): RuleConfigWithPaid | null {
  try {
    return parseRuleConfig(rule.kind as RuleKind, rule.config) as RuleConfigWithPaid;
  } catch {
    return null;
  }
}

/** Pure: clean a typed payment reference. */
export function cleanReference(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, 120);
}

async function sendText(tenantId: string, contactId: string, conversationId: string, text: string): Promise<void> {
  try {
    const { nodeRegistry } = await import("./flow/nodes");
    await nodeRegistry.MESSAGE.run(
      { id: "already-paid", type: "MESSAGE", config: { text } },
      { tenantId, flowId: "already-paid", runId: "already-paid", contactId, conversationId, vars: {} },
    );
  } catch (err) {
    console.warn("[already-paid] reply not sent:", (err as Error).message);
  }
}

async function claimTransaction<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(work, { isolationLevel: "Serializable" });
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "P2034") || attempt >= 2) throw error;
    }
  }
}

async function saveReferenceOnContact(tenantId: string, contactId: string, reference: string) {
  const contact = await prisma.contact.findFirst({ where: { id: contactId, tenantId }, select: { customFields: true } });
  if (!contact) return;
  let fields: Record<string, unknown> = {};
  try {
    const parsed = contact.customFields ? JSON.parse(contact.customFields) : {};
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) fields = parsed as Record<string, unknown>;
  } catch {
    fields = {};
  }
  await prisma.contact.updateMany({
    where: { id: contactId, tenantId },
    data: { customFields: JSON.stringify({ ...fields, payment_reference: reference }) },
  });
}

/**
 * Signed inbound messages are checked before chatbots run.
 */
type InboundPaymentClaim = {
  tenantId: string;
  contactId: string;
  conversationId: string | null;
  button?: { senderPhoneNumberId: string; providerMessageId: string; labels: string[] };
  /** The typed text, only for plain text messages. */
  typedText?: string | null;
  inboundAt?: Date;
  now?: Date;
};

async function openClaim(args: InboundPaymentClaim, conversationId: string, now: Date): Promise<boolean> {
  const { tenantId, contactId, button } = args;
  if (!button) return false;
  const delivery = await prisma.reminderDelivery.findFirst({
    where: {
      tenantId, contactId, senderPhoneNumberId: button.senderPhoneNumberId,
      providerMessageId: button.providerMessageId, testMode: false, status: "SENT",
      createdAt: { gte: new Date(now.getTime() - RECENT_REMINDER_MS) },
      rule: { tenantId, enabled: true },
    },
    select: {
      id: true, ruleId: true, paymentDueKey: true, paymentButtonText: true,
      rule: { select: { kind: true, config: true } },
    },
  });
  if (!delivery?.paymentDueKey || !delivery.paymentButtonText) return false;
  const config = configOf(delivery.rule);
  if (!config?.alreadyPaid || !matchesAlreadyPaid({
    alreadyPaid: { ...config.alreadyPaid, buttonText: delivery.paymentButtonText },
  }, button.labels)) return false;

  const paid = config.alreadyPaid;
  const paymentDueKey = delivery.paymentDueKey;
  const result = await claimTransaction(async (tx) => {
    const prior = await tx.reminderPaymentClaim.findFirst({
      where: {
        tenantId, contactId,
        OR: [
          { reminderDeliveryId: delivery.id },
          { ruleId: delivery.ruleId, paymentDueKey, status: { in: ["AWAITING_REFERENCE", "CLAIMED", "CONFIRMED"] } },
        ],
      },
      select: { id: true },
    });
    if (prior) return "handled";
    // A plain-text reply has no debt identifier. Only one reference can be
    // expected from a contact at a time, even when they have several dues.
    const awaiting = await tx.reminderPaymentClaim.findFirst({
      where: { tenantId, contactId, status: "AWAITING_REFERENCE", claimedAt: { gte: new Date(now.getTime() - REFERENCE_WAIT_MS) } },
      select: { conversationId: true },
    });
    if (awaiting) return awaiting.conversationId === conversationId ? "handled" : "other_chat";

    const inserted = await tx.reminderPaymentClaim.createMany({
      data: {
        tenantId, contactId, conversationId, ruleId: delivery.ruleId, reminderDeliveryId: delivery.id,
        paymentDueKey, claimTag: paid.claimTag, paidTag: config.stopIfTag ?? "paid", claimedAt: now,
      },
      skipDuplicates: true,
    });
    return inserted.count ? "opened" : "handled";
  });
  if (result === "opened") await sendText(tenantId, contactId, conversationId, paid.askText);
  return result !== "other_chat";
}

export async function handlePaymentClaimInbound(args: InboundPaymentClaim): Promise<boolean> {
  const { conversationId } = args;
  if (!conversationId) return false;
  try {
    const now = args.now ?? new Date();
    if (args.button) return await openClaim(args, conversationId, now);
    const typed = args.typedText ? cleanReference(args.typedText) : "";
    if (!typed) return false;

    const awaiting = await prisma.reminderPaymentClaim.findFirst({
      where: {
        tenantId: args.tenantId, contactId: args.contactId, conversationId,
        status: "AWAITING_REFERENCE",
        claimedAt: { gte: new Date(now.getTime() - REFERENCE_WAIT_MS), lte: args.inboundAt ?? now },
      },
      orderBy: { claimedAt: "desc" },
    });
    if (!awaiting || awaiting.conversationId !== conversationId) return false;
    const { count } = await prisma.reminderPaymentClaim.updateMany({
      where: {
        id: awaiting.id, tenantId: args.tenantId, contactId: args.contactId,
        conversationId, status: "AWAITING_REFERENCE",
      },
      data: { status: "CLAIMED", reference: typed, referenceAt: now },
    });
    if (!count) return false;
    await saveReferenceOnContact(args.tenantId, args.contactId, typed);
    await prisma.conversationNote.create({
      data: { tenantId: args.tenantId, conversationId, authorId: null, body: `Customer says they have paid. Payment reference: ${typed}` },
    }).catch(() => undefined);
    const rule = awaiting.ruleId
      ? await prisma.reminderRule.findFirst({ where: { id: awaiting.ruleId, tenantId: args.tenantId }, select: { kind: true, config: true } })
      : null;
    const thanks = (rule && configOf(rule)?.alreadyPaid?.thanksText) || DEFAULT_ALREADY_PAID.thanksText;
    await sendText(args.tenantId, args.contactId, conversationId, thanks);
    return true;
  } catch (err) {
    console.warn("[already-paid] skipped:", (err as Error).message);
    return false;
  }
}

export async function listPaymentClaims(tenantId: string, status?: string) {
  const claims = await prisma.reminderPaymentClaim.findMany({
    where: { tenantId, ...(status ? { status } : {}) },
    orderBy: { claimedAt: "desc" },
    take: 200,
  });
  const contactIds = [...new Set(claims.map((c) => c.contactId))];
  const ruleIds = [...new Set(claims.map((c) => c.ruleId).filter((id): id is string => !!id))];
  const [contacts, rules] = await Promise.all([
    prisma.contact.findMany({ where: { tenantId, id: { in: contactIds } }, select: { id: true, name: true, phoneNumber: true } }),
    prisma.reminderRule.findMany({ where: { tenantId, id: { in: ruleIds } }, select: { id: true, name: true } }),
  ]);
  return claims
    .filter((c) => contacts.some((x) => x.id === c.contactId))
    .map((c) => ({
      ...c,
      contact: contacts.find((x) => x.id === c.contactId)!,
      rule: c.ruleId ? rules.find((r) => r.id === c.ruleId) ?? null : null,
    }));
}

/** Team decision on a claim. Returns the before/after for the audit log. */
export async function resolvePaymentClaim(tenantId: string, id: string, userId: string, outcome: "paid" | "not_received") {
  return claimTransaction(async (tx) => {
    const claim = await tx.reminderPaymentClaim.findFirst({ where: { id, tenantId } });
    if (!claim) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Payment claim not found.");
    if (claim.status === "CONFIRMED" || claim.status === "REJECTED") {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "This claim was already resolved.");
    }
    const status = outcome === "paid" ? "CONFIRMED" : "REJECTED";
    const { count } = await tx.reminderPaymentClaim.updateMany({
      where: { id, tenantId, status: { in: ["AWAITING_REFERENCE", "CLAIMED"] } },
      data: { status, resolvedAt: new Date(), resolvedByUserId: userId },
    });
    if (!count) throw new ApiError(ErrorCodes.CONFLICT, 409, "This claim was already resolved.");
    if (!claim.paymentDueKey) {
      // A legacy claim cannot identify a single due. Record the decision and
      // release its old pause tag, without setting a global paid tag.
      const otherLegacyClaim = await tx.reminderPaymentClaim.findFirst({
        where: {
          tenantId, id: { not: id }, contactId: claim.contactId, claimTag: claim.claimTag,
          paymentDueKey: null, status: { in: ["AWAITING_REFERENCE", "CLAIMED"] },
        },
        select: { id: true },
      });
      if (!otherLegacyClaim) {
        const scope = { id: claim.contactId, tenantId };
        const contact = await tx.contact.findFirst({ where: scope, select: { tags: true } });
        if (contact?.tags.includes(claim.claimTag)) {
          await tx.contact.updateMany({ where: scope, data: { tags: contact.tags.filter((tag) => tag !== claim.claimTag) } });
        }
      }
    }
    return {
      before: { status: claim.status },
      after: {
        status, contactId: claim.contactId, reference: claim.reference,
        reminderDeliveryId: claim.reminderDeliveryId, paymentDueKey: claim.paymentDueKey,
      },
    };
  });
}
