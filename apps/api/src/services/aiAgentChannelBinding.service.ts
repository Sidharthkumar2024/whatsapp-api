import { createHash } from "node:crypto";
import { prisma, Prisma, type ConversationChannel } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { getTenantFeatures } from "./features.service";
import { telegramEditorAccess, assertTelegramEditorCurrent, assertTelegramEditorMutation } from "./telegramNativeAccess.service";
import { auditTelegram } from "./telegramAudit.service";
import type { TelegramScope } from "./telegramAccess.service";
import { CHANNEL_FEATURE_KEYS } from "./channelAvailability.service";

export const NATIVE_AI_CHANNELS = ["INSTAGRAM", "FACEBOOK", "WEBCHAT", "TELEGRAM"] as const;
export type NativeAiChannel = typeof NATIVE_AI_CHANNELS[number];
export type NativeBindingInput = { channel: NativeAiChannel; accountId: string; enabled: boolean };
type AccountDb = Pick<Prisma.TransactionClient, "instagramAccount" | "socialAccount" | "tenant"> & Partial<Pick<Prisma.TransactionClient, "telegramBotConnection">>;

export function nativeAccountFingerprint(channel: NativeAiChannel, accountId: string, credential: string): string {
  return createHash("sha256").update(JSON.stringify([channel, accountId, credential])).digest("hex");
}

/** Connection ownership is checked globally as well: duplicated provider ids fail closed. */
export async function getNativeAccountFingerprint(tenantId: string, channel: NativeAiChannel, accountId: string, db: AccountDb = prisma): Promise<string | null> {
  if (channel === "WEBCHAT") return accountId === tenantId ? nativeAccountFingerprint(channel, accountId, tenantId) : null;
  if (channel === "TELEGRAM") {
    const bot = await db.telegramBotConnection?.findFirst({ where: { id: accountId, tenantId, status: "ACTIVE" }, select: { botId: true, credentialRevision: true, encryptedToken: true, webhookEpoch: true } });
    return bot ? nativeAccountFingerprint(channel, accountId, JSON.stringify([bot.botId, bot.credentialRevision, bot.encryptedToken, bot.webhookEpoch])) : null;
  }
  const accounts = channel === "INSTAGRAM"
    ? await db.instagramAccount.findMany({ where: { igUserId: accountId, connected: true }, select: { tenantId: true, accessToken: true }, take: 2 })
    : await db.socialAccount.findMany({ where: { externalId: accountId, platform: "FACEBOOK", status: "CONNECTED" }, select: { tenantId: true, accessToken: true }, take: 2 });
  if (accounts.length !== 1 || accounts[0].tenantId !== tenantId || !accounts[0].accessToken) return null;
  return nativeAccountFingerprint(channel, accountId, accounts[0].accessToken);
}

export async function nativeAiAccess(tenantId: string, channel: NativeAiChannel, feature: "aiAgents" | "flows" = "aiAgents"): Promise<boolean> {
  const active = await prisma.tenant.findFirst({
    where: { id: tenantId, status: "ACTIVE", OR: [{ parentTenantId: null }, { parentTenant: { status: "ACTIVE" } }] },
    select: { id: true },
  });
  if (!active) return false;
  const flags = await getTenantFeatures(tenantId);
  return flags[feature] === true && flags[CHANNEL_FEATURE_KEYS[channel]] === true;
}

export async function listNativeChannelOptions(tenantId: string, feature: "aiAgents" | "flows" = "aiAgents", editorScope?: TelegramScope) {
  const telegramAccess = await telegramEditorAccess(editorScope, "reply");
  const [instagram, facebook, bindings, telegram] = await Promise.all([
    prisma.instagramAccount.findMany({ where: { tenantId, connected: true }, select: { igUserId: true, username: true } }),
    prisma.socialAccount.findMany({ where: { tenantId, platform: "FACEBOOK", status: "CONNECTED" }, select: { externalId: true, handle: true } }),
    prisma.aiAgentChannelBinding.findMany({ where: { tenantId }, select: { channel: true, accountId: true, agentId: true } }),
    (telegramAccess.allowed && await nativeAiAccess(tenantId, "TELEGRAM", feature)) ? prisma.telegramBotConnection.findMany({ where: { tenantId, status: "ACTIVE" }, select: { id: true, displayName: true } }) : Promise.resolve([]),
  ]);
  const candidates = [
    ...telegram.map(bot => ({ channel: "TELEGRAM" as const, accountId: bot.id, label: bot.displayName })),
    ...instagram.filter(a => a.igUserId).map(a => ({ channel: "INSTAGRAM" as const, accountId: a.igUserId!, label: a.username ? `@${a.username}` : "Instagram account" })),
    ...facebook.filter(a => a.externalId).map(a => ({ channel: "FACEBOOK" as const, accountId: a.externalId!, label: a.handle || "Facebook Page" })),
    { channel: "WEBCHAT" as const, accountId: tenantId, label: "Website live chat" },
  ];
  const access = Object.fromEntries(await Promise.all(NATIVE_AI_CHANNELS.map(async channel => [channel, await nativeAiAccess(tenantId, channel, feature)])));
  const options = await Promise.all(candidates.map(async option => ({
    ...option,
    available: Boolean(access[option.channel] && await getNativeAccountFingerprint(tenantId, option.channel, option.accountId)),
    boundAgentId: bindings.find(b => b.channel === option.channel && b.accountId === option.accountId)?.agentId ?? null,
  })));
  await assertTelegramEditorCurrent(telegramAccess);
  return { options };
}

const safeBinding = { id: true, channel: true, accountId: true, enabled: true } as const;
export async function listNativeChannelBindings(tenantId: string, agentId: string, editorScope?: TelegramScope) {
  const telegramAccess = await telegramEditorAccess(editorScope, "reply");
  await requireAgent(tenantId, agentId);
  const bindings = await prisma.aiAgentChannelBinding.findMany({ where: { tenantId, agentId, ...(!telegramAccess.allowed ? { channel: { not: "TELEGRAM" as const } } : {}) }, select: safeBinding, orderBy: [{ channel: "asc" }, { accountId: "asc" }] });
  await assertTelegramEditorCurrent(telegramAccess); return { bindings };
}

async function requireAgent(tenantId: string, agentId: string) {
  const agent = await prisma.aiAgent.findFirst({ where: { id: agentId, tenantId }, select: { id: true, status: true } });
  if (!agent) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "AI agent not found.");
  return agent;
}

/** Replace this agent's explicit set; never reassign another agent's account. */
export async function replaceNativeChannelBindings(tenantId: string, agentId: string, inputs: NativeBindingInput[], editorScope?: TelegramScope) {
  const telegramAccess = await telegramEditorAccess(editorScope, "reply");
  assertTelegramEditorMutation(telegramAccess, inputs);
  const agent = await requireAgent(tenantId, agentId);
  const keys = new Set(inputs.map(b => `${b.channel}:${b.accountId}`));
  if (keys.size !== inputs.length) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Each channel account may be listed once.");
  const saved = await prisma.aiAgentChannelBinding.findMany({ where: { tenantId, agentId }, select: safeBinding });
  for (const input of inputs) {
    const unchangedDisabled = !input.enabled && saved.some(b => b.channel === input.channel && b.accountId === input.accountId);
    if (unchangedDisabled) continue; // Disconnected saved bindings can be disabled/removed.
    if (!await nativeAiAccess(tenantId, input.channel) || !await getNativeAccountFingerprint(tenantId, input.channel, input.accountId)) {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Connect an available account in this workspace before binding it.");
    }
    if (input.enabled && agent.status !== "ACTIVE") throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Publish the agent before enabling native replies.");
  }
  try {
    await prisma.$transaction(async tx => {
      await assertTelegramEditorCurrent(telegramAccess, tx);
      // Serializes replacements for an agent, including concurrent removal/enable.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`ai-native-bindings:${tenantId}:${agentId}`}, 0))`;
      for (const input of inputs) {
        const owner = await tx.aiAgentChannelBinding.findUnique({ where: { tenantId_channel_accountId: { tenantId, channel: input.channel, accountId: input.accountId } }, select: { id: true, agentId: true } });
        if (owner && owner.agentId !== agentId) throw new ApiError(ErrorCodes.CONFLICT, 409, "This account is assigned to another AI agent. Remove that binding first.");
        if (input.enabled && (!await getNativeAccountFingerprint(tenantId, input.channel, input.accountId, tx) ||
          !await tx.aiAgent.findFirst({ where: { id: agentId, tenantId, status: "ACTIVE" }, select: { id: true } }))) {
          throw new ApiError(ErrorCodes.CONFLICT, 409, "The agent or connected account changed. Reload before saving.");
        }
        if (owner) await tx.aiAgentChannelBinding.update({ where: { id: owner.id, tenantId, agentId }, data: { enabled: input.enabled, updatedAt: new Date() } });
        else await tx.aiAgentChannelBinding.create({ data: { tenantId, agentId, ...input } });
      }
      await tx.aiAgentChannelBinding.deleteMany({ where: { tenantId, agentId, ...(!telegramAccess.allowed ? { channel: { not: "TELEGRAM" as const } } : {}), ...(inputs.length ? { NOT: { OR: inputs.map(({ channel, accountId }) => ({ channel, accountId })) } } : {}) } });
      await assertTelegramEditorCurrent(telegramAccess, tx);
      if (editorScope && telegramAccess.allowed && (inputs.some(input => input.channel === "TELEGRAM") || saved.some(binding => binding.channel === "TELEGRAM"))) await auditTelegram(tx, editorScope, "ai_reply_bindings_update", agentId);
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new ApiError(ErrorCodes.CONFLICT, 409, "This account was assigned elsewhere. Reload before saving.");
    throw error;
  }
  return listNativeChannelBindings(tenantId, agentId, editorScope);
}

export function isNativeAiChannel(channel: ConversationChannel): channel is NativeAiChannel {
  return NATIVE_AI_CHANNELS.includes(channel as NativeAiChannel);
}
