import { createHmac, timingSafeEqual } from "node:crypto";
import { Prisma, prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, TenantStatus, TenantType } from "@nexaflow/shared";
import { logAudit } from "./audit.service";

export type CustomerConnectionScope = { kind: "platform" } | { kind: "partner"; partnerTenantId: string };

const connectionSelect = {
  id: true,
  wabaId: true,
  wabaPhoneNumber: true,
  wabaAccessToken: true,
  wabaDisplayPhoneNumber: true,
  wabaAccountStatus: true,
  wabaTokenExpiresAt: true,
  metaBusinessId: true,
} satisfies Prisma.TenantSelect;

type CustomerConnection = Prisma.TenantGetPayload<{ select: typeof connectionSelect }>;

function scopedCustomer(customerId: string, scope: CustomerConnectionScope): Prisma.TenantWhereInput {
  if (scope.kind === "platform") {
    return { id: customerId, type: { in: [TenantType.DIRECT, TenantType.BUSINESS] } };
  }
  return {
    id: customerId,
    type: TenantType.BUSINESS,
    parentTenantId: scope.partnerTenantId,
    parentTenant: { is: { type: TenantType.WHITE_LABEL, status: TenantStatus.ACTIVE } },
  };
}

async function readConnection(db: Pick<Prisma.TransactionClient, "tenant">, where: Prisma.TenantWhereInput) {
  const customer = await db.tenant.findFirst({ where, select: connectionSelect });
  if (!customer) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Customer not found.");
  return customer;
}

function connectionRevision(customer: CustomerConnection) {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new ApiError(ErrorCodes.INTERNAL_SERVER_ERROR, 503, "WhatsApp connection reset is temporarily unavailable.");
  return createHmac("sha256", secret).update(JSON.stringify([
    "customer-whatsapp-reset", customer.id, customer.wabaId, customer.wabaPhoneNumber,
    customer.wabaAccessToken, customer.wabaTokenExpiresAt, customer.metaBusinessId,
  ])).digest("hex");
}

function connectionView(customer: CustomerConnection, canManage: boolean) {
  const canReset = canManage && Boolean(customer.wabaPhoneNumber || customer.wabaId || customer.wabaAccessToken || customer.metaBusinessId);
  return {
    connected: Boolean(customer.wabaPhoneNumber && customer.wabaAccessToken),
    phoneNumber: customer.wabaDisplayPhoneNumber,
    status: customer.wabaAccountStatus,
    revision: canReset ? connectionRevision(customer) : null,
    canReset,
  };
}

export async function getCustomerWhatsAppConnection(customerId: string, scope: CustomerConnectionScope, canManage: boolean) {
  return connectionView(await readConnection(prisma, scopedCustomer(customerId, scope)), canManage);
}

async function retainPrimaryHistory(tx: Prisma.TransactionClient, customer: CustomerConnection) {
  const phoneNumberId = customer.wabaPhoneNumber;
  if (!phoneNumberId) return;

  const mirror = await tx.wabaNumber.findUnique({ where: { phoneNumberId }, select: { id: true, tenantId: true } });
  if (mirror && mirror.tenantId !== customer.id) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "This connection has an inconsistent number assignment. Contact Support before resetting it.");
  }

  // A legacy primary may lack a mirror. Reserve it as disabled before a
  // number-list request begun earlier can try to recreate it as active.
  const number = mirror ?? await tx.wabaNumber.create({
    data: {
      tenantId: customer.id, phoneNumberId, wabaId: customer.wabaId,
      displayPhoneNumber: customer.wabaDisplayPhoneNumber, status: "DISABLED", isPrimary: false,
    },
    select: { id: true },
  });

  // Legacy threads use the current primary. Pin their sender without
  // modifying the thread timestamp before a new number can connect.
  await tx.$executeRaw`
    UPDATE "Conversation" SET "wabaNumberId" = ${number.id}
    WHERE "tenantId" = ${customer.id} AND "channel" = 'WHATSAPP' AND "wabaNumberId" IS NULL
  `;
  if (mirror) {
    await tx.wabaNumber.updateMany({
      where: { id: number.id, tenantId: customer.id },
      data: { isPrimary: false, status: "DISABLED", accessToken: null },
    });
  }
}

function changedConnection() {
  return new ApiError(ErrorCodes.CONFLICT, 409, "The WhatsApp connection changed. Reload it before resetting.");
}

export async function resetCustomerWhatsAppConnection(input: {
  customerId: string;
  scope: CustomerConnectionScope;
  revision: string;
  userId: string;
  ipAddress?: string;
  userAgent?: string;
}) {
  const { customerId, scope, revision, userId, ipAddress, userAgent } = input;
  try {
    return await prisma.$transaction(async tx => {
      const where = scopedCustomer(customerId, scope);
      const customer = await readConnection(tx, where);
      const current = connectionView(customer, true);
      if (!current.revision || !/^[a-f0-9]{64}$/.test(revision) ||
        !timingSafeEqual(Buffer.from(current.revision, "hex"), Buffer.from(revision, "hex"))) throw changedConnection();

      await retainPrimaryHistory(tx, customer);
      const { count } = await tx.tenant.updateMany({
        where: {
          ...where, wabaId: customer.wabaId, wabaPhoneNumber: customer.wabaPhoneNumber,
          wabaAccessToken: customer.wabaAccessToken, metaBusinessId: customer.metaBusinessId,
          wabaTokenExpiresAt: customer.wabaTokenExpiresAt,
        },
        data: {
          wabaId: null, wabaPhoneNumber: null, wabaAccessToken: null, wabaDisplayPhoneNumber: null,
          metaBusinessId: null, wabaQualityRating: null, wabaMessagingLimitTier: null, wabaAccountStatus: null,
          wabaLastSyncedAt: null, wabaLastSyncError: null, wabaTokenExpiresAt: null, wabaTokenExpiryWarnedAt: null,
          wabaBusinessName: null, wabaBusinessVertical: null, wabaBusinessAbout: null, wabaBusinessProfileSyncedAt: null,
        },
      });
      if (count !== 1) throw changedConnection();

      await logAudit({
        tenantId: customerId, userId, ipAddress, userAgent, action: "UPDATE",
        resource: "CustomerWhatsAppConnection", resourceId: customerId,
        oldValues: { connected: current.connected, phoneNumberId: customer.wabaPhoneNumber },
        newValues: { connected: false, source: scope.kind },
      }, tx);
      return connectionView(await readConnection(tx, where), true);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code)) throw changedConnection();
    throw error;
  }
}
