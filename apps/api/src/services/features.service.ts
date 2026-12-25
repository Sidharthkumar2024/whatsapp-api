import { Response, NextFunction } from "express";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { RequestWithAuth } from "../middleware/auth";
import { getTenantProductFeatureAccess } from "./productAccess.service";
import { applyGlobalChannelFeatures } from "./channelAvailability.service";
import { applyPlanChannelFeatures, getTenantPlanEntitlements } from "./planEntitlements.service";

/**
 * Per-tenant feature flags.
 *
 * Tenant.featuresEnabled is a JSON string with a shape like:
 *   { "aiStudio": true, "autopilot": false, "flows": true, "webhooks": true }
 *
 * Any feature NOT present in the JSON defaults to ENABLED — so existing
 * tenants keep working without us having to backfill the column.
 *
 * SuperAdmin can toggle features per tenant from the tenant detail page.
 */

export type FeatureKey =
  | "channelWhatsApp"
  | "channelInstagram"
  | "channelMessenger"
  | "channelWebchat"
  | "channelTelegram"
  | "metaPreview"     // Messenger and Instagram connect before Meta approves public use
  | "aiStudio"        // AI copy generator (/api/v1/ai/copy)
  | "aiAssistant"     // Ask-by-voice workspace assistant (/api/v1/ai/assistant)
  | "smartSegment"    // AI smart segmentation (/api/v1/ai/segment)
  | "leadScoring"     // AI lead scoring (/api/v1/ai/score-contact)
  | "followUpRecommendations" // AI follow-up recommendations on leads
  | "knowledgeBase"  // Tenant AI knowledge base + retrieval
  | "aiAgents"       // AI Agent Builder (T-052) — configurable agents that auto-handle conversations
  | "replySuggest"    // AI reply suggestions (/api/v1/ai/reply-suggestions)
  | "sentiment"       // AI sentiment (/api/v1/ai/sentiment)
  | "autopilot"       // Campaign autopilot (/api/v1/ai/autopilot/*)
  | "flows"           // Visual flow builder + runtime
  | "webhooks"        // Outbound webhook subscriptions
  | "appointments"    // Appointment booking
  | "campaigns"       // Broadcast campaigns
  | "complianceFirewall" // Compliance Firewall checks + review UI
  | "retentionEngine" // AI contact retention / win-back engine (/api/v1/retention)
  | "demoToPaid"     // Demo-to-paid recommendation engine for partners
  | "developerPortal" // API keys, webhooks, docs, sandbox
  | "adsIntegration" // Meta/Google ads (future)
  | "crm"            // Leads, sales pipeline and kanban
  | "integrations";  // Store and app integrations (Shopify, WooCommerce, Sheets…)

export const ALL_FEATURES: FeatureKey[] = [
  "channelWhatsApp", "channelInstagram", "channelMessenger", "channelWebchat", "channelTelegram", "metaPreview",
  "aiStudio",
  "aiAssistant",
  "smartSegment",
  "leadScoring",
  "followUpRecommendations",
  "knowledgeBase",
  "aiAgents",
  "replySuggest",
  "sentiment",
  "autopilot",
  "flows",
  "webhooks",
  "appointments",
  "campaigns",
  "complianceFirewall",
  "retentionEngine",
  "demoToPaid",
  "developerPortal",
  "adsIntegration",
  "crm",
  "integrations",
];

/**
 * Partner-sold customers on a BASIC plan ("inbox + bulk") get the inbox,
 * contacts, templates and campaigns only. These stay off whatever the
 * tenant or product flags say, so the API refuses them, not just the menu.
 */
export const BASIC_PLAN_DISABLED: FeatureKey[] = [
  "flows", "aiAgents", "knowledgeBase", "aiStudio", "aiAssistant", "smartSegment", "leadScoring", "followUpRecommendations",
  "replySuggest", "sentiment", "autopilot", "retentionEngine", "appointments", "webhooks", "developerPortal",
  "adsIntegration", "crm", "integrations",
];

/** True when a partner's customer is on a plan marked BASIC by Super Admin. */
export async function isPartnerBasicPlanTenant(tenantId: string): Promise<boolean> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: {
      parentTenantId: true,
      subscriptions: { where: { status: "ACTIVE" }, orderBy: { updatedAt: "desc" }, take: 1, select: { plan: { select: { partnerLevel: true } } } },
    },
  });
  return Boolean(tenant?.parentTenantId) && tenant?.subscriptions[0]?.plan.partnerLevel === "BASIC";
}

export const FEATURE_LABELS: Record<FeatureKey, string> = {
  channelWhatsApp: "WhatsApp channel",
  channelInstagram: "Instagram channel",
  channelMessenger: "Facebook Messenger channel",
  channelWebchat: "Web chat channel",
  channelTelegram: "Telegram bot channel",
  metaPreview: "Messenger and Instagram early access",
  aiStudio: "AI Copy Studio",
  aiAssistant: "AI Workspace Assistant",
  smartSegment: "AI Smart Segmentation",
  leadScoring: "AI Lead Scoring",
  followUpRecommendations: "AI Follow-up Recommendations",
  knowledgeBase: "AI Knowledge Base",
  aiAgents: "AI Agent Builder",
  replySuggest: "AI Reply Suggestions",
  sentiment: "AI Sentiment Analysis",
  autopilot: "Campaign Autopilot",
  flows: "Visual Flow Builder",
  webhooks: "Outbound Webhooks",
  appointments: "Appointment Booking",
  campaigns: "Broadcast Campaigns",
  complianceFirewall: "Compliance Firewall",
  retentionEngine: "AI Retention Engine",
  demoToPaid: "Demo-to-Paid Engine",
  developerPortal: "Developer/API Portal",
  adsIntegration: "Ads Integration",
  crm: "Leads & sales pipeline",
  integrations: "Integrations",
};

function parseFeatures(raw: string | null): Partial<Record<FeatureKey, boolean>> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const result: Partial<Record<FeatureKey, boolean>> = {};
    for (const key of ALL_FEATURES) {
      const v = parsed[key];
      if (typeof v === "boolean") result[key] = v;
    }
    return result;
  } catch {
    return {};
  }
}

/** These stay off until Super Admin turns them on for an account. */
const OFF_BY_DEFAULT: ReadonlySet<FeatureKey> = new Set(["channelTelegram", "metaPreview"]);

/**
 * Resolve legacy JSON feature flags for a tenant. Other missing keys default to true.
 */
export async function getLegacyTenantFeatures(
  tenantId: string,
): Promise<Record<FeatureKey, boolean>> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { featuresEnabled: true },
  });
  const partial = parseFeatures(tenant?.featuresEnabled ?? null);
  const result = {} as Record<FeatureKey, boolean>;
  for (const key of ALL_FEATURES) {
    result[key] = OFF_BY_DEFAULT.has(key) ? partial[key] === true : partial[key] !== false;
  }
  return result;
}

/**
 * Resolve all features for a tenant. The Product Marketplace is the new
 * authority; Tenant.featuresEnabled remains the compatibility fallback for
 * older tenants and for feature keys that do not yet have first-class products.
 */
async function tenantFeaturesBeforePlanChannels(tenantId: string): Promise<Record<FeatureKey, boolean>> {
  const legacy = await getLegacyTenantFeatures(tenantId);
  let flags: Record<FeatureKey, boolean>;
  try {
    const marketplace = await getTenantProductFeatureAccess(tenantId);
    flags = {
      ...legacy,
      ...(marketplace as Partial<Record<FeatureKey, boolean>>),
    };
  } catch (err) {
    console.warn("[features] product access fallback to legacy flags", err);
    flags = legacy;
  }
  if (await isPartnerBasicPlanTenant(tenantId)) {
    for (const key of BASIC_PLAN_DISABLED) flags[key] = false;
  }
  for (const key of ["channelWhatsApp", "channelInstagram", "channelMessenger", "channelWebchat", "channelTelegram"] as const) flags[key] = legacy[key] && flags[key];
  await applyGlobalChannelFeatures(flags);
  return flags;
}

/** Internal history reads retain every existing product/global/tenant gate. */
export async function getTenantConversationHistoryFeatures(tenantId: string): Promise<Record<FeatureKey, boolean>> {
  return tenantFeaturesBeforePlanChannels(tenantId);
}

/** What the platform, partner and plan allow, before the customer's own switches. */
export async function getAllowedTenantFeatures(tenantId: string): Promise<Record<FeatureKey, boolean>> {
  const flags = await tenantFeaturesBeforePlanChannels(tenantId);
  applyPlanChannelFeatures(flags, await getTenantPlanEntitlements(tenantId));
  return flags;
}

/**
 * Features customers may switch off themselves. Channels are left out (they
 * are disconnected on their own pages), and so is the compliance check, which
 * protects the customer's number.
 */
export const CUSTOMER_SWITCHABLE_FEATURES = [
  "campaigns", "autopilot", "flows", "aiAgents", "knowledgeBase", "replySuggest", "sentiment", "aiStudio", "aiAssistant",
  "smartSegment", "leadScoring", "followUpRecommendations", "retentionEngine", "crm", "appointments", "integrations",
  "adsIntegration", "webhooks", "developerPortal",
] as const satisfies readonly FeatureKey[];
export type CustomerSwitchableFeature = (typeof CUSTOMER_SWITCHABLE_FEATURES)[number];

async function customerFeaturesOff(tenantId: string): Promise<CustomerSwitchableFeature[]> {
  const row = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { customerFeaturesOff: true } });
  return CUSTOMER_SWITCHABLE_FEATURES.filter((key) => row?.customerFeaturesOff?.includes(key));
}

/** What the workspace can use now: allowed by the platform and not switched off by the customer. */
export async function getTenantFeatures(tenantId: string): Promise<Record<FeatureKey, boolean>> {
  const [flags, off] = await Promise.all([getAllowedTenantFeatures(tenantId), customerFeaturesOff(tenantId)]);
  for (const key of off) flags[key] = false;
  return flags;
}

/** Only what the platform allows is listed, so a customer never sees a switch that cannot work. */
export async function getCustomerFeatureSwitches(tenantId: string): Promise<Array<{ key: CustomerSwitchableFeature; enabled: boolean }>> {
  const [allowed, off] = await Promise.all([getAllowedTenantFeatures(tenantId), customerFeaturesOff(tenantId)]);
  return CUSTOMER_SWITCHABLE_FEATURES.filter((key) => allowed[key]).map((key) => ({ key, enabled: !off.includes(key) }));
}

/** Returns false when the platform does not allow the feature. One statement, so two admins saving at once both count. */
export async function setCustomerFeatureSwitch(tenantId: string, key: CustomerSwitchableFeature, enabled: boolean): Promise<boolean> {
  if (!(await getAllowedTenantFeatures(tenantId))[key]) return false;
  await (enabled
    ? prisma.$executeRaw`UPDATE "Tenant" SET "customerFeaturesOff" = array_remove("customerFeaturesOff", ${key}) WHERE "id" = ${tenantId}`
    : prisma.$executeRaw`UPDATE "Tenant" SET "customerFeaturesOff" = array_append(array_remove("customerFeaturesOff", ${key}), ${key}) WHERE "id" = ${tenantId}`);
  return true;
}

export async function setTenantFeatures(
  tenantId: string,
  updates: Partial<Record<FeatureKey, boolean>>,
): Promise<Record<FeatureKey, boolean>> {
  const current = await getLegacyTenantFeatures(tenantId);
  const merged = { ...current, ...updates };
  // Only store the keys that differ from default-true to keep JSON small.
  const stored: Partial<Record<FeatureKey, boolean>> = {};
  for (const key of ALL_FEATURES) {
    if (OFF_BY_DEFAULT.has(key)) stored[key] = merged[key] === true;
    else if (merged[key] === false) stored[key] = false;
  }
  await prisma.tenant.update({
    where: { id: tenantId },
    data: { featuresEnabled: JSON.stringify(stored) },
  });
  return getAllowedTenantFeatures(tenantId);
}

// ----------------------------------------------------------------------------
// Per-user overrides (user-wise feature control by admin).
//
// Contract: an override can only RESTRICT within the tenant's plan —
// effective(user) = tenantEnabled && override !== false. Overrides never
// grant a feature the tenant doesn't have (would bypass billing).
// Expired overrides are ignored.
// ----------------------------------------------------------------------------

export interface UserFeatureOverrideView {
  featureKey: FeatureKey;
  enabled: boolean;
  reason: string | null;
  expiresAt: Date | null;
}

export async function getUserFeatureOverrides(
  tenantId: string,
  userId: string,
): Promise<UserFeatureOverrideView[]> {
  const rows = await prisma.userFeatureOverride.findMany({
    where: { tenantId, userId },
    select: { featureKey: true, enabled: true, reason: true, expiresAt: true },
  });
  return rows.filter((r): r is UserFeatureOverrideView =>
    (ALL_FEATURES as string[]).includes(r.featureKey),
  );
}

/**
 * Effective feature map for a specific user: tenant flags with the
 * user's non-expired disable-overrides applied on top.
 */
export async function getUserFeatures(
  tenantId: string,
  userId: string,
): Promise<Record<FeatureKey, boolean>> {
  const tenantFlags = await getTenantFeatures(tenantId);
  const overrides = await getUserFeatureOverrides(tenantId, userId);
  const now = Date.now();
  const result = { ...tenantFlags };
  for (const o of overrides) {
    if (o.expiresAt && o.expiresAt.getTime() <= now) continue;
    if (o.enabled === false) result[o.featureKey] = false;
  }
  return result;
}

/**
 * Set (enabled=false blocks, enabled=true restores inherit) or remove
 * (enabled=null) a user's feature override. Caller is responsible for
 * scoping the target user to their own tenant.
 */
export async function setUserFeatureOverride(args: {
  tenantId: string;
  userId: string;
  featureKey: FeatureKey;
  enabled: boolean | null;
  reason?: string | null;
  expiresAt?: Date | null;
  createdByUserId?: string;
}): Promise<void> {
  if (args.enabled === null || args.enabled === true) {
    // true == inherit tenant setting — represented by no row, keeping
    // the override table an explicit blocklist.
    await prisma.userFeatureOverride.deleteMany({
      where: {
        tenantId: args.tenantId,
        userId: args.userId,
        featureKey: args.featureKey,
      },
    });
    return;
  }
  await prisma.userFeatureOverride.upsert({
    where: {
      userId_featureKey: { userId: args.userId, featureKey: args.featureKey },
    },
    update: {
      enabled: false,
      reason: args.reason ?? null,
      expiresAt: args.expiresAt ?? null,
      createdByUserId: args.createdByUserId ?? null,
    },
    create: {
      tenantId: args.tenantId,
      userId: args.userId,
      featureKey: args.featureKey,
      enabled: false,
      reason: args.reason ?? null,
      expiresAt: args.expiresAt ?? null,
      createdByUserId: args.createdByUserId ?? null,
    },
  });
}

/**
 * Middleware factory: ensures a feature is enabled for the request's
 * tenant AND not blocked for the requesting user by an admin override.
 * Throws 403 with a clear message when disabled.
 */
export function requireFeature(feature: FeatureKey) {
  return async (
    req: RequestWithAuth,
    _res: Response,
    next: NextFunction,
  ): Promise<void> => {
    if (!req.tenantId) {
      return next(
        new ApiError(
          ErrorCodes.MULTI_TENANT_VIOLATION,
          400,
          "Tenant scope required.",
        ),
      );
    }
    try {
      const flags = await getTenantFeatures(req.tenantId);
      if (!flags[feature]) {
        return next(
          new ApiError(
            ErrorCodes.FORBIDDEN,
            403,
            `Feature "${FEATURE_LABELS[feature]}" is disabled for this tenant.`,
          ),
        );
      }
      // Per-user block (user-wise control): only checked when the
      // request carries a user identity (API keys act as the tenant).
      if (req.userId) {
        const overrides = await getUserFeatureOverrides(
          req.tenantId,
          req.userId,
        );
        const block = overrides.find(
          (o) =>
            o.featureKey === feature &&
            o.enabled === false &&
            (!o.expiresAt || o.expiresAt.getTime() > Date.now()),
        );
        if (block) {
          return next(
            new ApiError(
              ErrorCodes.FORBIDDEN,
              403,
              `Feature "${FEATURE_LABELS[feature]}" is disabled for your account by your administrator.`,
            ),
          );
        }
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}
