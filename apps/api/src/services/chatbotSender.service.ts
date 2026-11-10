import { prisma } from "@nexaflow/db";
import { ApiError } from "@nexaflow/shared";
import { decryptTokenIfNeeded } from "../lib/tokenCrypto";
import { resolveSendIdentity } from "./wabaNumber.service";

type PrimaryCredentials = { wabaPhoneNumber: string | null; wabaAccessToken: string | null };
export type ChatbotSenderFailure = "conversation_unavailable" | "number_unavailable" | "no_waba" | "primary_required" | "token_decrypt_failed";
type ChatbotSender = { phoneNumberId: string; accessToken: string } | { reason: ChatbotSenderFailure };

export async function resolveChatbotSender(
  { tenantId, contactId, conversationId }: { tenantId: string; contactId: string; conversationId?: string | null },
  { primary, primaryOnly = false }: { primary?: PrimaryCredentials; primaryOnly?: boolean } = {},
): Promise<ChatbotSender> {
  const conversation = conversationId ? await prisma.conversation.findFirst({
    where: { id: conversationId, tenantId, contactId, channel: "WHATSAPP" },
    select: { wabaNumberId: true, wabaNumber: { select: { tenantId: true, phoneNumberId: true, status: true } } },
  }) : null;
  if (conversationId && !conversation) return { reason: "conversation_unavailable" };

  if (conversation?.wabaNumberId && !primaryOnly) {
    try {
      const sender = await resolveSendIdentity(tenantId, conversation.wabaNumberId);
      return sender ?? { reason: "number_unavailable" };
    } catch (error) {
      if (error instanceof ApiError && error.statusCode === 400) return { reason: "number_unavailable" };
      throw error;
    }
  }

  const credentials = primary ?? await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { wabaPhoneNumber: true, wabaAccessToken: true },
  });
  if (!credentials?.wabaPhoneNumber || !credentials.wabaAccessToken) return { reason: "no_waba" };
  if (conversation?.wabaNumberId && (conversation.wabaNumber?.tenantId !== tenantId ||
      conversation.wabaNumber.phoneNumberId !== credentials.wabaPhoneNumber || conversation.wabaNumber.status !== "ACTIVE")) {
    return { reason: "primary_required" };
  }

  const accessToken = decryptTokenIfNeeded(credentials.wabaAccessToken);
  return accessToken
    ? { phoneNumberId: credentials.wabaPhoneNumber, accessToken }
    : { reason: "token_decrypt_failed" };
}
