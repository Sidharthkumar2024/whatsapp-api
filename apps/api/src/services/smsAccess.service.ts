import { createHash } from "node:crypto";
import { prisma, type SmsMessage } from "@nexaflow/db";
import { ApiError, ErrorCodes, Permissions, RolePermissions } from "@nexaflow/shared";
import { getTenantFeatures } from "./features.service";
import { normalizeSmsRecipient } from "./smsRecipient";

export class SmsDispatchStopped extends ApiError { constructor(message: string) { super(ErrorCodes.FORBIDDEN, 403, message); } }
export async function currentSmsContext(row: Pick<SmsMessage, "tenantId" | "to" | "contactId" | "requestedByUserId">) {
  const workspace = await prisma.tenant.findFirst({ where: { id: row.tenantId, status: "ACTIVE", OR: [{ parentTenantId: null }, { parentTenant: { status: "ACTIVE" } }] }, select: { id: true } });
  if (!workspace || !(await getTenantFeatures(row.tenantId)).campaigns) throw new SmsDispatchStopped("The workspace, partner or campaign access is unavailable.");
  const actor = row.requestedByUserId ? await prisma.user.findFirst({ where: { id: row.requestedByUserId, tenantId: row.tenantId, status: "ACTIVE" }, select: { role: true, customRole: { select: { tenantId: true, permissions: true } } } }) : null;
  const permissions = [Permissions.TEAM_MANAGE, Permissions.CAMPAIGN_SEND];
  if (!actor || !permissions.every(permission => RolePermissions[actor.role].includes(permission)) || ((actor.role === "TEAM_LEAD" || actor.role === "AGENT") && actor.customRole && (actor.customRole.tenantId !== row.tenantId || !permissions.every(permission => actor.customRole!.permissions.includes(permission))))) throw new SmsDispatchStopped("The operator who requested this message no longer has permission.");
  if (row.contactId) {
    const contact = await prisma.contact.findFirst({ where: { id: row.contactId, tenantId: row.tenantId, optedOut: false }, select: { phoneNumber: true } });
    if (!contact || normalizeSmsRecipient(contact.phoneNumber) !== row.to) throw new SmsDispatchStopped("The saved recipient changed or opted out before dispatch.");
  } else {
    const digits = row.to.replace(/^\+/, "");
    if (await prisma.contact.findFirst({ where: { tenantId: row.tenantId, phoneNumber: { in: [digits, `+${digits}`] }, optedOut: true }, select: { id: true } })) throw new SmsDispatchStopped("This recipient has opted out.");
  }
  const config = await prisma.smsConfig.findUnique({ where: { tenantId: row.tenantId } });
  if (!config?.enabled || !config.baseUrl) throw new SmsDispatchStopped("The SMS gateway is disabled or not configured.");
  return config;
}
export const smsConfigFingerprint = (config: Awaited<ReturnType<typeof currentSmsContext>>) => createHash("sha256").update(JSON.stringify([config.provider, config.senderId, config.baseUrl, config.apiKey, config.apiSecret, config.enabled])).digest("hex");
