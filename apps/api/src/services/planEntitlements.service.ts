import { createHash } from "node:crypto";
import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { z } from "zod";
import { getConnectorCatalog } from "./integrationCatalog";
import { lockTenantPlans } from "./customerPlanLock.service";

export const PLAN_CHANNELS = ["WHATSAPP", "INSTAGRAM", "FACEBOOK", "WEBCHAT", "TELEGRAM"] as const;
export type PlanChannel = typeof PLAN_CHANNELS[number];
const limit = z.number().int().min(0).max(2_147_483_647).nullable().optional();
const channelPolicy = z.object({ enabled: z.boolean().optional(), connectionLimit: limit }).strict();
const connectorKind = z.string().refine(value => getConnectorCatalog().some(connector => connector.provider === value), "Choose an implemented connector.");
export const planEntitlementsSchema = z.object({
  version: z.literal(1),
  channels: z.object({ TELEGRAM: channelPolicy.optional(), WHATSAPP: channelPolicy.optional(), INSTAGRAM: channelPolicy.optional(), FACEBOOK: channelPolicy.optional(), WEBCHAT: z.object({ enabled: z.boolean().optional() }).strict().optional() }).strict().optional(),
  integrations: z.object({
    allowedTypes: z.array(connectorKind).max(50).refine(values => new Set(values).size === values.length, "List each connector once.").nullable().optional(),
    connectionLimit: limit,
  }).strict().optional(),
}).strict();
export type PlanEntitlements = z.infer<typeof planEntitlementsSchema>;

/** Only null/omitted policies mean legacy. Corrupt configured policy fails closed. */
export function parsePlanEntitlements(value: unknown): PlanEntitlements | null {
  if (value == null) return null;
  const parsed = planEntitlementsSchema.safeParse(value);
  if (!parsed.success) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "The plan's channel policy is invalid. Ask the platform administrator to correct it.");
  return parsed.data;
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, canonical(item)]));
  return value;
}
export function planEntitlementsRevision(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(canonical(value ?? null))).digest("hex");
}

export async function getTenantPlanEntitlements(tenantId: string, db: Prisma.TransactionClient = prisma) {
  const tenant = await db.tenant.findUnique({ where: { id: tenantId }, select: {
    subscriptions: { where: { status: "ACTIVE" }, orderBy: [{ updatedAt: "desc" }, { id: "desc" }], take: 1, select: { plan: { select: { entitlements: true } } } },
  } });
  return parsePlanEntitlements(tenant?.subscriptions?.[0]?.plan?.entitlements);
}

const featureKeys = { WHATSAPP: "channelWhatsApp", INSTAGRAM: "channelInstagram", FACEBOOK: "channelMessenger", WEBCHAT: "channelWebchat", TELEGRAM: "channelTelegram" } as const;
export function applyPlanChannelFeatures(flags: Record<string, boolean>, policy: PlanEntitlements | null) {
  for (const channel of PLAN_CHANNELS) if (channel === "TELEGRAM" ? policy?.channels?.TELEGRAM?.enabled !== true : policy?.channels?.[channel]?.enabled === false) flags[featureKeys[channel]] = false;
}

export function intersectWhatsAppPlanLimit(existing: number | null | undefined, policy: PlanEntitlements | null): number | null {
  const next = policy?.channels?.WHATSAPP?.connectionLimit;
  if (existing == null) return next ?? null;
  return next == null ? existing : Math.min(existing, next);
}

export async function assertPlanChannelEnabled(tenantId: string, channel: PlanChannel, db: Prisma.TransactionClient = prisma) {
  const policy = await getTenantPlanEntitlements(tenantId, db);
  if (channel === "TELEGRAM" ? policy?.channels?.TELEGRAM?.enabled !== true : policy?.channels?.[channel]?.enabled === false) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "This channel is not included in the current plan. Your existing conversation history is retained.");
  return policy?.channels?.[channel] ?? null;
}

export async function assertPlanIntegrationAllowed(tenantId: string, provider: string, db: Prisma.TransactionClient = prisma) {
  // Dedicated payment/incoming-webhook modules have separate gates and setup
  // routes. This policy covers the actual connector catalog only.
  if (!getConnectorCatalog().some(connector => connector.provider === provider)) return null;
  const policy = await getTenantPlanEntitlements(tenantId, db);
  const allowed = policy?.integrations?.allowedTypes;
  if (allowed != null && !allowed.includes(provider)) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "This connector is not included in the current plan. Existing history and disconnect remain available.");
  return policy?.integrations ?? null;
}

export async function lockPlanConnectionTenant(db: Prisma.TransactionClient, tenantId: string): Promise<void> {
  await lockTenantPlans(db, tenantId);
  const rows = await db.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Tenant" WHERE "id"=${tenantId} FOR UPDATE`;
  if (!rows.length) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Workspace not found.");
  const tenant = await db.tenant.findFirst({ where: { id: tenantId, status: "ACTIVE", OR: [{ parentTenantId: null }, { parentTenant: { status: "ACTIVE" } }] }, select: {
    subscriptions: { where: { status: "ACTIVE" }, orderBy: [{ updatedAt: "desc" }, { id: "desc" }], take: 1, select: { planId: true } },
  } });
  if (!tenant) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "The workspace or partner is unavailable.");
  // Owner policy/price updates take the plan's normal exclusive row lock. Hold a
  // shared lock through the connection write so a concurrent policy change is
  // ordered before or after that connection, never midway through its check.
  const planId = tenant.subscriptions[0]?.planId;
  if (planId) await db.$queryRaw`SELECT "id" FROM "Plan" WHERE "id"=${planId} FOR SHARE`;
}
