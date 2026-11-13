import { Prisma } from "@nexaflow/db";
import { pickNextAgent } from "./routing.service";
import {
  activeWhatsAppConversationScope,
  findActiveWhatsAppConversation,
  withWhatsAppConversationTransaction,
} from "./whatsappConversation.service";

type ReferralFields = Pick<
  Prisma.ConversationUncheckedCreateInput,
  "ctwaClid" | "adSourceId" | "adSourceType" | "adSourceUrl" | "adHeadline"
>;

export async function findOrCreateInboundWhatsAppConversation(input: {
  tenantId: string;
  contactId: string;
  phoneNumberId: string;
  wabaNumberId: string | null;
  metaMessageId?: string | null;
  timestamp?: string | null;
  referral?: ReferralFields;
}) {
  const { tenantId, contactId, phoneNumberId, wabaNumberId, metaMessageId, timestamp, referral } = input;
  const scope = activeWhatsAppConversationScope(tenantId, contactId);
  let agentCandidate: { numberId: string | null; agentId: string | null } | null = null;

  for (;;) {
    const result = await withWhatsAppConversationTransaction(async (tx) => {
      // A concurrent STOP can commit its message and close the thread while
      // another delivery is retrying this transaction. Check the globally
      // unique provider id in the same snapshot before reopening any thread.
      if (metaMessageId) {
        const acceptedMessage = await tx.message.findUnique({
          where: { metaMessageId },
          select: { id: true },
        });
        if (acceptedMessage) return null;
      }

      const [tenant, contact, number] = await Promise.all([
        tx.tenant.findUnique({ where: { id: tenantId }, select: { wabaPhoneNumber: true, inboxAutoAssign: true } }),
        tx.contact.findFirst({ where: { id: contactId, tenantId }, select: { id: true } }),
        wabaNumberId
          ? tx.wabaNumber.findFirst({
              where: { id: wabaNumberId, tenantId, phoneNumberId, status: "ACTIVE" },
              select: { id: true },
            })
          : null,
      ]);
      const isPrimary = tenant?.wabaPhoneNumber === phoneNumberId;
      if (!tenant || !contact || (wabaNumberId ? !number : !isPrimary)) return null;

      const existingConvo = await findActiveWhatsAppConversation(tx, scope, wabaNumberId, isPrimary);

      // Agent selection reads workforce state and advances a Redis cursor.
      // Release the transaction first, then recheck the conversation before writing.
      let agentId = existingConvo?.agentId ?? undefined;
      if (!agentId && tenant.inboxAutoAssign !== false) {
        const primary = !number && isPrimary
          ? await tx.wabaNumber.findFirst({ where: { tenantId, phoneNumberId, isPrimary: true }, select: { id: true } })
          : null;
        const numberId = number?.id ?? primary?.id ?? null;
        if (!agentCandidate || agentCandidate.numberId !== numberId) return { routeForNumber: numberId };
        agentId = agentCandidate.agentId ?? undefined;
      }
      const now = new Date();
      const providerTime = Number(timestamp) * 1000;
      const inboundAt = Number.isSafeInteger(providerTime) && providerTime > 0 && providerTime <= now.getTime()
        ? new Date(providerTime)
        : now;
      const previousInboundAt = existingConvo?.lastInboundAt;
      const lastInboundAt = previousInboundAt && previousInboundAt > inboundAt ? previousInboundAt : inboundAt;
      // A customer reply moves a "Pending" chat back to Open.
      const activity = { lastMessageAt: now, lastInboundAt, agentId, pendingSince: null };
      const conversation = existingConvo
        ? await tx.conversation.update({
            where: { id: existingConvo.id, ...scope, wabaNumberId: existingConvo.wabaNumberId },
            data: {
              ...activity,
              slaBreachedAt: null,
              wabaNumberId: existingConvo.wabaNumberId === null ? wabaNumberId ?? undefined : undefined,
              ...(existingConvo.adSourceId === null && existingConvo.ctwaClid === null ? referral : undefined),
            },
          })
        : await tx.conversation.create({ data: { ...scope, ...activity, wabaNumberId, ...referral } });
      return { conversation, existingConvo, now };
    });
    if (!result || result.routeForNumber === undefined) return result;
    const numberId = result.routeForNumber;
    agentCandidate = { numberId, agentId: await pickNextAgent(tenantId, { inbox: { numberId } }) };
  }
}
