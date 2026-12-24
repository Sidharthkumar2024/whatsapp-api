// Cashfree, PhonePe, PayU and Stripe links update by themselves (ADR-136):
// every minute we ask the gateway about recent open links, and every 15
// minutes about older ones. No webhook has to be set up by the business.
import { prisma } from "@nexaflow/db";
import { getRedis } from "../lib/redis";
import { getOrder } from "./order.service";
import { LINK_PREFIX } from "./chatPaymentGateways.service";
import { syncPaymentLink } from "./paymentInChat.service";

const MINUTE = 60_000;
const FRESH_MS = 2 * 60 * MINUTE;
const KEEP_MS = 8 * 24 * 60 * MINUTE;
const AT_ONCE = 5;

export async function syncOpenPaymentLinks(now = new Date()): Promise<number> {
  const older = Math.floor(now.getTime() / MINUTE) % 15 === 0;
  const orders = await prisma.order.findMany({
    where: {
      status: { in: ["PLACED", "CONFIRMED"] }, contactId: { not: null },
      createdAt: { gte: new Date(now.getTime() - (older ? KEEP_MS : FRESH_MS)) },
      OR: [LINK_PREFIX.CASHFREE, LINK_PREFIX.PHONEPE, LINK_PREFIX.PAYU, LINK_PREFIX.STRIPE].map((prefix) => ({ paymentRef: { startsWith: prefix } })),
    },
    orderBy: { createdAt: "desc" }, take: older ? 500 : 200,
    select: { id: true, tenantId: true, contactId: true },
  });
  for (let index = 0; index < orders.length; index += AT_ONCE) {
    await Promise.all(orders.slice(index, index + AT_ONCE).map(async (row) => {
      try {
        await syncPaymentLink({ tenantId: row.tenantId, order: await getOrder(row.tenantId, row.id), contactId: row.contactId!, source: "gateway_check" });
      } catch (error) {
        console.warn("[chat-payments] could not check an order:", row.id, error instanceof Error ? error.message : "Unknown error");
      }
    }));
  }
  return orders.length;
}

let timer: ReturnType<typeof setInterval> | null = null;
let running = false;

export function startChatPaymentSyncWorker(): void {
  if (timer) return;
  timer = setInterval(() => {
    if (running) return;
    running = true;
    void (async () => {
      // One server at a time.
      if (await (await getRedis()).set("chat-payment-sync", "1", { NX: true, PX: MINUTE - 5_000 })) await syncOpenPaymentLinks();
    })().catch((error) => console.error("[chat-payments] check failed:", error instanceof Error ? error.message : error))
      .finally(() => { running = false; });
  }, MINUTE);
  timer.unref?.();
}
