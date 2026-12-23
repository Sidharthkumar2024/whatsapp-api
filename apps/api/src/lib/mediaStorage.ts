// ============================================================================
// Media storage (chatbot-builder Image/Video/Document nodes).
//
// Disk-backed by default at MEDIA_STORAGE_DIR (same philosophy as
// invoiceStorage): the upload route validates against Meta's media policy
// (@nexaflow/shared) and writes here; the public serve route streams it back.
// Swapping to S3/R2 later is a backend-only change inside storeMedia/readMedia
// (set MEDIA_S3_BUCKET + add the client) — the public URL shape stays the same.
//
// Path layout: <root>/<tenantId>/<randomId>.<ext>
//  - tenant prefix limits blast radius; random id makes the public URL
//    unguessable (the file IS the link Meta would fetch).
// ============================================================================

import { promises as fs } from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const DEFAULT_DIR = "/tmp/nexaflow-media";
const SAFE = /^[A-Za-z0-9_.-]+$/;

export function mediaStorageDir(): string {
  const raw = process.env.MEDIA_STORAGE_DIR?.trim();
  return raw && raw.length > 0 ? raw : DEFAULT_DIR;
}

function assertSafe(value: string, label: string): void {
  if (!SAFE.test(value) || value.includes("..")) {
    throw new Error(`Invalid ${label} for media storage path.`);
  }
}

/** Pure: lowercase file extension from a name, defaulting to "bin". */
export function extFromName(fileName: string): string {
  const m = /\.([A-Za-z0-9]{1,8})$/.exec(fileName || "");
  return m ? m[1].toLowerCase() : "bin";
}

const CONTENT_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  mp4: "video/mp4",
  "3gp": "video/3gpp",
  aac: "audio/aac",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  ogg: "audio/ogg",
  amr: "audio/amr",
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  txt: "text/plain",
};

/** Pure: best-effort Content-Type for a stored file's extension. */
export function contentTypeForExt(ext: string): string {
  return CONTENT_TYPES[ext.toLowerCase()] ?? "application/octet-stream";
}

export function extForContentType(mimeType: string, fileName: string): string {
  const supplied = extFromName(fileName);
  if (CONTENT_TYPES[supplied] === mimeType) return supplied;
  return Object.keys(CONTENT_TYPES).find((ext) => CONTENT_TYPES[ext] === mimeType) ?? "bin";
}

export interface StoredMedia {
  id: string;
  fileName: string;
  url: string;
  sizeBytes: number;
}

export async function storeMedia(args: {
  tenantId: string;
  ext: string;
  buffer: Buffer;
  privateVideo?: boolean;
  privateSocial?: boolean;
}): Promise<StoredMedia> {
  assertSafe(args.tenantId, "tenantId");
  const ext = SAFE.test(args.ext) ? args.ext.toLowerCase() : "bin";
  const id = crypto.randomUUID();
  const fileName = `${id}.${ext}`;
  const root = mediaStorageDir();
  const dir = args.privateSocial ? path.join(root, ".private-social", args.tenantId)
    : args.privateVideo ? path.join(root, ".private-youtube", args.tenantId) : path.join(root, args.tenantId);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, fileName), args.buffer);
  return {
    id,
    fileName,
    url: args.privateSocial ? `nexaflow-social://${args.tenantId}/${fileName}`
      : args.privateVideo ? `nexaflow-youtube://${args.tenantId}/${fileName}` : `/api/v1/media/file/${args.tenantId}/${fileName}`,
    sizeBytes: args.buffer.length,
  };
}

export async function readMedia(args: { tenantId: string; fileName: string; maxBytes?: number; privateVideo?: boolean; privateSocial?: boolean }): Promise<Buffer> {
  assertSafe(args.tenantId, "tenantId");
  assertSafe(args.fileName, "fileName");
  const root = mediaStorageDir();
  const filePath = args.privateSocial ? path.join(root, ".private-social", args.tenantId, args.fileName)
    : args.privateVideo ? path.join(root, ".private-youtube", args.tenantId, args.fileName) : path.join(root, args.tenantId, args.fileName);
  if (args.maxBytes === undefined) return fs.readFile(filePath);
  const handle = await fs.open(filePath, "r");
  try {
    const buffer = Buffer.alloc(args.maxBytes + 1);
    let length = 0;
    while (length < buffer.length) {
      const { bytesRead } = await handle.read(buffer, length, buffer.length - length, length);
      if (!bytesRead) break;
      length += bytesRead;
    }
    if (length > args.maxBytes) throw new Error("Media exceeds the size limit.");
    return buffer.subarray(0, length);
  } finally {
    await handle.close();
  }
}
