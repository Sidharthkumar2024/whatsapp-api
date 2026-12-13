import { prisma, Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import type { z } from "zod";
import { encryptToken } from "../lib/tokenCrypto";
import { isSupportedPlatform, normalizeHandle } from "./socialCore";
import { assertChannelAvailable, getEffectiveChannelAvailability } from "./channelAvailability.service";
import {
  isSocialMp4Url,
  resolveInitialStatus,
  summarizePost,
  type PostRow,
  type PostSummary,
  type SocialPostFormat,
} from "./socialPostCore";
import { validateYouTubePost, youtubeOptionsSchema } from "./socialYouTubePost";
import { assertNativeConnectionCapacity } from "./planConnectionLimits.service";
import { lockPlanConnectionTenant } from "./planEntitlements.service";
import { validateLinkedInPost } from "./socialLinkedInPost";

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
  oauthRefreshToken?: string | null;
  oauthAccessExpiresAt?: Date | null;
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
    hasToken: row.platform === "YOUTUBE" ? Boolean(row.oauthRefreshToken)
      : row.platform === "LINKEDIN" ? Boolean(row.accessToken && row.oauthAccessExpiresAt && row.oauthAccessExpiresAt.getTime() > Date.now())
      : Boolean(row.accessToken),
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
  if (input.platform === "YOUTUBE" || input.platform === "LINKEDIN") {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Authorize this account through the provider's connection button.");
  }
  if (!isSupportedPlatform(input.platform)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Unsupported social platform.");
  }
  const handle = normalizeHandle(input.handle);
  if (!handle) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "A handle is required.");
  }
  const token = input.accessToken ? encryptToken(input.accessToken) : undefined;

  const row = await prisma.$transaction(async tx => {
    const native = input.platform === "INSTAGRAM" || input.platform === "FACEBOOK" ? input.platform : null;
    if (native) await lockPlanConnectionTenant(tx, tenantId);
    const existing = await tx.socialAccount.findFirst({ where: { tenantId, platform: input.platform as never, handle } });
    if (native) await assertNativeConnectionCapacity(tx, tenantId, native, { store: "SOCIAL", id: existing?.id, accountId: input.externalId ?? existing?.externalId });
    return existing
    ? await tx.socialAccount.update({
        where: { id: existing.id },
        data: {
          externalId: input.externalId ?? existing.externalId,
          ...(token !== undefined ? { accessToken: token } : {}),
          status: "CONNECTED" as never,
          connectedAt: new Date(),
        },
      })
    : await tx.socialAccount.create({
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
  const row = await prisma.$transaction(async tx => {
    const native = existing.platform === "INSTAGRAM" || existing.platform === "FACEBOOK" ? existing.platform : null;
    if (status === "CONNECTED" && native) {
      await lockPlanConnectionTenant(tx, tenantId);
      const current = await tx.socialAccount.findFirst({ where: { id, tenantId } });
      if (!current) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Social account not found.");
      await assertNativeConnectionCapacity(tx, tenantId, native, { store: "SOCIAL", id, accountId: current.externalId });
    }
    return tx.socialAccount.update({ where: { id, tenantId }, data: { status: status as never } });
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
  title?: string | null;
  format?: SocialPostFormat;
  youtubeOptions?: z.infer<typeof youtubeOptionsSchema> | null;
  locationId?: string | null;
  mediaUrls?: string[];
  targetAccountIds?: string[];
  scheduledAt?: string | null;
}

export type PostInput = Partial<CreatePostInput> & { expectedUpdatedAt?: string };

function assertVideoPost(format: SocialPostFormat, mediaUrls: string[], scheduledAt: Date | null, targetCount: number) {
  if (format !== "VIDEO") return;
  if (mediaUrls.length > 1 || mediaUrls.some(url => !isSocialMp4Url(url))) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose one MP4 video with a public HTTPS link.");
  }
  if (scheduledAt && (!mediaUrls.length || !targetCount)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Attach an MP4 video and select a publishing account before scheduling.");
  }
}

async function assertPostMedia(tenantId: string, input: {
  format: SocialPostFormat; title: string | null; caption: string; mediaUrls: string[]; scheduledAt: Date | null;
  targetAccountIds: string[]; youtubeOptions: unknown; locationId?: string | null;
}, checkOwnership: boolean) {
  const targets = input.targetAccountIds.length ? await prisma.socialAccount.findMany({
    where: { tenantId, id: { in: input.targetAccountIds } }, select: { id: true, platform: true, status: true, oauthAccessExpiresAt: true },
  }) : [];
  if (checkOwnership && targets.length !== new Set(input.targetAccountIds).size) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "One or more target accounts are invalid.");
  }
  const linkedIn = targets.find(target => target.platform === "LINKEDIN");
  if (linkedIn && input.targetAccountIds.length !== 1) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Publish separately to one LinkedIn profile.");
  }
  if (linkedIn && input.scheduledAt && (linkedIn.status !== "CONNECTED" || !linkedIn.oauthAccessExpiresAt || linkedIn.oauthAccessExpiresAt <= input.scheduledAt)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Reconnect LinkedIn or choose a date before the current authorization expires.");
  }
  if (linkedIn) {
    if (input.youtubeOptions) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "YouTube settings are not available on LinkedIn posts.");
    validateLinkedInPost({ tenantId, ...input }, Boolean(input.scheduledAt));
    return;
  }
  const youtube = targets.find(target => target.platform === "YOUTUBE");
  if (!youtube && !input.youtubeOptions) {
    assertVideoPost(input.format, input.mediaUrls, input.scheduledAt, input.targetAccountIds.length);
    return;
  }
  if (!youtube || !input.youtubeOptions || input.format !== "VIDEO" || input.targetAccountIds.length !== 1) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose one YouTube channel and enter its video settings.");
  }
  const account = await prisma.socialAccount.findFirst({
    where: { tenantId, id: input.targetAccountIds[0], platform: "YOUTUBE", status: "CONNECTED", oauthRefreshToken: { not: null } },
    select: { id: true },
  });
  if (!account) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Connect the YouTube channel before saving this post.");
  if (input.scheduledAt || input.mediaUrls.length) validateYouTubePost({ tenantId, ...input });
}

function editablePost(row: { status: string; results: unknown }) {
  return (row.status === "DRAFT" || row.status === "SCHEDULED") &&
    (row.results == null || Array.isArray(row.results) && row.results.length === 0);
}

function listMetadata(row: { format: string; mediaUrls: string[]; results: unknown; status: string; updatedAt: Date }) {
  return {
    updatedAt: row.updatedAt.toISOString(), editable: editablePost(row),
    mediaPreviewUrl: row.format !== "VIDEO" && /^(?:https?:\/\/|nexaflow-social:\/\/)/.test(row.mediaUrls[0] ?? "") ? row.mediaUrls[0] : null,
    publishingUncertain: row.results != null && (!Array.isArray(row.results) || row.results.some(result => {
      if (!result || typeof result !== "object") return true;
      if ("ok" in result && result.ok === true && "providerPostId" in result && typeof result.providerPostId === "string" && result.providerPostId.trim()) return false;
      return !("outcomeUncertain" in result && result.outcomeUncertain === false);
    })),
  };
}

type SocialPostListItem = PostSummary & ReturnType<typeof listMetadata> & { targets: Array<{ id: string; platform: string }> };

export async function listPosts(tenantId: string): Promise<SocialPostListItem[]> {
  const rows = await prisma.socialPost.findMany({
    where: { tenantId },
    orderBy: { createdAt: "desc" },
  });
  const accountIds = [...new Set(rows.flatMap(row => row.targetAccountIds))];
  const accounts = accountIds.length ? await prisma.socialAccount.findMany({
    where: { tenantId, id: { in: accountIds } },
    select: { id: true, platform: true },
  }) : [];
  const accountsById = new Map(accounts.map(account => [account.id, account]));
  return rows.map(row => ({
    ...summarizePost(row as PostRow),
    ...listMetadata(row),
    targets: row.targetAccountIds.flatMap(id => {
      const account = accountsById.get(id);
      return account ? [account] : [];
    }),
  }));
}

export async function createPost(tenantId: string, input: CreatePostInput): Promise<PostSummary> {
  const targetAccountIds = input.targetAccountIds ?? [];
  const scheduledAt = input.scheduledAt ? new Date(input.scheduledAt) : null;
  if (input.scheduledAt && (!Number.isFinite(scheduledAt?.getTime()) || scheduledAt!.getTime() <= Date.now())) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose a future time for the scheduled post.");
  }
  const format = input.format ?? "FEED";
  const mediaUrls = input.mediaUrls ?? [];
  const title = input.title?.trim() || null;
  await assertPostMedia(tenantId, { caption: input.caption, title, format, mediaUrls, scheduledAt, targetAccountIds,
    youtubeOptions: input.youtubeOptions, locationId: input.locationId }, true);
  const row = await prisma.socialPost.create({
    data: {
      tenantId,
      caption: input.caption.trim(),
      title,
      format,
      ...(input.youtubeOptions && { youtubeOptions: input.youtubeOptions }),
      locationId: format === "FEED" ? input.locationId ?? null : null,
      mediaUrls,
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

/** Complete saved content for preview/edit, with no account credentials. */
export async function getPost(tenantId: string, id: string) {
  const row = await findScopedPost(tenantId, id);
  const targets = row.targetAccountIds.length ? await prisma.socialAccount.findMany({
    where: { tenantId, id: { in: row.targetAccountIds } },
    select: { id: true, platform: true, handle: true, status: true },
  }) : [];
  return { ...summarizePost(row as PostRow), ...listMetadata(row), caption: row.caption,
    mediaUrls: row.mediaUrls, targetAccountIds: row.targetAccountIds,
    youtubeOptions: row.youtubeOptions, targets,
    commentTargets: Array.isArray(row.results) ? row.results.flatMap(result => {
      if (!result || typeof result !== "object" || !("accountId" in result) || !("ok" in result) || !("providerPostId" in result) || result.ok !== true ||
        typeof result.providerPostId !== "string" || !/^[0-9_]{1,200}$/.test(result.providerPostId)) return [];
      const target = targets.find(account => account.id === result.accountId);
      return target && (target.platform === "FACEBOOK" || target.platform === "INSTAGRAM")
        ? [{ platform: target.platform, providerPostId: result.providerPostId }] : [];
    }) : [],
  };
}

/** A clone is always an unscheduled draft; no provider receipt crosses over. */
export async function clonePost(tenantId: string, id: string) {
  const source = await findScopedPost(tenantId, id);
  const targets = source.targetAccountIds.length ? await prisma.socialAccount.findMany({
    where: { tenantId, id: { in: source.targetAccountIds } }, select: { id: true },
  }) : [];
  const row = await prisma.socialPost.create({ data: {
    tenantId, caption: source.caption, title: source.title, format: source.format,
    locationId: source.locationId, mediaUrls: source.mediaUrls,
    targetAccountIds: targets.map(target => target.id),
    ...(source.youtubeOptions != null && { youtubeOptions: source.youtubeOptions }),
    scheduledAt: null, status: "DRAFT", results: Prisma.DbNull,
  } });
  return getPost(tenantId, row.id);
}

export async function updatePost(
  tenantId: string,
  id: string,
  input: PostInput,
): Promise<PostSummary> {
  const existing = await findScopedPost(tenantId, id);
  if (!editablePost(existing)) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "Only unattempted drafts and scheduled posts can be edited. Clone this post into a new draft instead.");
  }
  if (input.expectedUpdatedAt && new Date(input.expectedUpdatedAt).getTime() !== existing.updatedAt.getTime()) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "The post changed. Reopen it before editing; your unsaved changes are kept.");
  }
  const data: Record<string, unknown> = {};
  const format = input.format ?? existing.format ?? "FEED";
  const scheduledAt = input.scheduledAt === undefined ? existing.scheduledAt
    : input.scheduledAt ? new Date(input.scheduledAt) : null;
  if (input.scheduledAt && (!Number.isFinite(scheduledAt?.getTime()) || scheduledAt!.getTime() <= Date.now())) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose a future time for the scheduled post.");
  }
  await assertPostMedia(tenantId, {
    format, scheduledAt, mediaUrls: input.mediaUrls ?? existing.mediaUrls, title: input.title === undefined ? existing.title : input.title,
    caption: input.caption ?? existing.caption, targetAccountIds: input.targetAccountIds ?? existing.targetAccountIds,
    youtubeOptions: input.youtubeOptions === undefined ? existing.youtubeOptions : input.youtubeOptions,
    locationId: input.locationId === undefined ? existing.locationId : input.locationId,
  }, input.targetAccountIds !== undefined);
  if (input.caption !== undefined) data.caption = input.caption.trim();
  if (input.title !== undefined) data.title = input.title?.trim() || null;
  if (input.format !== undefined) data.format = input.format;
  if (input.youtubeOptions !== undefined) data.youtubeOptions = input.youtubeOptions ?? Prisma.DbNull;
  if (format === "VIDEO") data.locationId = null;
  else if (input.locationId !== undefined) data.locationId = input.locationId;
  if (input.mediaUrls !== undefined) data.mediaUrls = input.mediaUrls;
  if (input.targetAccountIds !== undefined) {
    data.targetAccountIds = input.targetAccountIds;
  }
  if (input.scheduledAt !== undefined) {
    data.scheduledAt = scheduledAt;
    data.status = resolveInitialStatus(scheduledAt) as never;
  }
  data.updatedAt = new Date(Math.max(Date.now(), existing.updatedAt.getTime() + 1));
  const changed = await prisma.socialPost.updateMany({ where: { id, tenantId, status: existing.status, updatedAt: existing.updatedAt }, data });
  if (changed.count !== 1) throw new ApiError(ErrorCodes.CONFLICT, 409, "The post changed. Refresh before editing it.");
  const row = await findScopedPost(tenantId, id);
  return summarizePost(row as PostRow);
}

export async function deletePost(tenantId: string, id: string): Promise<void> {
  const existing = await findScopedPost(tenantId, id);
  if (existing.status === "PUBLISHING" || existing.status === "PROCESSING") throw new ApiError(ErrorCodes.CONFLICT, 409, "A publishing post cannot be deleted while confirmation is pending.");
  const removed = await prisma.socialPost.deleteMany({ where: { id, tenantId, status: existing.status, updatedAt: existing.updatedAt } });
  if (removed.count !== 1) throw new ApiError(ErrorCodes.CONFLICT, 409, "The post changed. Refresh before deleting it.");
}
