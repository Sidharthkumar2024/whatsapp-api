import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { z } from "zod";
import { decryptToken, encryptToken } from "../lib/tokenCrypto";
import { logAudit } from "./audit.service";
import { merchantGatewayInput, type MerchantCredentials } from "./partnerMerchantGateway.service";

const gateway = "SWIFTUPI";
const baseUrl = "https://app.swiftupi.com";
const secretLabel = "Platform SwiftUPI checkout";
const secretWhere = { scope: "PLATFORM", tenantId: null, provider: "CUSTOM", label: secretLabel } as const;
const webhookPath = "/api/v1/webhooks/swiftupi";
const modeSchema = z.enum(["test", "live"]);
const keySchema = z.string().trim().max(2000).regex(/^sk_(?:test|live)_[A-Za-z0-9_-]+$/, "Enter a valid SwiftUPI secret key.");
const webhookSecretSchema = z.string().trim().min(16).max(500).regex(/^[\x21-\x7e]+$/, "Enter a valid SwiftUPI webhook secret.");

export const platformSwiftUpiPatchSchema = z.object({
  enabled: z.boolean().optional(),
  mode: modeSchema.optional(),
  apiKey: keySchema.optional(),
  webhookSecret: webhookSecretSchema.optional(),
}).strict().superRefine((input, context) => {
  if (!Object.keys(input).length) context.addIssue({ code: "custom", message: "Set at least one SwiftUPI field." });
  if (Boolean(input.apiKey) !== Boolean(input.webhookSecret)) {
    context.addIssue({ code: "custom", path: ["apiKey"], message: "Save the API key and webhook secret together." });
  }
});

type SettingsDb = Pick<Prisma.TransactionClient, "paymentGatewaySetting" | "secretVaultEntry">;
type PlatformSwiftUpiSettings = {
  enabled: boolean;
  mode: z.infer<typeof modeSchema>;
  configured: boolean;
  apiKeyLast4: string | null;
  hasWebhookSecret: boolean;
  webhookPath: typeof webhookPath;
};

async function activeCredential(db: SettingsDb) {
  return db.secretVaultEntry.findFirst({
    where: { ...secretWhere, status: "ACTIVE" }, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true, ciphertext: true, last4: true },
  });
}

function readCredential(ciphertext: string): MerchantCredentials | null {
  try {
    const secret = merchantGatewayInput.safeParse(JSON.parse(decryptToken(ciphertext)));
    return secret.success && secret.data.gateway === gateway && secret.data.baseUrl === baseUrl ? secret.data : null;
  } catch {
    return null;
  }
}

function allowedMode(mode: "test" | "live") {
  return mode === "live" || process.env.NODE_ENV !== "production";
}

/** Current settings gate new purchases. Orders keep their original encrypted credential version. */
export async function loadPlatformSwiftUpiCredentials(options: { credentialId?: string; forExistingOrder?: boolean } = {}) {
  if (options.credentialId) {
    const row = await prisma.secretVaultEntry.findFirst({
      where: { ...secretWhere, id: options.credentialId }, select: { id: true, ciphertext: true },
    });
    if (!row) return null;
    const value = readCredential(row.ciphertext);
    return value && allowedMode(value.mode) ? { credentialId: row.id, value } : null;
  }

  const [setting, row] = await Promise.all([
    prisma.paymentGatewaySetting.findUnique({ where: { gateway }, select: { enabled: true, mode: true } }),
    activeCredential(prisma),
  ]);
  if (!row || !setting || (!setting.enabled && !options.forExistingOrder)) return null;
  const value = readCredential(row.ciphertext);
  if (!value || value.mode !== setting.mode || (!options.forExistingOrder && !allowedMode(value.mode))) return null;
  return { credentialId: row.id, value };
}

async function settingsView(db: SettingsDb): Promise<PlatformSwiftUpiSettings> {
  const [setting, row] = await Promise.all([
    db.paymentGatewaySetting.findUnique({ where: { gateway }, select: { enabled: true, mode: true } }),
    activeCredential(db),
  ]);
  const value = row && readCredential(row.ciphertext);
  const mode = setting?.mode === "live" ? "live" : "test";
  const configured = Boolean(value && value.mode === mode);
  return {
    enabled: Boolean(setting?.enabled && configured && allowedMode(mode)),
    mode, configured, apiKeyLast4: configured ? row?.last4 ?? null : null,
    hasWebhookSecret: configured, webhookPath,
  };
}

export function getPlatformSwiftUpiSettings() {
  return settingsView(prisma);
}

export async function updatePlatformSwiftUpiSettings(raw: unknown, actor: { userId: string; ipAddress?: string; userAgent?: string }) {
  const input = platformSwiftUpiPatchSchema.parse(raw);
  return prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"platform-gateway:SWIFTUPI"}, 0))`;
    const current = await settingsView(tx);
    const mode = input.mode ?? current.mode;
    const enabled = input.enabled ?? current.enabled;
    if (mode !== current.mode && current.configured && !input.apiKey) {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Enter both SwiftUPI secrets to change the gateway mode.");
    }
    if (enabled && !allowedMode(mode)) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Enable SwiftUPI in Live mode for production checkout.");
    if (enabled && !current.configured && !input.apiKey) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Save both SwiftUPI secrets before enabling checkout.");

    if (input.apiKey && input.webhookSecret) {
      if (!input.apiKey.startsWith(`sk_${mode}_`)) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Use an API key matching the SwiftUPI mode.");
      const credential = merchantGatewayInput.parse({
        gateway, enabled: true, mode, apiSecret: input.apiKey, webhookSecret: input.webhookSecret,
        baseUrl, issuerName: "Nexadly Technologies Private Limited", taxBps: 0,
      });
      await tx.secretVaultEntry.updateMany({ where: { ...secretWhere, status: "ACTIVE" }, data: { status: "DISABLED" } });
      await tx.secretVaultEntry.create({ data: {
        ...secretWhere, ciphertext: encryptToken(JSON.stringify(credential)), last4: input.apiKey.slice(-4),
        metadata: JSON.stringify({ purpose: "PLATFORM_SWIFTUPI_CHECKOUT", gateway }), createdByUserId: actor.userId,
      } });
    }

    await tx.paymentGatewaySetting.upsert({
      where: { gateway }, update: { enabled, mode, updatedByUserId: actor.userId },
      create: { gateway, enabled, mode, updatedByUserId: actor.userId, label: "SwiftUPI",
        description: "Collect one-time INR software plan payments.", credentialHint: "Manage keys in SwiftUPI settings.",
        instructions: "Configure the platform webhook from SwiftUPI settings." },
    });
    await logAudit({
      ...actor, tenantId: null, action: "UPDATE", resource: "PlatformSwiftUpiSettings", resourceId: gateway,
      newValues: { enabled, mode, credentialsChanged: Boolean(input.apiKey) },
    }, tx);
    return settingsView(tx);
  });
}
