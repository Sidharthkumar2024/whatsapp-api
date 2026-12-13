import { prisma } from "@nexaflow/db";
import { processTelegramReceipt } from "./telegramInbound.service";
import { dispatchTelegramOutbound, reconcileTelegramSends } from "./telegramOutbound.service";
/** Bounded scanner: durable rows, not an in-memory timer, own work across restarts. */
export async function scanTelegramWork() {
  await reconcileTelegramSends();
  const now = new Date();
  const receipts = await prisma.telegramUpdateReceipt.findMany({ where: { OR: [{ status: "PENDING" }, { status: "PROCESSING", claimedAt: { lt: new Date(+now - 5 * 60000) } }], AND: [{ OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }] }] }, select: { id: true }, orderBy: { createdAt: "asc" }, take: 25 });
  for (const row of receipts) await processTelegramReceipt(row.id);
  const sends = await prisma.telegramOutbound.findMany({ where: { status: "SCHEDULED", source: { in: ["MANUAL", "SCHEDULED"] }, AND: [{ OR: [{ scheduledAt: null }, { scheduledAt: { lte: now } }] }, { OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }] }] }, select: { id: true, tenantId: true }, orderBy: { createdAt: "asc" }, take: 25 });
  for (const row of sends) await dispatchTelegramOutbound(row.tenantId, row.id);
}
