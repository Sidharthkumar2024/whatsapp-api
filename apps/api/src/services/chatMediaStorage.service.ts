import { createHash, randomUUID } from "node:crypto";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { storeMedia, type StoredMedia } from "../lib/mediaStorage";
import { deletePublicObject, putPublicObject } from "../lib/publicObjectStorage";
import { decryptToken, encryptToken } from "../lib/tokenCrypto";
import { rowToUsableConfig } from "./objectStorageConfig.service";

// Keep the chat provider selection and Cloudinary credentials separate from the shared S3/R2 bucket.
const CONFIG_ID = "chat-upload-provider";
type Provider = "LOCAL" | "S3" | "R2" | "CLOUDINARY";

function providerOf(value?: string | null): Provider {
  return value === "S3" || value === "R2" || value === "CLOUDINARY" ? value : "LOCAL";
}

async function readProvider() {
  return prisma.objectStorageConfig.findUnique({ where: { id: CONFIG_ID } });
}

function safeProvider(row: Awaited<ReturnType<typeof readProvider>>) {
  return {
    provider: providerOf(row?.region),
    cloudName: row?.bucket ?? "",
    cloudinaryApiKey: row?.accessKeyId ?? "",
    hasCloudinarySecret: Boolean(row?.secretAccessKeyCipher),
  };
}

export async function getChatMediaProvider() {
  return safeProvider(await readProvider());
}

async function objectConfigFor(provider: "S3" | "R2") {
  const row = await prisma.objectStorageConfig.findUnique({ where: { id: "default" } });
  const config = row && rowToUsableConfig(row, decryptToken);
  const endpoint = config?.endpoint ? new URL(config.endpoint) : null;
  const validR2 = endpoint?.protocol === "https:" &&
    /^[a-z0-9-]+\.r2\.cloudflarestorage\.com$/.test(endpoint.hostname) &&
    endpoint.pathname === "/" && !endpoint.port && !endpoint.username && !endpoint.password &&
    !endpoint.search && !endpoint.hash;
  if (!config || (provider === "S3" ? endpoint !== null : !validR2)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `Save and enable valid ${provider === "R2" ? "Cloudflare R2" : "Amazon S3"} bucket settings first.`);
  }
  return config;
}

export async function saveChatMediaProvider(input: {
  provider: Provider;
  cloudName?: string;
  cloudinaryApiKey?: string;
  cloudinaryApiSecret?: string;
}, updatedByUserId: string) {
  if (input.provider === "S3" || input.provider === "R2") await objectConfigFor(input.provider);
  const current = await readProvider();
  const cloudName = input.cloudName ?? current?.bucket ?? "";
  const accessKeyId = input.cloudinaryApiKey ?? current?.accessKeyId ?? "";
  const secret = input.cloudinaryApiSecret;
  if (input.provider === "CLOUDINARY" && (!/^[a-zA-Z0-9_-]+$/.test(cloudName) || !accessKeyId || !(secret || current?.secretAccessKeyCipher))) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Cloudinary requires a cloud name, API key and API secret.");
  }
  if (input.provider === "CLOUDINARY" && current && (cloudName !== current.bucket || accessKeyId !== current.accessKeyId) && !secret) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Enter the API secret for the new Cloudinary credentials.");
  }
  const data = {
    region: input.provider, bucket: cloudName, accessKeyId, updatedByUserId,
    ...(secret && { secretAccessKeyCipher: encryptToken(secret) }),
  };
  return safeProvider(await prisma.objectStorageConfig.upsert({ where: { id: CONFIG_ID }, create: { id: CONFIG_ID, ...data }, update: data }));
}

async function uploadCloudinary(config: { bucket: string; accessKeyId: string; secretAccessKeyCipher: string | null }, input: {
  key: string; fileName: string; buffer: Buffer; mimeType: string;
}) {
  if (!config.secretAccessKeyCipher) throw new Error("Cloudinary credentials are incomplete.");
  const resource = input.mimeType.startsWith("image/") ? "image" : /^(video|audio)\//.test(input.mimeType) ? "video" : "raw";
  const publicId = resource === "raw" ? input.key : input.key.replace(/\.[^.]+$/, "");
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const signature = createHash("sha256").update(`overwrite=false&public_id=${publicId}&timestamp=${timestamp}${decryptToken(config.secretAccessKeyCipher)}`).digest("hex");
  const form = new FormData();
  form.set("file", new Blob([new Uint8Array(input.buffer)], { type: input.mimeType }), input.fileName);
  form.set("public_id", publicId);
  form.set("timestamp", timestamp);
  form.set("overwrite", "false");
  form.set("api_key", config.accessKeyId);
  form.set("signature", signature);
  const response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(config.bucket)}/${resource}/upload`, {
    method: "POST", body: form, redirect: "error", signal: AbortSignal.timeout(30_000),
  });
  const result = await response.json().catch(() => null) as { secure_url?: unknown } | null;
  const url = typeof result?.secure_url === "string" ? new URL(result.secure_url) : null;
  if (!response.ok || !url || url.protocol !== "https:" || url.hostname !== "res.cloudinary.com") throw new Error("Cloudinary did not return a valid delivery URL.");
  return url.href;
}

export async function storeChatUpload(input: { tenantId: string; ext: string; buffer: Buffer; mimeType: string }): Promise<StoredMedia> {
  const row = await readProvider();
  const provider = providerOf(row?.region);
  if (!row || provider === "LOCAL") return storeMedia(input);
  const id = randomUUID();
  const fileName = `${id}.${input.ext}`;
  const key = `whatsapp-media/${input.tenantId}/${fileName}`;
  try {
    const url = provider === "CLOUDINARY"
      ? await uploadCloudinary(row, { ...input, fileName, key })
      : await putPublicObject({ key, body: input.buffer, contentType: input.mimeType }, { config: await objectConfigFor(provider) });
    return { id, fileName, url, sizeBytes: input.buffer.length };
  } catch {
    throw new ApiError(ErrorCodes.INTERNAL_SERVER_ERROR, 502, "The configured media provider could not store this file. Check the media storage settings and try again.");
  }
}

/** Delete an upload kept in the bucket or Cloudinary. The address must be this workspace's own. */
export async function removeRemoteUpload(tenantId: string, url: string, mimeType: string): Promise<void> {
  const folder = `whatsapp-media/${tenantId}/`;
  const target = new URL(url);
  const at = target.pathname.indexOf(`/${folder}`);
  const key = at < 0 ? "" : target.pathname.slice(at + 1);
  if (!/^[a-f0-9-]{36}\.[a-z0-9]{1,8}$/i.test(key.slice(folder.length))) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "This file is kept outside our storage and can't be deleted here.");
  }
  try {
    if (target.hostname === "res.cloudinary.com") {
      const row = await readProvider();
      if (!row?.secretAccessKeyCipher || target.pathname.split("/")[1] !== row.bucket) throw new Error("Cloudinary account changed.");
      const resource = mimeType.startsWith("image/") ? "image" : /^(video|audio)\//.test(mimeType) ? "video" : "raw";
      const publicId = resource === "raw" ? key : key.replace(/\.[^.]+$/, "");
      const timestamp = Math.floor(Date.now() / 1000).toString();
      const signature = createHash("sha256").update(`invalidate=true&public_id=${publicId}&timestamp=${timestamp}${decryptToken(row.secretAccessKeyCipher)}`).digest("hex");
      const response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(row.bucket)}/${resource}/destroy`, {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(30_000),
        body: new URLSearchParams({ public_id: publicId, invalidate: "true", timestamp, api_key: row.accessKeyId, signature }),
      });
      const result = await response.json().catch(() => null) as { result?: unknown } | null;
      if (!response.ok || !["ok", "not found"].includes(String(result?.result))) throw new Error("Cloudinary refused.");
      return;
    }
    const row = await prisma.objectStorageConfig.findUnique({ where: { id: "default" } });
    const config = row && rowToUsableConfig(row, decryptToken);
    if (!config || url !== `${config.publicBaseUrl}/${key}`) throw new Error("Bucket changed.");
    await deletePublicObject(key, config);
  } catch {
    throw new ApiError(ErrorCodes.INTERNAL_SERVER_ERROR, 502, "The storage provider did not delete this file, so it is still there. Check the media storage settings and try again.");
  }
}
