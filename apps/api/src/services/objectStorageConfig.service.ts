import { prisma } from "@nexaflow/db";
import { encryptToken, decryptToken } from "../lib/tokenCrypto";
import {
  setPublicObjectStorageResolver,
  readPublicObjectStorageConfig,
  type PublicObjectStorageConfig,
} from "../lib/publicObjectStorage";

// =====================================================================
// SuperAdmin "Object Storage — S3/R2 Configuration". A single platform-level
// row holds the public-asset bucket used to host branded GMB post images. The
// secret access key is envelope-encrypted at rest and never returned raw. A
// sync in-memory cache lets the storage lib prefer these values (when enabled +
// complete) over environment variables — registered as the lib's resolver so
// every putPublicObject call picks up the DB config without importing prisma.
// =====================================================================

const CONFIG_ID = "default";

export interface ObjectStorageConfigInput {
  bucket?: string;
  region?: string;
  endpoint?: string | null;
  publicBaseUrl?: string;
  forcePathStyle?: boolean;
  accessKeyId?: string;
  /** Optional on update: when blank/omitted, the stored secret is preserved. */
  secretAccessKey?: string;
  enabled?: boolean;
}

export interface SafeObjectStorageConfig {
  bucket: string;
  region: string;
  endpoint: string | null;
  publicBaseUrl: string;
  forcePathStyle: boolean;
  accessKeyId: string;
  enabled: boolean;
  hasSecret: boolean;
  secretLast4: string | null;
  /** Whether the current row is complete enough to actually upload. */
  usable: boolean;
}

const last4 = (s: string) => (s.length >= 4 ? s.slice(-4) : s);

/** Pure: trim + default the editable (non-secret) fields. */
export function normalizeStorageConfigInput(input: ObjectStorageConfigInput): {
  bucket: string;
  region: string;
  endpoint: string | null;
  publicBaseUrl: string;
  forcePathStyle: boolean;
  accessKeyId: string;
  enabled: boolean;
} {
  const endpoint = (input.endpoint ?? "").trim();
  return {
    bucket: (input.bucket ?? "").trim(),
    region: (input.region ?? "").trim(),
    endpoint: endpoint || null,
    publicBaseUrl: (input.publicBaseUrl ?? "").trim().replace(/\/+$/, ""),
    forcePathStyle: Boolean(input.forcePathStyle),
    accessKeyId: (input.accessKeyId ?? "").trim(),
    enabled: Boolean(input.enabled),
  };
}

interface ConfigRow {
  bucket: string;
  region: string;
  endpoint: string | null;
  publicBaseUrl: string;
  forcePathStyle: boolean;
  accessKeyId: string;
  secretAccessKeyCipher: string | null;
  secretAccessKeyLast4: string | null;
  enabled: boolean;
}

/** Pure: validate the DB row into an uploadable config, or null when it's not
 *  complete/valid/enabled (so the caller falls back to env). Same public-URL
 *  rules as readPublicObjectStorageConfig — Google must be able to fetch it. */
export function rowToUsableConfig(
  row: ConfigRow,
  decrypt: (c: string) => string,
): PublicObjectStorageConfig | null {
  if (!row.enabled) return null;
  if (!row.bucket || !row.publicBaseUrl || !row.accessKeyId || !row.secretAccessKeyCipher) {
    return null;
  }
  let publicBaseUrl: URL;
  try {
    publicBaseUrl = new URL(row.publicBaseUrl);
  } catch {
    return null;
  }
  if (publicBaseUrl.protocol !== "https:") return null;
  if (publicBaseUrl.username || publicBaseUrl.password || publicBaseUrl.search || publicBaseUrl.hash) {
    return null;
  }
  if (row.endpoint) {
    try {
      const ep = new URL(row.endpoint);
      if (!["http:", "https:"].includes(ep.protocol)) return null;
    } catch {
      return null;
    }
  }
  let secretAccessKey: string;
  try {
    secretAccessKey = decrypt(row.secretAccessKeyCipher);
  } catch {
    return null;
  }
  if (!secretAccessKey) return null;
  return {
    bucket: row.bucket,
    region: row.region || (row.endpoint ? "auto" : "us-east-1"),
    endpoint: row.endpoint ?? undefined,
    publicBaseUrl: publicBaseUrl.toString().replace(/\/+$/, ""),
    forcePathStyle: row.forcePathStyle,
    credentials: { accessKeyId: row.accessKeyId, secretAccessKey },
  };
}

function toSafe(row: ConfigRow): SafeObjectStorageConfig {
  return {
    bucket: row.bucket,
    region: row.region,
    endpoint: row.endpoint,
    publicBaseUrl: row.publicBaseUrl,
    forcePathStyle: row.forcePathStyle,
    accessKeyId: row.accessKeyId,
    enabled: row.enabled,
    hasSecret: Boolean(row.secretAccessKeyCipher),
    secretLast4: row.secretAccessKeyLast4 ?? null,
    usable: rowToUsableConfig(row, decryptToken) !== null,
  };
}

const EMPTY_SAFE: SafeObjectStorageConfig = {
  bucket: "",
  region: "",
  endpoint: null,
  publicBaseUrl: "",
  forcePathStyle: false,
  accessKeyId: "",
  enabled: false,
  hasSecret: false,
  secretLast4: null,
  usable: false,
};

export async function getSafeObjectStorageConfig(): Promise<SafeObjectStorageConfig> {
  const row = await prisma.objectStorageConfig.findUnique({ where: { id: CONFIG_ID } });
  return row ? toSafe(row) : { ...EMPTY_SAFE };
}

export async function saveObjectStorageConfig(
  input: ObjectStorageConfigInput,
  updatedByUserId?: string,
): Promise<SafeObjectStorageConfig> {
  const base = normalizeStorageConfigInput(input);
  const secret = (input.secretAccessKey ?? "").trim();
  const secretFields = secret
    ? { secretAccessKeyCipher: encryptToken(secret), secretAccessKeyLast4: last4(secret) }
    : {}; // preserve existing secret when none supplied
  const row = await prisma.objectStorageConfig.upsert({
    where: { id: CONFIG_ID },
    create: { id: CONFIG_ID, ...base, ...secretFields, updatedByUserId: updatedByUserId ?? null },
    update: { ...base, ...secretFields, updatedByUserId: updatedByUserId ?? null },
  });
  await primeObjectStorageCache();
  return toSafe(row);
}

// ---------------------------------------------------------------------
// Sync cache + resolver registration (consumed by publicObjectStorage).
// ---------------------------------------------------------------------
let cache: PublicObjectStorageConfig | null = null;

/** Reload the cache from the DB. Best-effort: never throws (falls back to env). */
export async function primeObjectStorageCache(): Promise<void> {
  try {
    const row = await prisma.objectStorageConfig.findUnique({ where: { id: CONFIG_ID } });
    cache = row ? rowToUsableConfig(row, decryptToken) : null;
  } catch {
    cache = null;
  }
}

/** DB config when enabled + complete, otherwise the env-based config (which
 *  throws its own "not configured" error when env is also empty). */
export function resolveObjectStorageConfig(): PublicObjectStorageConfig {
  return cache ?? readPublicObjectStorageConfig();
}

/** Register this service as the storage lib's config resolver. Call once at
 *  startup (after priming) so every upload prefers the SuperAdmin DB config. */
export function registerObjectStorageResolver(): void {
  setPublicObjectStorageResolver(resolveObjectStorageConfig);
}
