import crypto from "node:crypto";
import { ConversationChannel, Message, Prisma, prisma } from "@nexaflow/db";
import { MessageDirection, MessageStatus } from "@nexaflow/shared";
import { withWhatsAppConversationTransaction } from "./whatsappConversation.service";
import { recordOptIn, type RecordedInboundOptIn } from "./optIn.service";
import { persistExactInboundLink, type ExactInboundLink } from "./publicTemplateExactInbound.service";

function hasConfiguredSecret(secret: string | undefined): secret is string {
  return Boolean(
    secret &&
      !secret.startsWith("your_") &&
      secret !== "meta_app_secret_placeholder",
  );
}

export function verifyMetaSignature(
  rawBody: Buffer | undefined,
  signatureHeader: string | undefined,
  opts: {
    secret?: string;
    nodeEnv?: string;
  } = {},
): boolean {
  const secret = opts.secret ?? process.env.META_APP_SECRET;
  const nodeEnv = opts.nodeEnv ?? process.env.NODE_ENV;

  if (!hasConfiguredSecret(secret)) {
    return nodeEnv !== "production";
  }
  if (!rawBody || rawBody.length === 0) return false;
  if (!signatureHeader || !signatureHeader.startsWith("sha256=")) return false;

  const expected =
    "sha256=" +
    crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  const sigBuf = Buffer.from(signatureHeader, "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");
  if (sigBuf.length !== expectedBuf.length) return false;

  try {
    return crypto.timingSafeEqual(sigBuf, expectedBuf);
  } catch {
    return false;
  }
}

export async function hasProcessedMetaMessage(
  metaMessageId: string | null | undefined,
): Promise<boolean> {
  if (!metaMessageId) return false;
  const existing = await prisma.message.findUnique({
    where: { metaMessageId },
    select: { id: true },
  });
  return Boolean(existing);
}

function isUniqueConstraintError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === "P2002"
  );
}

export async function createInboundMessageOnce(input: {
  conversationId: string;
  content: string;
  metaMessageId?: string | null;
  /** Local id of the message this inbound quotes (reply-to), if resolved. */
  replyToId?: string | null;
  optOut?: { tenantId: string; contactId: string };
  /** Consent is committed atomically with the verified WhatsApp message. */
  optInSource?: string;
  /** The verified receiving phone from the WhatsApp webhook metadata. */
  whatsappScope?: { tenantId: string; contactId: string; phoneNumberId: string };
  exactBridge?: ExactInboundLink;
}): Promise<(Message & { isFirstMessage?: boolean; inboundOptIn?: RecordedInboundOptIn }) | null> {
  const data = {
    conversationId: input.conversationId,
    direction: MessageDirection.INBOUND,
    status: MessageStatus.DELIVERED,
    content: input.content,
    deliveredAt: new Date(),
    inboxHumanReply: input.whatsappScope ? false : undefined,
    metaMessageId: input.metaMessageId ?? null,
    replyToId: input.replyToId ?? null,
  };

  const persist = async (tx: Prisma.TransactionClient, optOut?: { tenantId: string; contactId: string }) => {
    const message = await tx.message.create({ data });
    if (input.exactBridge) { if (!input.whatsappScope || !input.metaMessageId) throw Error("Exact inbound scope required"); await persistExactInboundLink(tx, { tenantId: input.whatsappScope.tenantId, numberId: input.exactBridge.numberId, providerMessageId: input.metaMessageId, sourceMessageId: message.id, link: input.exactBridge }); }
    if (optOut) {
      const { tenantId, contactId } = optOut;
      // Replay protection and consent updates commit together.
      await tx.contact.updateMany({
        where: { id: contactId, tenantId, optedOut: false },
        data: { optedOut: true, optedOutAt: data.deliveredAt },
      });
      await tx.conversation.update({
        where: { id: input.conversationId, tenantId, contactId },
        data: { isActive: false },
      });
    } else if (input.optInSource && input.whatsappScope) {
      const { tenantId, contactId } = input.whatsappScope;
      const consent = await recordOptIn({
        tenantId, contactId, source: input.optInSource, at: message.createdAt, db: tx,
      });
      return { ...message, inboundOptIn: { source: input.optInSource, ...consent } };
    }
    return message;
  };

  try {
    if (!input.whatsappScope) {
      return await (input.optOut
        ? prisma.$transaction((tx) => persist(tx, input.optOut))
        : prisma.message.create({ data }));
    }

    const { tenantId, contactId, phoneNumberId } = input.whatsappScope;
    const scope = { tenantId, contactId, channel: ConversationChannel.WHATSAPP };
    return await withWhatsAppConversationTransaction(async (tx) => {
      const thread = await tx.conversation.findUnique({
        where: { id: input.conversationId, ...scope, contact: { tenantId } },
        select: {
          contact: { select: { optedOut: true } },
          tenant: { select: { wabaPhoneNumber: true } },
          wabaNumber: { select: { id: true, tenantId: true, phoneNumberId: true } },
        },
      });
      if (!thread) return null;

      const isPrimary = thread.tenant.wabaPhoneNumber === phoneNumberId;
      const receivingNumber = { tenantId, phoneNumberId };
      if (thread.wabaNumber
        ? thread.wabaNumber.tenantId !== tenantId || thread.wabaNumber.phoneNumberId !== phoneNumberId
        : !isPrimary) return null;
      if (input.exactBridge && thread.wabaNumber?.id !== input.exactBridge.numberId) throw Error("Exact inbound number changed");

      // Include closed threads and count only inbound messages. Unbound
      // history is the legacy representation of the current primary.
      // Serializable isolation makes this read and insert choose one winner
      // when two webhooks arrive together for the same contact and number.
      const isFirstMessage = !input.optOut && !thread.contact.optedOut && !(await tx.conversation.findFirst({
        where: {
          ...scope,
          OR: [{ wabaNumber: receivingNumber }, ...(isPrimary ? [{ wabaNumberId: null }] : [])],
          messages: { some: { direction: MessageDirection.INBOUND } },
        },
        select: { id: true },
      }));

      const message = await persist(tx, input.optOut ? { tenantId, contactId } : undefined);
      return { ...message, isFirstMessage };
    });
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      return null;
    }
    throw err;
  }
}
