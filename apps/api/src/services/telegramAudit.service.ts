import type { Prisma } from "@nexaflow/db";
import type { TelegramScope } from "./telegramAccess.service";
export interface TelegramAuditMeta { ipAddress?: string; userAgent?: string }
/** Mandatory transactional audit. No token, message body, webhook URL or secret. */
export async function auditTelegram(tx: Pick<Prisma.TransactionClient, "auditLog">, scope: TelegramScope, operation: string, resourceId: string, meta: TelegramAuditMeta = {}) {
  await tx.auditLog.create({ data: { tenantId: scope.tenantId, userId: scope.userId, action: "UPDATE", resource: "Telegram", resourceId, newValues: JSON.stringify({ operation }), ipAddress: meta.ipAddress ?? null, userAgent: meta.userAgent ?? null } });
}
