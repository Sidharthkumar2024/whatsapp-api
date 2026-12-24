import { createHash, randomUUID } from "node:crypto";
import sharp from "sharp";
import { prisma, SecretScope, AiProviderKey, AiProviderStatus, SecretStatus } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { getRedis } from "../lib/redis";
import { resolveSecretValue } from "./secretVault.service";
import { logKeyEvent } from "./aiProviderKeyLog.service";
import { storeChatUpload } from "./chatMediaStorage.service";

// Explicit customer-key image edits; never use the platform AI fallback chain.
// https://developers.openai.com/api/reference/typescript/resources/images/methods/edit
export const AD_CREATIVE_MODEL = "gpt-image-1.5";
export const AD_CREATIVE_MAX_BYTES = 5 * 1024 * 1024;
export const AD_CREATIVE_FORMATS = {
  FEED: { width: 1440, height: 1800, providerSize: "1024x1536" },
  STORY: { width: 1440, height: 2560, providerSize: "1024x1536" },
  SQUARE: { width: 1080, height: 1080, providerSize: "1024x1024" },
} as const;
export type AdCreativeFormat = keyof typeof AD_CREATIVE_FORMATS;
const ENDPOINT = "https://api.openai.com/v1/images/edits";
const GENERATE_ENDPOINT = "https://api.openai.com/v1/images/generations";
const RESPONSE_LIMIT = 16 * 1024 * 1024;
const NO_KEY = "Connect and successfully test your own OpenAI API key in Integrations → AI providers. This feature never uses a platform-paid key.";

async function verifiedConnection(tenantId: string) {
  const configs = await prisma.aiProviderConfig.findMany({
    where: { scope: SecretScope.CUSTOMER, tenantId, provider: AiProviderKey.OPENAI, status: AiProviderStatus.ACTIVE, secretId: { not: null }, kind: { in: ["TEXT", "IMAGE"] } },
    orderBy: [{ isDefault: "desc" }, { priority: "asc" }, { createdAt: "asc" }], take: 20,
  });
  for (const config of configs) {
    if (config.scope !== SecretScope.CUSTOMER || config.tenantId !== tenantId || config.provider !== AiProviderKey.OPENAI || config.status !== AiProviderStatus.ACTIVE) continue;
    // Custom/proxy endpoints are not an OpenAI-key verification boundary.
    const base = config.baseUrl?.trim().replace(/\/+$/, "");
    if (base && base !== "https://api.openai.com/v1") continue;
    const secret = await prisma.secretVaultEntry.findFirst({
      where: { id: config.secretId!, scope: SecretScope.CUSTOMER, tenantId, status: SecretStatus.ACTIVE },
      select: { id: true, updatedAt: true },
    });
    if (!secret) continue;
    const test = await prisma.aiProviderKeyEvent.findFirst({
      where: { configId: config.id, scope: SecretScope.CUSTOMER, tenantId, provider: AiProviderKey.OPENAI, action: "test" },
      orderBy: { createdAt: "desc" }, select: { ok: true, createdAt: true },
    });
    if (!test?.ok || test.createdAt < config.updatedAt || test.createdAt < secret.updatedAt) continue;
    return { ...config, verifiedSecretUpdatedAt: secret.updatedAt };
  }
  return null;
}

export async function getAdCreativeCapabilities(tenantId: string) {
  const connection = await verifiedConnection(tenantId);
  return {
    available: Boolean(connection), model: AD_CREATIVE_MODEL,
    reason: connection ? "Uses your tested OpenAI connection. Image-model access and provider billing are checked when you generate." : NO_KEY,
  };
}

async function readableImage(bytes: Buffer, mimeType: string): Promise<Buffer> {
  if (!["image/jpeg", "image/png"].includes(mimeType) || !bytes.length || bytes.length > AD_CREATIVE_MAX_BYTES) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose a JPEG or PNG image up to 5 MB.");
  }
  try {
    const image = sharp(bytes, { limitInputPixels: 16e6, failOn: "error" });
    const metadata = await image.metadata();
    if (metadata.format !== (mimeType === "image/jpeg" ? "jpeg" : "png") || (metadata.pages ?? 1) !== 1) throw new Error("Invalid image");
    return await image.rotate().resize(2048, 2048, { fit: "inside", withoutEnlargement: true }).png().toBuffer();
  } catch {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose a readable, non-animated JPEG or PNG with at most 16 megapixels.");
  }
}

async function readBoundedJson(response: Response): Promise<unknown> {
  if (Number(response.headers.get("content-length")) > RESPONSE_LIMIT || !response.body) throw new Error("Image response too large or empty");
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > RESPONSE_LIMIT) throw new Error("Image response too large");
      parts.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally { reader.releaseLock(); }
  return JSON.parse(Buffer.concat(parts).toString("utf8"));
}

export async function generateAdCreativeVariants(input: {
  tenantId: string; userId: string; image?: Buffer; mimeType?: string; format: AdCreativeFormat; brief: string;
}) {
  const preset = AD_CREATIVE_FORMATS[input.format];
  if (!preset || input.brief.trim().length < 5 || input.brief.trim().length > 1200) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose an image format and enter a brief between 5 and 1200 characters.");
  // Without a source picture a new image is drawn from the brief alone.
  const image = input.image ? await readableImage(input.image, input.mimeType ?? "") : null;
  const config = await verifiedConnection(input.tenantId);
  if (!config) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, NO_KEY);
  const ctx = { scope: SecretScope.CUSTOMER, tenantId: input.tenantId };
  const apiKey = await resolveSecretValue(ctx, config.secretId);
  if (!apiKey?.trim()) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, NO_KEY);
  const unchangedSecret = await prisma.secretVaultEntry.findFirst({
    where: { id: config.secretId!, scope: SecretScope.CUSTOMER, tenantId: input.tenantId, status: SecretStatus.ACTIVE, updatedAt: config.verifiedSecretUpdatedAt }, select: { id: true },
  });
  if (!unchangedSecret) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, NO_KEY);

  // Fail closed if concurrency control is unavailable: these calls spend the
  // customer's own provider balance. No automatic retries after uncertainty.
  let redis: Awaited<ReturnType<typeof getRedis>>;
  const lock = `ad-creative:{${input.tenantId}}:lock`, claim = randomUUID();
  try {
    redis = await getRedis();
    const acquired = await redis.set(lock, claim, { NX: true, EX: 300 });
    if (!acquired) throw new ApiError(ErrorCodes.BAD_REQUEST, 409, "Image generation is already running for this workspace. Wait for its result before trying again.");
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(ErrorCodes.INTERNAL_SERVER_ERROR, 503, "Image generation is temporarily unavailable. Try again later.");
  }
  try {
    const common = {
      model: AD_CREATIVE_MODEL, n: image ? 2 : 1, size: preset.providerSize, quality: "medium", output_format: "jpeg", output_compression: 85, background: "opaque",
      user: createHash("sha256").update(`${input.tenantId}:${input.userId}`).digest("hex"),
      prompt: image
        ? `Create polished advertising creative variants from this supplied image. Preserve the identity and truthful details of the featured product or subject. Follow this brief: ${input.brief.trim()}\nCompose for ${input.format.toLowerCase()} placement (${preset.width}:${preset.height}), keeping essential content away from the edges. Do not invent product claims, prices, contact details or logos absent from the source or brief.`
        : `Create one polished image for a business to use in its WhatsApp marketing. Follow this brief: ${input.brief.trim()}\nKeep essential content away from the edges. Do not add prices, claims, contact details, logos or real people the brief does not ask for.`,
    };
    let body: FormData | string;
    if (image) {
      body = new FormData();
      for (const [key, value] of Object.entries(common)) body.set(key, String(value));
      body.set("image", new Blob([new Uint8Array(image)], { type: "image/png" }), "source.png");
      body.set("input_fidelity", "high");
    } else body = JSON.stringify(common);
    const response = await fetch(image ? ENDPOINT : GENERATE_ENDPOINT, { method: "POST", headers: { Authorization: `Bearer ${apiKey}`, ...(image ? {} : { "Content-Type": "application/json" }) }, body, redirect: "error", signal: AbortSignal.timeout(120_000) });
    if (!response.ok) {
      await response.body?.cancel();
      const message = response.status === 401 || response.status === 403 ? "OpenAI did not authorize image creation. Check your connected key and image-model access." : response.status === 429 ? "OpenAI could not accept this request. Check your provider billing and limits before trying again." : "OpenAI could not complete the image. Check your provider account before trying again.";
      throw new ApiError(ErrorCodes.BAD_REQUEST, 502, message);
    }
    const json = await readBoundedJson(response) as { data?: Array<{ b64_json?: unknown }>; usage?: { input_tokens?: unknown; output_tokens?: unknown } };
    if (!Array.isArray(json.data) || !json.data.length || json.data.length > 2) throw new Error("Unexpected image count");
    const buffers: Buffer[] = [];
    for (const item of json.data) {
      if (typeof item.b64_json !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(item.b64_json) || item.b64_json.length > Math.ceil(AD_CREATIVE_MAX_BYTES / 3) * 4) throw new Error("Invalid image output");
      const bytes = Buffer.from(item.b64_json, "base64");
      const output = sharp(bytes, { limitInputPixels: 16e6, failOn: "error" });
      const metadata = await output.metadata();
      if (!["png", "jpeg"].includes(metadata.format ?? "") || (metadata.pages ?? 1) !== 1) throw new Error("Invalid image output");
      const normalized = await output.rotate().resize(preset.width, preset.height, { fit: "contain", background: "#ffffff" }).flatten({ background: "#ffffff" }).jpeg({ quality: 88 }).toBuffer();
      if (normalized.length > AD_CREATIVE_MAX_BYTES) throw new Error("Image output too large");
      buffers.push(normalized);
    }
    const variants = [];
    for (const buffer of buffers) {
      const stored = await storeChatUpload({ tenantId: input.tenantId, ext: "jpg", buffer, mimeType: "image/jpeg" });
      variants.push({ id: stored.id, url: stored.url, mimeType: "image/jpeg" as const, width: preset.width, height: preset.height, sizeBytes: stored.sizeBytes });
    }
    const tokens = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
    await logKeyEvent({ ctx, config, action: "call", ok: true, model: AD_CREATIVE_MODEL, feature: "ad_creative_variants", inputTokens: tokens(json.usage?.input_tokens), outputTokens: tokens(json.usage?.output_tokens), userId: input.userId, detail: `${variants.length} image variants; ${input.format}; customer key` });
    return { model: AD_CREATIVE_MODEL, format: input.format, variants };
  } catch (error) {
    await logKeyEvent({ ctx, config, action: "call", ok: false, model: AD_CREATIVE_MODEL, feature: "ad_creative_variants", userId: input.userId, detail: "Image edit failed; no automatic retry", apiKey });
    if (error instanceof ApiError) throw error;
    throw new ApiError(ErrorCodes.INTERNAL_SERVER_ERROR, 502, "Image generation could not complete. A provider charge may have occurred; check your OpenAI account before retrying.");
  } finally {
    try {
      await redis.eval("if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end", { keys: [lock], arguments: [claim] });
    } catch { /* The lock expires; do not retry a billed request. */ }
  }
}
