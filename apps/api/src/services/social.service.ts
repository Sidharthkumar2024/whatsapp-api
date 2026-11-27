import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { encryptToken } from "../lib/tokenCrypto";
import { isSupportedPlatform, normalizeHandle } from "./socialCore";
import { assertChannelAvailable, getEffectiveChannelAvailability } from "./channelAvailability.service";
import {
  resolveInitialStatus,
  summarizePost,
  type PostRow,
  type PostSummary,
} from "./socialPostCore";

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
  const { channels } = await getEffectiveChannelAvailability(tenantId);
  const rows = await prisma.socialAccount.findMany({
    where: { tenantId },
    orderBy: { createdAt: "desc" },
  });
  return rows.filter(row => (row.platform !== "INSTAGRAM" || channels.INSTAGRAM) && (row.platform !== "FACEBOOK" || channels.FACEBOOK)).map((r) => toSafe(r as SocialAccountRow));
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
  if (input.platform === "INSTAGRAM" || input.platform === "FACEBOOK") await assertChannelAvailable(input.platform, tenantId);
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
  const existing = await findScoped(tenantId, id);
  if (status === "CONNECTED" && (existing.platform === "INSTAGRAM" || existing.platform === "FACEBOOK")) await assertChannelAvailable(existing.platform, tenantId);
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

// ---- Posts -----------------------------------------------------------------

export interface CreatePostInput {
  caption: string;
  mediaUrls?: string[];
  targetAccountIds?: string[];
  scheduledAt?: string | null;
}

export interface PostInput {
  caption?: string;
  mediaUrls?: string[];
  targetAccountIds?: string[];
  scheduledAt?: string | null;
}

/** Reject any target account id that doesn't belong to this tenant. */
async function assertTargetsOwned(tenantId: string, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const owned = await prisma.socialAccount.count({ where: { tenantId, id: { in: ids } } });
  if (owned !== new Set(ids).size) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "One or more target accounts are invalid.");
  }
}

export async function listPosts(tenantId: string): Promise<PostSummary[]> {
  const rows = await prisma.socialPost.findMany({
    where: { tenantId },
    orderBy: { createdAt: "desc" },
  });
  return rows.map((r) => summarizePost(r as PostRow));
}

export async function createPost(tenantId: string, input: CreatePostInput): Promise<PostSummary> {
  const targetAccountIds = input.targetAccountIds ?? [];
  await assertTargetsOwned(tenantId, targetAccountIds);
  const scheduledAt = input.scheduledAt ? new Date(input.scheduledAt) : null;
  const row = await prisma.socialPost.create({
    data: {
      tenantId,
      caption: input.caption.trim(),
      mediaUrls: input.mediaUrls ?? [],
      targetAccountIds,
      scheduledAt,
      status: resolveInitialStatus(scheduledAt) as never,
    },
  });
  return summarizePost(row as PostRow);
}

async function findScopedPost(tenantId: string, id: string) {
  const row = await prisma.socialPost.findFirst({ where: { id, tenantId } });
  if (!row) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Post not found.");
  return row;
}

export async function updatePost(
  tenantId: string,
  id: string,
  input: PostInput,
): Promise<PostSummary> {
  await findScopedPost(tenantId, id);
  const data: Record<string, unknown> = {};
  if (input.caption !== undefined) data.caption = input.caption.trim();
  if (input.mediaUrls !== undefined) data.mediaUrls = input.mediaUrls;
  if (input.targetAccountIds !== undefined) {
    await assertTargetsOwned(tenantId, input.targetAccountIds);
    data.targetAccountIds = input.targetAccountIds;
  }
  if (input.scheduledAt !== undefined) {
    const scheduledAt = input.scheduledAt ? new Date(input.scheduledAt) : null;
    data.scheduledAt = scheduledAt;
    data.status = resolveInitialStatus(scheduledAt) as never;
  }
  const row = await prisma.socialPost.update({ where: { id }, data });
  return summarizePost(row as PostRow);
}

export async function deletePost(tenantId: string, id: string): Promise<void> {
  await findScopedPost(tenantId, id);
  await prisma.socialPost.delete({ where: { id } });
}
