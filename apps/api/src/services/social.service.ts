import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { encryptToken } from "../lib/tokenCrypto";
import { isSupportedPlatform, normalizeHandle } from "./socialCore";

// =====================================================================
// Social accounts — connect/manage FB/IG/LinkedIn/X/YouTube/TikTok accounts for
// the multi-platform post scheduler. Relation-free (tenantId scalar). Access
// tokens are encrypted at rest and never returned to the client.
// =====================================================================

export interface SocialAccountSafe {
  id: string;
  platform: string;
  handle: string;
  externalId: string | null;
  status: string;
  hasToken: boolean;
  connectedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface SocialAccountRow {
  id: string;
  platform: string;
  handle: string;
  externalId: string | null;
  accessToken: string | null;
  status: string;
  connectedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

function toSafe(row: SocialAccountRow): SocialAccountSafe {
  return {
    id: row.id,
    platform: row.platform,
    handle: row.handle,
    externalId: row.externalId,
    status: row.status,
    hasToken: Boolean(row.accessToken),
    connectedAt: row.connectedAt ? row.connectedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listAccounts(tenantId: string): Promise<SocialAccountSafe[]> {
  const rows = await prisma.socialAccount.findMany({
    where: { tenantId },
    orderBy: { createdAt: "desc" },
  });
  return rows.map((r) => toSafe(r as SocialAccountRow));
}

export interface ConnectAccountInput {
  platform: string;
  handle: string;
  externalId?: string | null;
  accessToken?: string | null;
}

/**
 * Connect (or re-connect) a social account. Upserts on (tenant, platform,
 * handle): re-connecting the same handle refreshes its token/status rather than
 * erroring on the unique constraint.
 */
export async function connectAccount(
  tenantId: string,
  input: ConnectAccountInput,
): Promise<SocialAccountSafe> {
  if (!isSupportedPlatform(input.platform)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Unsupported social platform.");
  }
  const handle = normalizeHandle(input.handle);
  if (!handle) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "A handle is required.");
  }
  const token = input.accessToken ? encryptToken(input.accessToken) : undefined;

  const existing = await prisma.socialAccount.findFirst({
    where: { tenantId, platform: input.platform as never, handle },
  });

  const row = existing
    ? await prisma.socialAccount.update({
        where: { id: existing.id },
        data: {
          externalId: input.externalId ?? existing.externalId,
          ...(token !== undefined ? { accessToken: token } : {}),
          status: "CONNECTED" as never,
          connectedAt: new Date(),
        },
      })
    : await prisma.socialAccount.create({
        data: {
          tenantId,
          platform: input.platform as never,
          handle,
          externalId: input.externalId ?? null,
          accessToken: token ?? null,
          status: "CONNECTED" as never,
          connectedAt: new Date(),
        },
      });
  return toSafe(row as SocialAccountRow);
}

async function findScoped(tenantId: string, id: string): Promise<SocialAccountRow> {
  const row = await prisma.socialAccount.findFirst({ where: { id, tenantId } });
  if (!row) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Social account not found.");
  return row as SocialAccountRow;
}

export async function setAccountStatus(
  tenantId: string,
  id: string,
  status: "CONNECTED" | "DISCONNECTED" | "ERROR",
): Promise<SocialAccountSafe> {
  await findScoped(tenantId, id);
  const row = await prisma.socialAccount.update({
    where: { id },
    data: { status: status as never },
  });
  return toSafe(row as SocialAccountRow);
}

export async function deleteAccount(tenantId: string, id: string): Promise<void> {
  await findScoped(tenantId, id);
  await prisma.socialAccount.delete({ where: { id } });
}
