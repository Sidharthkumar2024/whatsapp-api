import { z } from "zod";
import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { encryptToken, decryptToken } from "../lib/tokenCrypto";
import { logAudit } from "./audit.service";
import { assertPartnerFirstTermPaid, firstTermPaymentSelect } from "./partnerFirstTerm.service";

export const merchantGateways = ["RAZORPAY", "STRIPE", "SWIFTUPI"] as const;
export type MerchantGateway = typeof merchantGateways[number];
const labelPrefix = "Partner merchant checkout: ";
const taxRateSchema = z.number().int().min(0).max(10_000);
const merchantMetadataSchema = z.object({ checkoutTaxBps: taxRateSchema.optional() }).passthrough();

function merchantMetadata(raw: string | null | undefined) {
  return merchantMetadataSchema.parse(raw ? JSON.parse(raw) : {});
}

export const partnerMerchantTaxPatch = z.object({ taxBps: taxRateSchema }).strict();

export const merchantGatewayInput = z.object({
  gateway: z.enum(merchantGateways),
  enabled: z.boolean(),
  mode: z.enum(["test", "live"]),
  keyId: z.string().trim().max(200).optional(),
  apiSecret: z.string().trim().min(8).max(2000),
  webhookSecret: z.string().trim().min(16).max(500),
  baseUrl: z.string().url().max(500).optional(),
  issuerName: z.string().trim().min(2).max(160),
  taxBps: taxRateSchema,
  autoChargeWholesale: z.boolean().default(false),
}).strict().superRefine((value, ctx) => {
  const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
  if (value.gateway === "RAZORPAY" && !new RegExp(`^rzp_${value.mode}_[A-Za-z0-9]+$`).test(value.keyId ?? "")) issue("keyId", "Use the matching Razorpay key ID.");
  if (value.gateway !== "RAZORPAY" && !value.apiSecret.startsWith(`sk_${value.mode}_`)) issue("apiSecret", "Use a secret key matching the selected mode.");
  if (value.gateway === "SWIFTUPI") {
    if (!value.baseUrl) issue("baseUrl", "SwiftUPI requires its HTTPS server address.");
    else {
      const url = new URL(value.baseUrl);
      if (url.protocol !== "https:" || url.username || url.password || url.port || url.pathname !== "/" || url.search || url.hash) issue("baseUrl", "Use an HTTPS origin without credentials, port, path or query.");
    }
  }
});
export type MerchantCredentials = z.infer<typeof merchantGatewayInput>;

export function merchantGatewayPublic(row: { id: string; ciphertext: string; metadata?: string | null; status: string; updatedAt: Date }) {
  const value = merchantGatewayInput.parse(JSON.parse(decryptToken(row.ciphertext)));
  return {
    id: row.id, gateway: value.gateway, enabled: value.enabled && row.status === "ACTIVE", mode: value.mode,
    keyHint: value.gateway === "RAZORPAY" ? value.keyId : `••••${value.apiSecret.slice(-4)}`,
    baseUrl: value.baseUrl ?? null, issuerName: value.issuerName, taxBps: merchantMetadata(row.metadata).checkoutTaxBps ?? value.taxBps, autoChargeWholesale: value.autoChargeWholesale, updatedAt: row.updatedAt,
  };
}

async function assertPartner(db: typeof prisma, partnerTenantId: string) {
  const partner = await db.tenant.findFirst({
    where: { id: partnerTenantId, type: "WHITE_LABEL", status: "ACTIVE", partnerTier: { whiteLabel: true, isActive: true } },
    select: firstTermPaymentSelect,
  });
  if (!partner) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "An active white-label partner tier is required for merchant payments.");
  assertPartnerFirstTermPaid(partner);
}

export async function listMerchantGateways(partnerTenantId: string) {
  await assertPartner(prisma, partnerTenantId);
  const rows = await prisma.secretVaultEntry.findMany({
    where: { scope: "PARTNER", tenantId: partnerTenantId, label: { startsWith: labelPrefix } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], distinct: ["label"],
  });
  return rows.map(merchantGatewayPublic);
}

export async function saveMerchantGateway(partnerTenantId: string, userId: string, raw: unknown) {
  await assertPartner(prisma, partnerTenantId);
  const value = merchantGatewayInput.parse(raw);
  // A new immutable credential version lets in-flight payments use the exact
  // merchant that created them after the owner rotates their current key.
  return prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`merchant-gateway:${partnerTenantId}:${value.gateway}`}, 0))`;
    const label = `${labelPrefix}${value.gateway}`;
    await tx.secretVaultEntry.updateMany({ where: { scope: "PARTNER", tenantId: partnerTenantId, label, status: "ACTIVE" }, data: { status: "DISABLED" } });
    const saved = await tx.secretVaultEntry.create({ data: {
      scope: "PARTNER", tenantId: partnerTenantId, label,
      provider: value.gateway === "SWIFTUPI" ? "CUSTOM" : value.gateway,
      ciphertext: encryptToken(JSON.stringify(value)), last4: value.apiSecret.slice(-4),
      metadata: JSON.stringify({ purpose: "PARTNER_MERCHANT_CHECKOUT", gateway: value.gateway }), createdByUserId: userId,
    } });
    await logAudit({ tenantId: partnerTenantId, userId, action: "UPDATE", resource: "PartnerMerchantGateway", resourceId: saved.id,
      newValues: { gateway: value.gateway, enabled: value.enabled, mode: value.mode, issuerName: value.issuerName, taxBps: value.taxBps, autoChargeWholesale: value.autoChargeWholesale } }, tx);
    return merchantGatewayPublic(saved);
  });
}

export async function updatePartnerMerchantTax(partnerTenantId: string, userId: string, id: string, taxBps: number) {
  await assertPartner(prisma, partnerTenantId);
  return prisma.$transaction(async tx => {
    const where = { id, tenantId: partnerTenantId, scope: "PARTNER" as const, label: { startsWith: labelPrefix } };
    const initial = await tx.secretVaultEntry.findFirst({ where, select: { label: true } });
    if (!initial) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Merchant gateway not found.");

    const gateway = initial.label.slice(labelPrefix.length);
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`merchant-gateway:${partnerTenantId}:${gateway}`}, 0))`;
    const latest = await tx.secretVaultEntry.findFirst({
      where: { tenantId: partnerTenantId, scope: "PARTNER", label: initial.label },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    if (latest?.id !== id) throw new ApiError(ErrorCodes.CONFLICT, 409, "This merchant gateway changed. Refresh before updating tax.");
    const previous = merchantGatewayPublic(latest);
    if (previous.taxBps === taxBps) return previous;

    // Keep the callback URL and encrypted credential version for existing orders.
    const metadata = { ...merchantMetadata(latest.metadata), checkoutTaxBps: taxBps };
    const saved = await tx.secretVaultEntry.update({ where, data: { metadata: JSON.stringify(metadata) } });
    await logAudit({
      tenantId: partnerTenantId, userId, action: "UPDATE", resource: "PartnerMerchantGateway", resourceId: id,
      oldValues: { taxBps: previous.taxBps }, newValues: { taxBps },
    }, tx);
    return merchantGatewayPublic(saved);
  });
}

export async function loadMerchantCredentials(partnerTenantId: string, credentialId: string, db: Pick<Prisma.TransactionClient, "secretVaultEntry"> = prisma) {
  const row = await db.secretVaultEntry.findFirst({ where: { id: credentialId, tenantId: partnerTenantId, scope: "PARTNER", label: { startsWith: labelPrefix } } });
  if (!row) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Merchant gateway not found.");
  const value = merchantGatewayInput.parse(JSON.parse(decryptToken(row.ciphertext)));
  return { value: { ...value, taxBps: merchantMetadata(row.metadata).checkoutTaxBps ?? value.taxBps }, active: row.status === "ACTIVE" };
}

export async function merchantWholesaleAutopayAllowed(partnerTenantId: string, gateway: MerchantGateway, tx: Prisma.TransactionClient) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`merchant-gateway:${partnerTenantId}:${gateway}`}, 0))`;
  // Under Serializable isolation a plain read can retain a snapshot from
  // before a concurrent revocation. A row lock forces a conflict/retry when
  // the selected policy changed while we waited for the merchant lock.
  const rows = await tx.$queryRaw<Array<{ ciphertext: string }>>`
    SELECT "ciphertext" FROM "SecretVaultEntry"
    WHERE "tenantId" = ${partnerTenantId} AND "scope" = 'PARTNER'
      AND "label" = ${`${labelPrefix}${gateway}`} AND "status" = 'ACTIVE'
    ORDER BY "createdAt" DESC LIMIT 1 FOR SHARE`;
  const row = rows[0];
  if (!row) return false;
  const value = merchantGatewayInput.parse(JSON.parse(decryptToken(row.ciphertext)));
  return value.enabled && value.autoChargeWholesale;
}

export async function disableMerchantGateway(partnerTenantId: string, userId: string, id: string) {
  await assertPartner(prisma, partnerTenantId);
  return prisma.$transaction(async tx => {
    const row = await tx.secretVaultEntry.findFirst({ where: { id, tenantId: partnerTenantId, scope: "PARTNER", label: { startsWith: labelPrefix } } });
    if (!row) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Merchant gateway not found.");
    const value = merchantGatewayInput.parse(JSON.parse(decryptToken(row.ciphertext)));
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`merchant-gateway:${partnerTenantId}:${value.gateway}`}, 0))`;
    const latest = await tx.secretVaultEntry.findFirst({ where: { tenantId: partnerTenantId, scope: "PARTNER", label: row.label }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true } });
    if (latest?.id !== id) throw new ApiError(ErrorCodes.CONFLICT, 409, "This merchant gateway changed. Refresh before turning payments off.");
    const changed = await tx.secretVaultEntry.updateMany({ where: { id, tenantId: partnerTenantId, scope: "PARTNER", label: { startsWith: labelPrefix } }, data: { status: "DISABLED" } });
    if (!changed.count) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Merchant gateway not found.");
    await logAudit({ tenantId: partnerTenantId, userId, action: "UPDATE", resource: "PartnerMerchantGateway", resourceId: id, newValues: { enabled: false } }, tx);
    return { enabled: false };
  });
}
