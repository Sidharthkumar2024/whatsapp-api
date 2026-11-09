import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { encryptToken, decryptTokenIfNeeded } from "../lib/tokenCrypto";
import { parseVerifiedMetaBusinessId } from "../lib/metaDirectBilling";
import { verifyMetaWhatsAppPhone } from "./whatsapp/metaPhoneAccess";
import { rethrowWhatsAppConnectionError } from "./whatsappConfig.service";
import { assertWhatsAppNumberCapacity } from "./whatsappNumberEntitlement.service";

// =====================================================================
// Multi-number inbox (T-035). A tenant can run several WABA phone numbers
// behind one inbox. The tenant's original single number
// (Tenant.wabaPhoneNumber / wabaAccessToken) stays the canonical PRIMARY;
// every existing send path (campaigns, drips, appointments, flows) keeps
// using it untouched. This service manages the WabaNumber table — a
// mirror of that primary PLUS any extra numbers — and resolves which
// number a given inbound message / conversation reply belongs to.
//
// Invariants (enforced here, not by DB constraints):
//   - Each tenant has exactly one isPrimary=true row, mirroring the
//     Tenant.wabaPhoneNumber columns.
//   - A number's accessToken may be NULL, meaning "reuse the tenant's
//     primary token" (true for the mirrored primary and for extra numbers
//     that live under the same WABA/app).
// =====================================================================

/** Public shape returned to the API — never leaks the encrypted token. */
export interface WabaNumberView {
  id: string;
  phoneNumberId: string;
  displayPhoneNumber: string | null;
  label: string | null;
  wabaId: string | null;
  isPrimary: boolean;
  status: string;
  hasOwnToken: boolean;
  createdAt: Date;
}

function toView(n: {
  id: string;
  phoneNumberId: string;
  displayPhoneNumber: string | null;
  label: string | null;
  wabaId: string | null;
  isPrimary: boolean;
  status: string;
  accessToken: string | null;
  createdAt: Date;
}): WabaNumberView {
  return {
    id: n.id,
    phoneNumberId: n.phoneNumberId,
    displayPhoneNumber: n.displayPhoneNumber,
    label: n.label,
    wabaId: n.wabaId,
    isPrimary: n.isPrimary,
    status: n.status,
    hasOwnToken: Boolean(n.accessToken),
    createdAt: n.createdAt,
  };
}

/**
 * Ensure the tenant's primary number exists as a WabaNumber row, mirroring
 * the Tenant.wabaPhoneNumber columns. Idempotent and self-healing: if the
 * primary phone_number_id changed on the Tenant (re-onboarding), the mirror
 * row is updated to match. Returns the primary row, or null when the tenant
 * has no configured number yet.
 */
export async function ensurePrimaryNumber(tenantId: string) {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: {
      wabaPhoneNumber: true,
      wabaDisplayPhoneNumber: true,
      wabaId: true,
      wabaQualityRating: true,
      wabaMessagingLimitTier: true,
      wabaAccountStatus: true,
    },
  });
  if (!tenant?.wabaPhoneNumber) return null;

  const existingPrimary = await prisma.wabaNumber.findFirst({
    where: { tenantId, isPrimary: true },
  });

  const mirror = {
    displayPhoneNumber: tenant.wabaDisplayPhoneNumber,
    wabaId: tenant.wabaId,
    qualityRating: tenant.wabaQualityRating,
    messagingLimitTier: tenant.wabaMessagingLimitTier,
    accountStatus: tenant.wabaAccountStatus,
  };

  if (existingPrimary) {
    if (existingPrimary.phoneNumberId !== tenant.wabaPhoneNumber) {
      // Primary number changed on the Tenant — re-point the mirror.
      return prisma.wabaNumber.update({
        where: { id: existingPrimary.id },
        data: { phoneNumberId: tenant.wabaPhoneNumber, ...mirror },
      });
    }
    return prisma.wabaNumber.update({
      where: { id: existingPrimary.id },
      data: mirror,
    });
  }

  // A row may already exist for this phone_number_id (e.g. added as an
  // "extra" before the tenant promoted it). Promote it in that case.
  const byNumber = await prisma.wabaNumber.findUnique({
    where: { phoneNumberId: tenant.wabaPhoneNumber },
  });
  if (byNumber && byNumber.tenantId === tenantId) {
    return prisma.wabaNumber.update({
      where: { id: byNumber.id },
      data: { isPrimary: true, ...mirror },
    });
  }

  return prisma.wabaNumber.create({
    data: {
      tenantId,
      phoneNumberId: tenant.wabaPhoneNumber,
      isPrimary: true,
      status: "ACTIVE",
      ...mirror,
    },
  });
}

/** List all of a tenant's numbers (primary first), ensuring the mirror exists. */
export async function listNumbers(tenantId: string): Promise<WabaNumberView[]> {
  await ensurePrimaryNumber(tenantId);
  const rows = await prisma.wabaNumber.findMany({
    where: { tenantId },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
  });
  return rows.map(toView);
}

export interface AddNumberInput {
  phoneNumberId: string;
  displayPhoneNumber?: string | null;
  label?: string | null;
  wabaId?: string | null;
  /** Plaintext access token; encrypted at rest. Omit to reuse the primary. */
  accessToken?: string | null;
}

/** Add an extra (non-primary) number to the tenant's inbox. */
export async function addNumber(
  tenantId: string,
  input: AddNumberInput,
): Promise<WabaNumberView> {
  const phoneNumberId = input.phoneNumberId.trim();
  if (!phoneNumberId) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "phoneNumberId is required.");
  }

  // Global uniqueness: a phone_number_id maps to exactly one WABA number.
  const clash = await prisma.wabaNumber.findUnique({ where: { phoneNumberId } });
  if (clash) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      clash.tenantId === tenantId
        ? "This number is already added to your inbox."
        : "This phone_number_id is already registered on the platform.",
    );
  }
  // Guard against colliding with the tenant's own primary (mirror not yet made).
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { wabaPhoneNumber: true, wabaId: true, wabaAccessToken: true },
  });
  if (tenant?.wabaPhoneNumber === phoneNumberId) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "This is already the tenant's primary number.",
    );
  }

  const legacyOwner = await prisma.tenant.findFirst({
    where: { id: { not: tenantId }, wabaPhoneNumber: phoneNumberId },
    select: { id: true },
  });
  if (legacyOwner) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "This WhatsApp phone is already connected to another workspace.");
  }

  const suppliedToken = input.accessToken?.trim();
  const accessToken = suppliedToken || decryptTokenIfNeeded(tenant?.wabaAccessToken);
  if (!accessToken) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Enter a Meta access token that can manage this WhatsApp phone number.");
  }
  const wabaId = input.wabaId?.trim() || (suppliedToken ? null : tenant?.wabaId ?? null);
  const verifiedPhone = await verifyMetaWhatsAppPhone({ phoneNumberId, wabaId, accessToken });

  try {
    const created = await prisma.$transaction(async (tx) => {
      const current = await tx.tenant.findUnique({
        where: { id: tenantId }, select: { wabaPhoneNumber: true, wabaId: true, wabaAccessToken: true },
      });
      if (!current) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Tenant not found.");
      if (current.wabaPhoneNumber === phoneNumberId || (!suppliedToken &&
          (current.wabaId !== tenant?.wabaId || current.wabaAccessToken !== tenant?.wabaAccessToken))) {
        throw new ApiError(ErrorCodes.CONFLICT, 409, "The primary WhatsApp connection changed while saving. Reload and try again.");
      }
      const legacyOwner = await tx.tenant.findFirst({
        where: { id: { not: tenantId }, wabaPhoneNumber: phoneNumberId }, select: { id: true },
      });
      if (legacyOwner) throw new ApiError(ErrorCodes.CONFLICT, 409, "This WhatsApp phone is already connected to another workspace.");
      await assertWhatsAppNumberCapacity(tx, tenantId, phoneNumberId);
      return tx.wabaNumber.create({ data: {
        tenantId,
        phoneNumberId,
        displayPhoneNumber: input.displayPhoneNumber?.trim() || verifiedPhone.display_phone_number || null,
        label: input.label?.trim() || null,
        wabaId,
        accessToken: suppliedToken ? encryptToken(suppliedToken) : null,
        isPrimary: false,
        status: "ACTIVE",
      } });
    }, { isolationLevel: "Serializable" });
    return toView(created);
  } catch (error) {
    rethrowWhatsAppConnectionError(error);
  }
}

export interface UpdateNumberInput {
  label?: string | null;
  displayPhoneNumber?: string | null;
  status?: "ACTIVE" | "DISABLED";
  /** New plaintext token; encrypted at rest. */
  accessToken?: string | null;
  /** Explicitly drop the per-number token (fall back to primary). */
  clearAccessToken?: boolean;
}

export async function updateNumber(
  tenantId: string,
  id: string,
  input: UpdateNumberInput,
): Promise<WabaNumberView> {
  const data: Record<string, unknown> = {};
  if (input.label !== undefined) data.label = input.label?.trim() || null;
  if (input.displayPhoneNumber !== undefined) {
    data.displayPhoneNumber = input.displayPhoneNumber?.trim() || null;
  }
  if (input.status !== undefined) data.status = input.status;
  if (input.clearAccessToken) {
    data.accessToken = null;
  } else if (input.accessToken?.trim()) {
    data.accessToken = encryptToken(input.accessToken.trim());
  }

  try {
    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.wabaNumber.findFirst({ where: { id, tenantId } });
      if (!row) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Number not found.");
      if (row.isPrimary && input.status === "DISABLED") {
        throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "The primary number cannot be disabled.");
      }
      if (input.status === "ACTIVE" && row.status !== "ACTIVE") {
        await assertWhatsAppNumberCapacity(tx, tenantId, row.phoneNumberId);
      }
      return tx.wabaNumber.update({ where: { id: row.id }, data });
    }, { isolationLevel: "Serializable" });
    return toView(updated);
  } catch (error) {
    rethrowWhatsAppConnectionError(error);
  }
}

/** Remove an extra number. The primary can't be removed here (it's the
 *  Tenant's canonical number). Conversations on the number are detached
 *  (wabaNumberId → null, i.e. they fall back to the primary). */
export async function removeNumber(tenantId: string, id: string): Promise<void> {
  const row = await prisma.wabaNumber.findFirst({ where: { id, tenantId } });
  if (!row) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Number not found.");
  if (row.isPrimary) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "The primary number cannot be removed; change it in WhatsApp settings.",
    );
  }
  await prisma.$transaction([
    prisma.conversation.updateMany({
      where: { tenantId, wabaNumberId: row.id },
      data: { wabaNumberId: null },
    }),
    prisma.wabaNumber.delete({ where: { id: row.id } }),
  ]);
}

/**
 * Given the phone_number_id an inbound message arrived on, resolve the
 * owning tenant AND the WabaNumber row to stamp on the conversation.
 * Checks the Tenant primary first (the common single-number case), then
 * any extra WabaNumber. Returns null when no tenant owns the number.
 */
export async function resolveInboundNumber(
  phoneNumberId: string,
): Promise<{ tenantId: string; wabaNumberId: string } | null> {
  const tenant = await prisma.tenant.findFirst({
    where: { wabaPhoneNumber: phoneNumberId },
    select: { id: true },
  });
  if (tenant) {
    const primary = await ensurePrimaryNumber(tenant.id);
    return primary
      ? { tenantId: tenant.id, wabaNumberId: primary.id }
      : { tenantId: tenant.id, wabaNumberId: "" };
  }

  const number = await prisma.wabaNumber.findUnique({
    where: { phoneNumberId },
    select: { id: true, tenantId: true, status: true },
  });
  if (number && number.status === "ACTIVE") {
    return { tenantId: number.tenantId, wabaNumberId: number.id };
  }
  return null;
}

/**
 * Resolve the send identity (phone_number_id + decrypted access token) for
 * a conversation. When the conversation is bound to a non-primary number
 * with its own token, that number sends; otherwise we fall back to the
 * tenant's primary credentials. Returns null when nothing is configured
 * (callers then use the tenant-primary path).
 */
export async function resolveSendIdentity(
  tenantId: string,
  wabaNumberId: string | null | undefined,
): Promise<{ phoneNumberId: string; accessToken: string } | null> {
  if (!wabaNumberId) return null;

  const number = await prisma.wabaNumber.findFirst({
    where: { id: wabaNumberId, tenantId },
    select: { phoneNumberId: true, accessToken: true, isPrimary: true, status: true },
  });
  if (!number) return null;
  if (number.status === "DISABLED") {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "The WhatsApp number for this conversation is disabled.");
  }

  // Own token wins; otherwise reuse the tenant's primary token.
  let token: string | null = null;
  if (number.accessToken) {
    token = decryptTokenIfNeeded(number.accessToken);
  }
  if (!token || number.isPrimary) {
    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { wabaAccessToken: true, wabaPhoneNumber: true, metaBusinessId: true },
    });
    // Embedded Signup owns the primary credentials. A mirror token must not
    // change the route or billing for that number.
    const directPrimary = tenant?.wabaPhoneNumber === number.phoneNumberId &&
      parseVerifiedMetaBusinessId(tenant.metaBusinessId);
    if (!token || directPrimary) {
      token = tenant?.wabaAccessToken
        ? decryptTokenIfNeeded(tenant.wabaAccessToken)
        : null;
    }
  }
  if (!token) return null;

  return { phoneNumberId: number.phoneNumberId, accessToken: token };
}
