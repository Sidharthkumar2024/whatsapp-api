import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { META_GRAPH_BASE } from "../lib/metaGraph";
import { whatsAppUserIdOf } from "../lib/whatsappUserId";
import { getReplySender } from "./conversationSend.service";

type BlockResult = { error?: { code?: number }; block_users?: { failed_users?: Array<{ errors?: Array<{ code?: number }> }> } };

/** Blocks or unblocks a customer on the number their chat is with. Meta then stops messages both ways. */
export async function setWhatsAppBlocked(tenantId: string, conversationId: string, blocked: boolean) {
  const conversation = await prisma.conversation.findFirst({
    where: { id: conversationId, tenantId, channel: "WHATSAPP" },
    select: { wabaNumberId: true, contact: { select: { id: true, phoneNumber: true } } },
  });
  if (!conversation) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "WhatsApp chat not found.");
  const { contact } = conversation;
  const sender = await getReplySender(tenantId, conversation.wabaNumberId);
  const userId = whatsAppUserIdOf(contact.phoneNumber);
  const response = await fetch(`${META_GRAPH_BASE}/${encodeURIComponent(sender.phoneNumberId)}/block_users`, {
    method: blocked ? "POST" : "DELETE", redirect: "error", signal: AbortSignal.timeout(10_000),
    headers: { Authorization: `Bearer ${sender.accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", block_users: [userId ? { user_id: userId } : { user: contact.phoneNumber }] }),
  }).catch(() => null);
  const body = await response?.json().catch(() => null) as BlockResult | null;
  const failure = body?.block_users?.failed_users?.[0]?.errors?.[0]?.code ?? body?.error?.code;
  if (failure === 131047) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Meta only allows this within 24 hours of the customer's last message.");
  if (failure === 139101) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "This number's block list is full. Unblock someone first.");
  if (!response?.ok || !body?.block_users || failure !== undefined) {
    throw new ApiError(ErrorCodes.INTERNAL_SERVER_ERROR, 502, `Meta could not ${blocked ? "block" : "unblock"} this customer. Try again shortly.`);
  }
  const whatsappBlockedAt = blocked ? new Date() : null;
  await prisma.contact.updateMany({ where: { id: contact.id, tenantId }, data: { whatsappBlockedAt } });
  return { contactId: contact.id, blocked };
}
