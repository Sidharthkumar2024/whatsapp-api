// =====================================================================
// AI provider key activity log (ADR-078): when a key was added, changed,
// tested, used or failed. Never stores the key; failure text is scrubbed of
// the key and anything that looks like one. Best-effort writes: logging
// must never break the AI call or the settings change it describes.
// =====================================================================
import { prisma, type AiProviderKey } from "@nexaflow/db";
import type { SecretContext } from "./secretVault.service";

export type KeyEventAction = "created" | "updated" | "key_changed" | "deleted" | "test" | "call";

/** Pure: remove the key itself and key-shaped strings from a message. */
export function scrubDetail(detail: string | null | undefined, apiKey?: string | null): string | null {
  if (!detail) return null;
  let out = detail;
  if (apiKey && apiKey.length >= 6) out = out.split(apiKey).join("[key]");
  out = out
    .replace(/\b(sk|gsk|pk|rk|xai|or)-[A-Za-z0-9_-]{8,}/g, "[key]")
    .replace(/\bAIza[0-9A-Za-z_-]{20,}/g, "[key]")
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, "[key]")
    .replace(/(key=)[^&\s]+/gi, "$1[key]");
  return out.slice(0, 300);
}

export async function logKeyEvent(args: {
  ctx: SecretContext;
  config: { id: string; provider: AiProviderKey; label: string };
  action: KeyEventAction;
  ok?: boolean;
  model?: string | null;
  feature?: string | null;
  inputTokens?: number;
  outputTokens?: number;
  detail?: string | null;
  apiKey?: string | null;
  userId?: string | null;
}): Promise<void> {
  try {
    await prisma.aiProviderKeyEvent.create({
      data: {
        scope: args.ctx.scope,
        tenantId: args.ctx.tenantId,
        configId: args.config.id,
        provider: args.config.provider,
        label: args.config.label.slice(0, 120),
        action: args.action,
        ok: args.ok ?? true,
        model: args.model?.slice(0, 120) ?? null,
        feature: args.feature?.slice(0, 120) ?? null,
        inputTokens: args.inputTokens ?? null,
        outputTokens: args.outputTokens ?? null,
        detail: scrubDetail(args.detail, args.apiKey),
        userId: args.userId ?? null,
      },
    });
  } catch (err) {
    console.warn("[ai-key-log] write failed", err instanceof Error ? err.message : err);
  }
}

/** Recent events for the caller's scope, optionally for one provider config. */
export async function listKeyEvents(ctx: SecretContext, opts: { configId?: string; limit?: number } = {}) {
  return prisma.aiProviderKeyEvent.findMany({
    where: { scope: ctx.scope, tenantId: ctx.tenantId, ...(opts.configId ? { configId: opts.configId } : {}) },
    orderBy: { createdAt: "desc" },
    take: Math.min(Math.max(opts.limit ?? 100, 1), 500),
    select: {
      id: true, configId: true, provider: true, label: true, action: true, ok: true, model: true, feature: true,
      inputTokens: true, outputTokens: true, detail: true, userId: true, createdAt: true,
    },
  });
}
