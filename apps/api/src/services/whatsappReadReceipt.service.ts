import { prisma } from "@nexaflow/db";
import { META_GRAPH_BASE } from "../lib/metaGraph";
import { resolveNumberCredentials } from "./wabaNumber.service";
import { isChannelAvailable } from "./channelAvailability.service";

export async function sendWhatsAppReadReceipt(input: {
  tenantId: string;
  numberId: string;
  providerMessageId: string;
  phoneNumberId?: string;
  typing?: boolean;
}) {
  if (!await isChannelAvailable("WHATSAPP", input.tenantId)) return;
  const credentials = await resolveNumberCredentials(input.tenantId, input.numberId);
  if (credentials?.status !== "ACTIVE" || !credentials.accessToken ||
      (input.phoneNumberId && credentials.phoneNumberId !== input.phoneNumberId)) return;

  await fetch(`${META_GRAPH_BASE}/${encodeURIComponent(credentials.phoneNumberId)}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${credentials.accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp", status: "read", message_id: input.providerMessageId,
      ...(input.typing && { typing_indicator: { type: "text" } }),
    }),
    redirect: "error", signal: AbortSignal.timeout(5000),
  });
}

export async function sendReadReceiptOnArrival(input: {
  tenantId: string;
  numberId: string;
  phoneNumberId: string;
  providerMessageId: string;
}) {
  const number = await prisma.wabaNumber.findFirst({
    where: { id: input.numberId, tenantId: input.tenantId, status: "ACTIVE", phoneNumberId: input.phoneNumberId },
    select: { readReceiptsOnArrival: true },
  });
  if (number?.readReceiptsOnArrival) await sendWhatsAppReadReceipt(input);
}
