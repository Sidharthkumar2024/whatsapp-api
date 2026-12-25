import { suspendedByPlatform } from "../services/tenantSuspension.service";
import { queryBoolean } from "../lib/queryBoolean";
import { planPeriodEnd } from "../lib/planPeriod";
import { getPartnerPricingCatalog } from "../services/partnerPricingCatalog.service";
import { getManagedResellerSubdomain, reserveManagedResellerSubdomain } from "../services/managedResellerSubdomain.service";
import { paidWhiteLabelSetupAvailable } from "../services/domain.service";
import partnerWalletTopUpRoutes from "./partner-wallet-top-up.routes";
import { requirePartnerFirstTermPaid } from "../middleware/partnerFirstTerm";
import { assertPartnerFirstTermPaid, firstTermPaymentSelect } from "../services/partnerFirstTerm.service";
import { clearTrustedDevices } from "../services/signInSecurity.service";
import crypto from "node:crypto";
import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { Prisma, prisma } from "@nexaflow/db";
import {
  ApiError,
  ErrorCodes,
  Permissions,
  TenantStatus,
  TenantType,
  UserRole,
  UserStatus,
} from "@nexaflow/shared";
import {
  requireAuth,
  requireTenantScope,
  RequestWithAuth,
} from "../middleware/auth";
import {
  PartnerCapabilities,
  partnerRoleHasCapability,
  requirePartnerCapability,
  requirePermission,
  requireRole,
  requirePartnerRole,
} from "../middleware/rbac";
import { logAudit, extractRequestMeta } from "../services/audit.service";
import { invalidateAuthContext } from "../lib/redis";
import { disconnectAccountSessionVersion } from "../lib/realtime";
import { createApiKey } from "../services/apiKey.service";
import { authService } from "../services/auth.service";
import { sendEmail } from "../services/email.service";
import {
  getPartnerTicket,
  listPartnerTickets,
  partnerReplyToTicket,
  updatePartnerTicket,
} from "../services/supportTicket.service";
import { suggestTicketReply } from "../services/aiSupportResolver.service";
import {
  SupportTicketPriority,
  SupportTicketStatus,
  CreditSource,
  PartnerModel,
  ProductAccessSource,
  ProviderOwnership,
  SubscriptionStatus,
  WalletType,
} from "@nexaflow/db";
import {
  assertValidPartnerModelConfig,
  defaultCustomerConfigFor,
} from "../services/partnerModel.service";
import {
  listPartnerCustomerHealth,
  runPartnerAssistantSummary,
} from "../services/customerHealth.service";
import { runRevenueAutopilot } from "../services/revenueAutopilot.service";
import {
  resolveIndustryPack,
  seedStarterTemplatesAndCampaign,
  sendInviteEmail,
  type CustomerIndustry,
} from "../services/customerProvisioning.service";
import {
  listPartnerDomainHealth,
  scanDomainHealth,
  explainDomainError,
  getLastDomainHealthScan,
} from "../services/domainHealth.service";
import {
  DEFAULT_PARTNER_MARGIN_BPS,
  getPartnerDashboardUsage,
  PARTNER_USAGE_PERIODS,
  summarizePartnerBilling,
} from "../services/partnerDashboard.service";
import { publicPlan } from "../services/planCatalog.service";
import { getWebUrl } from "../services/platformSettings.service";
import {
  assertPartnerCanGrantProduct,
  findActiveProductByKey,
  assertPartnerOwnsCustomer,
} from "../services/productAccess.service";
import {
  createPartnerCoupon,
  deletePartnerCoupon,
  listPartnerCoupons,
  quotePartnerCoupon,
  updatePartnerCoupon,
} from "../services/partnerCoupon.service";

import {
  activateCustomerAccount, getPartnerProgramStatus, listPartnerCharges, payTierFee, planChangeForTierPartner, renewCustomerAccount, reviewYearlyCustomerAccount,
  trialSubscriptionFields,
  recordPartnerActivationDeadline,
  purchasePartnerAccountBundle,
} from "../services/partnerProgram.service";
import { getReferralOverview } from "../services/partnerReferral.service";
import { signupPlanFor } from "../services/partnerSignup.service";
import { getSplitWebOrigins, signupWebOrigin } from "../lib/webOrigins";
import { normalizeDomain } from "../services/domain.service";
import partnerRetailPricingRoutes from "./partner-retail-pricing.routes";
import partnerAndroidAppRoutes from "./partner-android-app.routes";
import { partnerCustomerWhatsAppConnectionRouter } from "./customer-whatsapp-connection.routes";
import { lockTenantPlans } from "../services/customerPlanCheckout.service";

const notLifetime = { billingCycle: { not: "lifetime" } };
const router = Router();

router.use(
  requireAuth,
  requireTenantScope,
  requireRole(UserRole.WHITE_LABEL_ADMIN),
);
router.use(["/customers", "/domains", "/coupons", "/menu-config", "/program/signup-plan"], requirePartnerFirstTermPaid);
router.use("/retail-prices", partnerRetailPricingRoutes);
router.use("/android-app", partnerAndroidAppRoutes);
router.use("/customers/:customerId/whatsapp-connection", partnerCustomerWhatsAppConnectionRouter);
router.use("/wallet-top-up", partnerWalletTopUpRoutes);

async function assertPartnerTenant(tenantId: string) {
  const tenant = await prisma.tenant.findFirst({
    where: {
      id: tenantId,
      type: TenantType.WHITE_LABEL,
      status: TenantStatus.ACTIVE,
    },
    select: {
      id: true,
      name: true,
      partnerModel: true,
      partnerMarginEnabled: true,
      domainAsleepSince: true,
    },
  });
  if (!tenant) {
    throw new ApiError(
      ErrorCodes.FORBIDDEN,
      403,
      "Partner portal requires an active white-label tenant.",
    );
  }
  return tenant;
}

function childTenantWhere(partnerTenantId: string) {
  return {
    parentTenantId: partnerTenantId,
    type: TenantType.BUSINESS,
  };
}

/** Customers the partner can still see and manage: a deleted one is gone. */
function currentCustomerWhere(partnerTenantId: string) {
  return { ...childTenantWhere(partnerTenantId), status: { not: TenantStatus.DELETED } };
}

const customerTenantSelect = {
  id: true,
  name: true,
  type: true,
  status: true,
  partnerActivationDueAt: true,
  partnerActivationSuspendedAt: true,
  domain: true,
  parentTenantId: true,
  providerOwnership: true,
  creditSource: true,
  messageQuotaPerMonth: true,
  contactLimit: true,
  agentLimit: true,
  aiCreditsPerMonth: true,
  campaignLimit: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.TenantSelect;

const customerAdminSelect = {
  id: true,
  email: true,
  name: true,
  role: true,
  status: true,
  tenantId: true,
  emailVerified: true,
  lastLoginAt: true,
} satisfies Prisma.UserSelect;

const customerSubscriptionSelect = {
  id: true,
  tenantId: true,
  planId: true,
  status: true,
  isTrial: true,
  trialEndsAt: true,
  currentPeriodStart: true,
  currentPeriodEnd: true,
  cancelledAt: true,
  createdAt: true,
  updatedAt: true,
  plan: true,
} satisfies Prisma.SubscriptionSelect;

const customerPortfolioSelect = {
  ...customerTenantSelect,
  _count: { select: { users: true, contacts: true, campaigns: true } },
  subscriptions: {
    // Keep an expired trial visible so an automatically paused customer can
    // still be funded from Customers after the hourly expiry worker runs.
    where: { status: { in: [SubscriptionStatus.ACTIVE, SubscriptionStatus.EXPIRED] } },
    orderBy: { updatedAt: "desc" },
    take: 1,
    select: customerSubscriptionSelect,
  },
} satisfies Prisma.TenantSelect;

function customerWriteError(error: unknown): unknown {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
    return new ApiError(ErrorCodes.CONFLICT, 409, "Customer data changed concurrently. Refresh and try again.");
  }
  return error;
}

async function resolveCustomerLoginUrls(partner: { id: string; domainAsleepSince: Date | null }, customerIds: string[] = []) {
  const webUrl = getSplitWebOrigins()?.login || process.env.WEB_BASE_URL?.trim() || await getWebUrl();
  const canonical = `${webUrl.replace(/\/+$/, "")}/login`;
  if (partner.domainAsleepSince) return () => canonical;

  const domains = await prisma.domain.findMany({
    where: {
      status: "LIVE", dnsStatus: "TXT_VERIFIED", sslStatus: "ACTIVE", portalType: "CUSTOMER",
      OR: [
        { tenantId: partner.id },
        { tenantId: { in: customerIds }, partnerTenantId: partner.id, tenant: childTenantWhere(partner.id) },
      ],
    },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }, { id: "asc" }],
    select: { tenantId: true, domain: true },
  });
  const byWorkspace = new Map<string, string>();
  for (const { tenantId, domain } of domains) {
    if (byWorkspace.has(tenantId)) continue;
    try {
      if (normalizeDomain(domain) === domain) byWorkspace.set(tenantId, `https://${domain}/login`);
    } catch {
      // Skip malformed legacy hostnames and keep the canonical login available.
    }
  }
  return (customerId?: string) => (customerId ? byWorkspace.get(customerId) : undefined) ?? byWorkspace.get(partner.id) ?? canonical;
}

function accessStillActive(
  access: { expiresAt?: Date | null } | null | undefined,
) {
  return !access?.expiresAt || access.expiresAt.getTime() > Date.now();
}

function jsonInput(
  value: unknown,
): Prisma.NullableJsonNullValueInput | Prisma.InputJsonValue | undefined {
  if (value === undefined) return undefined;
  if (value === null) return Prisma.JsonNull;
  return value as Prisma.InputJsonValue;
}

function generateTemporaryPassword(): string {
  const alphabet =
    "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%";
  const required = ["N", "f", "7", "!"];
  const random = Array.from({ length: 12 }, () => {
    const index = crypto.randomInt(0, alphabet.length);
    return alphabet[index];
  });
  const chars = [...required, ...random];
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

async function sendCustomerAdminResetEmail(args: {
  toEmail: string;
  toName: string;
  customerWorkspaceName: string;
  loginUrl: string;
  temporaryPassword: string;
  tenantId: string;
}): Promise<void> {
  try {
    await sendEmail({
      to: args.toEmail,
      subject: `Admin access reset for ${args.customerWorkspaceName}`,
      tenantId: args.tenantId,
      text:
        `Hi ${args.toName},\n\n` +
        `Your admin access for "${args.customerWorkspaceName}" was reset by your partner workspace.\n\n` +
        `Sign in: ${args.loginUrl}\n` +
        `Temporary password: ${args.temporaryPassword}\n\n` +
        "Please sign in and change this password immediately.\n",
    });
  } catch (err) {
    console.warn(
      "[partner] customer admin reset email failed (non-fatal):",
      (err as Error).message,
    );
  }
}

function countsByTenant<T extends { tenantId: string }>(
  rows: T[],
  nameById: Map<string, string>,
) {
  const map = new Map<string, number>();
  for (const r of rows) {
    map.set(r.tenantId, (map.get(r.tenantId) ?? 0) + 1);
  }
  return Array.from(map.entries())
    .map(([tenantId, count]) => ({
      tenantId,
      tenantName: nameById.get(tenantId) ?? "(unknown)",
      count,
    }))
    .sort((a, b) => b.count - a.count);
}

function tenantLimitDataFromPlan(plan: {
  messageQuota: number;
  contactLimit: number;
  agentLimit: number;
  aiCreditsPerMonth: number;
  campaignLimit: number;
}) {
  return {
    contactLimit: plan.contactLimit,
    agentLimit: plan.agentLimit,
    aiCreditsPerMonth: plan.aiCreditsPerMonth,
    campaignLimit: plan.campaignLimit,
  };
}

// GET /api/v1/partner/plans
//
// Partner onboarding uses the same SuperAdmin-managed plan catalog as the
// public pricing page. This keeps reseller-created customers on the same
// limits, campaign quotas, AI credits, and billing cycles shown elsewhere.
// The lifetime sale is for direct customers; partner accounts are charged by the year.
router.get(
  "/plans",
  requirePermission(Permissions.CLIENT_CREATE),
  requirePartnerCapability(PartnerCapabilities.PORTFOLIO_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      await assertPartnerTenant(req.tenantId!);
      const plans = await prisma.plan.findMany({
        where: notLifetime,
        orderBy: [{ priceInPaisa: "asc" }, { name: "asc" }],
      });

      res.json({
        success: true,
        data: plans.map(publicPlan).filter(Boolean),
      });
    } catch (err) {
      next(err);
    }
  },
);

const dashboardQuerySchema = z.object({ period: z.enum(PARTNER_USAGE_PERIODS).optional() });

// GET /api/v1/partner/dashboard. A period explicitly opts into the usage breakdown.
router.get(
  "/dashboard",
  requirePartnerCapability(PartnerCapabilities.PORTFOLIO_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const { period } = dashboardQuerySchema.parse(req.query);
      const partner = await assertPartnerTenant(req.tenantId!);
      const childIds = (
        await prisma.tenant.findMany({
          where: childTenantWhere(partner.id),
          select: { id: true },
        })
      ).map((t) => t.id);

      const now = new Date();

      const [
        customerCount,
        activeCustomers,
        contacts,
        usage,
        wallet,
        pendingTasks,
        activeSubscriptions,
      ] = await Promise.all([
        prisma.tenant.count({ where: currentCustomerWhere(partner.id) }),
        prisma.tenant.count({
          where: {
            ...childTenantWhere(partner.id),
            status: TenantStatus.ACTIVE,
          },
        }),
        childIds.length
          ? prisma.contact.count({ where: { tenantId: { in: childIds } } })
          : 0,
        getPartnerDashboardUsage(childIds, period, now),
        prisma.wallet.findFirst({
          where: { tenantId: partner.id, ...(period ? { type: WalletType.PARTNER_CREDIT } : {}) },
          select: { balanceCredits: true, creditLimit: true },
        }),
        prisma.demoTenant.count({
          where: {
            createdByPartnerId: partner.id,
            expiresAt: {
              ...(period ? { gt: now } : {}),
              lte: new Date(now.getTime() + 7 * 86_400_000),
            },
          },
        }),
        childIds.length
          ? prisma.subscription.findMany({
              where: {
                tenantId: { in: childIds },
                status: SubscriptionStatus.ACTIVE,
                tenant: { status: { not: TenantStatus.DELETED } },
              },
              orderBy: { updatedAt: "desc" },
              select: {
                tenantId: true,
                updatedAt: true,
                plan: {
                  select: {
                    id: true,
                    name: true,
                    displayName: true,
                    priceInPaisa: true,
                    billingCycle: true,
                  },
                },
              },
            })
          : [],
      ]);
      const billing = summarizePartnerBilling(
        activeSubscriptions.map((subscription) => ({
          tenantId: subscription.tenantId,
          planId: subscription.plan.id,
          planName: subscription.plan.name,
          displayName: subscription.plan.displayName,
          priceInPaisa: subscription.plan.priceInPaisa,
          billingCycle: subscription.plan.billingCycle,
          updatedAt: subscription.updatedAt,
        })),
        {
          partnerMarginEnabled: partner.partnerMarginEnabled,
          partnerMarginBps: Number(
            process.env.PARTNER_MARGIN_BPS ?? DEFAULT_PARTNER_MARGIN_BPS,
          ),
        },
      );

      res.json({
        success: true,
        data: {
          partnerName: partner.name,
          customers: customerCount,
          activeCustomers,
          contacts,
          ...(period
            ? { usage: { period, ...usage } }
            : { messagesMonth: usage.messages, aiCostInCentsThisMonth: usage.aiCostInCents }),
          walletBalanceCredits: wallet?.balanceCredits ?? 0,
          creditLimitCredits: wallet?.creditLimit ?? 0,
          demosExpiringSoon: pendingTasks,
          ...billing,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

// GET /api/v1/partner/customers
router.get(
  "/customers",
  requirePermission(Permissions.CLIENT_CREATE),
  requirePartnerCapability(PartnerCapabilities.PORTFOLIO_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const partner = await assertPartnerTenant(req.tenantId!);
      const q = z
        .object({
          page: z.coerce.number().int().min(1).default(1),
          limit: z.coerce.number().int().min(1).max(100).default(20),
          search: z.string().trim().min(1).max(80).optional(),
        })
        .parse(req.query);

      const where = {
        ...currentCustomerWhere(partner.id),
        ...(q.search
          ? {
              OR: [
                { name: { contains: q.search, mode: "insensitive" as const } },
                {
                  users: {
                    some: {
                      role: UserRole.BUSINESS_ADMIN,
                      status: { not: UserStatus.DELETED },
                      OR: [
                        {
                          name: {
                            contains: q.search,
                            mode: "insensitive" as const,
                          },
                        },
                        {
                          email: {
                            contains: q.search,
                            mode: "insensitive" as const,
                          },
                        },
                      ],
                    },
                  },
                },
              ],
            }
          : {}),
      };

      const [total, items] = await prisma.$transaction([
        prisma.tenant.count({ where }),
        prisma.tenant.findMany({
          where,
          skip: (q.page - 1) * q.limit,
          take: q.limit,
          orderBy: { createdAt: "desc" },
          select: {
            ...customerPortfolioSelect,
            users: {
              where: {
                role: UserRole.BUSINESS_ADMIN,
                status: { not: UserStatus.DELETED },
              },
              orderBy: { createdAt: "asc" },
              take: 1,
              select: customerAdminSelect,
            },
          },
        }),
      ]);
      const customerLoginUrl = await resolveCustomerLoginUrls(partner, items.map(({ id }) => id));

      res.json({
        success: true,
        data: items.map(({ users, ...tenant }) => ({
          ...tenant,
          primaryAdmin: users[0] ?? null,
          loginUrl: customerLoginUrl(tenant.id),
        })),
        pagination: {
          page: q.page,
          limit: q.limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / q.limit)),
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

// GET /api/v1/partner/customer-health
router.get(
  "/customer-health",
  requirePermission(Permissions.CLIENT_CREATE),
  requirePartnerCapability(PartnerCapabilities.PORTFOLIO_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const partner = await assertPartnerTenant(req.tenantId!);
      const query = z
        .object({
          refresh: queryBoolean().default(false),
          limit: z.coerce.number().int().min(1).max(100).default(25),
        })
        .parse(req.query);

      const rows = await listPartnerCustomerHealth({
        partnerTenantId: partner.id,
        refresh: query.refresh,
        limit: query.limit,
      });
      res.json({ success: true, data: rows });
    } catch (err) {
      next(err);
    }
  },
);

// GET /api/v1/partner/assistant/summary
//
// AI Partner Assistant — portfolio-wide summary. Reuses today's
// CustomerHealthScore rows for the partner's customers (no forced
// recompute) and calls Claude for headline + top-3 actions. Falls
// back to a deterministic summary on LLM failure. Billed to the
// partner tenant.
router.get(
  "/assistant/summary",
  requirePermission(Permissions.CLIENT_CREATE),
  requirePartnerCapability(PartnerCapabilities.PORTFOLIO_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const partner = await assertPartnerTenant(req.tenantId!);
      const summary = await runPartnerAssistantSummary(partner.id);
      res.json({ success: true, data: summary });
    } catch (err) {
      next(err);
    }
  },
);

// GET /api/v1/partner/revenue-autopilot
//
// Revenue Autopilot (PRD-v2 §8). Returns prioritized upsell / expansion
// recommendations across the partner's customer book — generate-only,
// no auto-action. Same generate-then-approve discipline as the
// proposal / win-back / domain-explainer surfaces.
router.get(
  "/revenue-autopilot",
  requirePermission(Permissions.CLIENT_CREATE),
  requirePartnerCapability(PartnerCapabilities.PORTFOLIO_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const partner = await assertPartnerTenant(req.tenantId!);
      const summary = await runRevenueAutopilot(partner.id);
      res.json({ success: true, data: summary });
    } catch (err) {
      next(err);
    }
  },
);

// GET /api/v1/partner/domains/health — snapshot of every white-label
// domain owned by this partner with its most recent health samples and
// the current failing streak. Powers the partner's domain health card.
router.get(
  "/domains/health",
  requirePermission(Permissions.CLIENT_CREATE),
  requirePartnerCapability(PartnerCapabilities.BRANDING_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const partner = await assertPartnerTenant(req.tenantId!);
      const rows = await listPartnerDomainHealth({
        partnerTenantId: partner.id,
      });
      res.json({ success: true, data: rows });
    } catch (err) {
      next(err);
    }
  },
);

// GET /api/v1/partner/domains/health/last-run — when did the scheduled
// BullMQ-backed domain health scan last fire and what did it find. Reads
// BullMQ's own completed-jobs storage (ADR-040 pattern). Useful for a
// partner verifying the monitor is alive after a redeploy or long quiet
// stretch — the "Refresh now" button below runs a one-off, but only the
// scheduled tick gives evidence the monitor is healthy.
router.get(
  "/domains/health/last-run",
  requirePermission(Permissions.CLIENT_CREATE),
  requirePartnerCapability(PartnerCapabilities.BRANDING_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      await assertPartnerTenant(req.tenantId!);
      const lastRun = await getLastDomainHealthScan();
      res.json({ success: true, data: lastRun ? { ranAt: lastRun.ranAt } : null });
    } catch (err) {
      next(err);
    }
  },
);

// POST /api/v1/partner/domains/health/refresh — force one scan tick now.
// Useful for a partner who just fixed a DNS record and wants to recheck
// the domains their account manages before the next worker run.
router.post(
  "/domains/health/refresh",
  requirePermission(Permissions.CLIENT_CREATE),
  requirePartnerCapability(PartnerCapabilities.BRANDING_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const partner = await assertPartnerTenant(req.tenantId!);
      const result = await scanDomainHealth(partner.id);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

// POST /api/v1/partner/domains/:domainId/explain
//
// LLM-written diagnosis + ordered fix steps for one failing domain.
// Generate-only — never writes back, never sends a message. Falls back
// to a deterministic per-outcome playbook so the panel is never empty.
// Billed to the partner tenant. Healthy / unknown domains short-circuit
// the LLM call and just return the fallback.
router.post(
  "/domains/:domainId/explain",
  requirePermission(Permissions.CLIENT_CREATE),
  requirePartnerCapability(PartnerCapabilities.BRANDING_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const partner = await assertPartnerTenant(req.tenantId!);
      const result = await explainDomainError({
        partnerTenantId: partner.id,
        domainId: req.params.domainId,
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

const createCustomerSchema = z.object({
  name: z.string().trim().min(1).max(120),
  adminEmail: z.string().trim().email().toLowerCase(),
  adminName: z.string().trim().min(1).max(120),
  adminPassword: z.string().min(8),
  planId: z.string().cuid().optional(),
  messageQuotaPerMonth: z.number().int().positive().optional(),
  contactLimit: z.number().int().positive().optional(),
  agentLimit: z.number().int().positive().optional(),
  // PDF §5 industry pack — drives the seeded templates + campaign +
  // chatbot. Free-form so the partner can type anything; resolveIndustryPack
  // normalizes aliases (e.g. "spa" → "salon") and falls back to "generic".
  industry: z.string().min(1).max(80).optional(),
  // When false, partner explicitly opts out of the seeded content
  // (useful for partners migrating customers from another system).
  seedStarterPack: z.boolean().default(true),
  // Corrected Billing §4 — per-customer provider ownership + credit source.
  // Optional: when omitted we fall back to the safe default for the
  // partner's model (defaultCustomerConfigFor). When supplied they're
  // validated against the partner's model via assertValidPartnerModelConfig.
  providerOwnership: z.nativeEnum(ProviderOwnership).optional(),
  creditSource: z.nativeEnum(CreditSource).optional(),
});

const changeCustomerPlanSchema = z.object({
  planId: z.string().cuid(),
});

const changeCustomerStatusSchema = z.object({
  status: z.enum([TenantStatus.ACTIVE, TenantStatus.SUSPENDED]),
});

// POST /api/v1/partner/customers
router.post(
  "/customers",
  requirePermission(Permissions.CLIENT_CREATE),
  requirePartnerCapability(PartnerCapabilities.PORTFOLIO_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const partner = await assertPartnerTenant(req.tenantId!);
      const body = createCustomerSchema.parse(req.body);
      const selectedPlan = body.planId
        ? await prisma.plan.findFirst({ where: { id: body.planId, ...notLifetime } })
        : null;
      if (body.planId && !selectedPlan) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Plan not found.");
      }

      const [passwordHash, customerLoginUrl] = await Promise.all([
        authService.hashPassword(body.adminPassword),
        resolveCustomerLoginUrls(partner),
      ]);
      const loginUrl = customerLoginUrl();
      const industry: CustomerIndustry = resolveIndustryPack(body.industry);

      // Corrected Billing §4: resolve the customer's provider ownership +
      // credit source against the partner's model. The model lives on the
      // partner tenant; if a legacy partner has none recorded, treat it as
      // a RESELLER (NexaFlow-owned provider) — the most conservative model.
      const partnerModel: PartnerModel =
        partner.partnerModel ?? PartnerModel.RESELLER;
      const fallback = defaultCustomerConfigFor(partnerModel);
      const providerOwnership =
        body.providerOwnership ?? fallback.providerOwnership;
      const creditSource = body.creditSource ?? fallback.creditSource;
      assertValidPartnerModelConfig({
        partnerModel,
        providerOwnership,
        creditSource,
        partnerMarginEnabled: partner.partnerMarginEnabled,
      });

      const created = await prisma.$transaction(async (tx) => {
        const currentPartner = await tx.tenant.findFirst({
          where: { id: partner.id, type: TenantType.WHITE_LABEL, status: TenantStatus.ACTIVE },
          select: firstTermPaymentSelect,
        });
        if (!currentPartner) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "An active partner workspace is required.");
        assertPartnerFirstTermPaid(currentPartner);
        // Login resolves accounts by email. Keep the existence check and the
        // customer/admin inserts in the same serializable transaction.
        const existing = await tx.user.findFirst({
          where: { email: body.adminEmail },
          select: { id: true },
        });
        if (existing) throw new ApiError(ErrorCodes.CONFLICT, 409, "Admin email already in use.");

        const subscriptionStart = new Date();
        const tenant = await tx.tenant.create({
          data: {
            name: body.name,
            type: TenantType.BUSINESS,
            status: TenantStatus.ACTIVE,
            parentTenantId: partner.id,
            ...(selectedPlan
              ? tenantLimitDataFromPlan(selectedPlan)
              : {
                  messageQuotaPerMonth: body.messageQuotaPerMonth ?? 1_000_000,
                  contactLimit: body.contactLimit ?? 1_000,
                  agentLimit: body.agentLimit ?? 5,
                  aiCreditsPerMonth: 500,
                }),
            providerOwnership,
            creditSource,
          },
          select: customerTenantSelect,
        });
        const admin = await tx.user.create({
          data: {
            email: body.adminEmail,
            name: body.adminName,
            password: passwordHash,
            role: UserRole.BUSINESS_ADMIN,
            status: UserStatus.ACTIVE,
            tenantId: tenant.id,
            emailVerified: new Date(),
          },
          select: customerAdminSelect,
        });

        // PDF §5: industry workflow templates + first WhatsApp campaign
        // + demo chatbot flow. Inside the same transaction so the
        // customer is never half-created.
        let starter: {
          templateIds: string[];
          campaignId: string;
          chatbotFlowId: string;
        } | null = null;
        if (body.seedStarterPack) {
          starter = await seedStarterTemplatesAndCampaign(
            tx,
            tenant.id,
            industry,
          );
        }

        // Partners on a tier start every new customer as a capped trial; the
        // paid year begins when they activate it (charged to their wallet).
        const trial = selectedPlan ? await trialSubscriptionFields(tx, partner.id, subscriptionStart) : null;
        const subscription = selectedPlan
          ? await tx.subscription.create({
              data: {
                tenantId: tenant.id,
                planId: selectedPlan.id,
                status: SubscriptionStatus.ACTIVE,
                currentPeriodStart: subscriptionStart,
                currentPeriodEnd: planPeriodEnd(
                  subscriptionStart,
                  selectedPlan.billingCycle,
                ),
                ...(trial ?? {}),
              },
              select: customerSubscriptionSelect,
            })
          : null;

        const activationDueAt = await recordPartnerActivationDeadline(tx, partner.id, tenant.id, subscriptionStart);
        return { tenant: { ...tenant, ...(activationDueAt ? { partnerActivationDueAt: activationDueAt } : {}) }, admin, starter, subscription };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

      // Invite email is fire-and-forget — runs outside the tx so a
      // transient SMTP failure can't roll back the customer create.
      // The partner can always re-send via the user-invite path.
      void sendInviteEmail({
        toEmail: body.adminEmail,
        toName: body.adminName,
        customerWorkspaceName: created.tenant.name,
        loginUrl,
        tenantId: created.tenant.id,
        hasStarterPack: created.starter !== null,
      });

      await logAudit({
        tenantId: partner.id,
        userId: req.userId!,
        action: "CREATE",
        resource: "PartnerCustomer",
        resourceId: created.tenant.id,
        newValues: {
          name: created.tenant.name,
          parentTenantId: partner.id,
          industry,
          selectedPlanId: selectedPlan?.id ?? null,
          selectedPlanName: selectedPlan?.name ?? null,
          selectedPlanDisplayName: selectedPlan?.displayName ?? null,
          activationDueAt: created.tenant.partnerActivationDueAt,
          partnerModel,
          providerOwnership,
          creditSource,
          seededTemplates: created.starter?.templateIds.length ?? 0,
          seededCampaignId: created.starter?.campaignId ?? null,
          seededChatbotFlowId: created.starter?.chatbotFlowId ?? null,
        },
        ...extractRequestMeta(req),
      });

      res.status(201).json({ success: true, data: { ...created, industry, loginUrl } });
    } catch (err) {
      next(customerWriteError(err));
    }
  },
);

// ---------------------------------------------------------------------------
// Partner programme: tier status, activation, renewal and charges
// ---------------------------------------------------------------------------

router.get("/program/managed-subdomain", requirePartnerCapability(PartnerCapabilities.PORTFOLIO_MANAGE), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const data = await getManagedResellerSubdomain(req.tenantId!);
    res.setHeader("Cache-Control", "private, no-store");
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post("/program/managed-subdomain", requirePartnerCapability(PartnerCapabilities.PORTFOLIO_MANAGE), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    if (req.actorUserId || req.impersonating) {
      throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Use your own partner account to reserve a subdomain.");
    }
    const data = await reserveManagedResellerSubdomain(req.tenantId!, {
      userId: req.userId!,
      ...extractRequestMeta(req),
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get("/pricing-catalog", requirePartnerCapability(PartnerCapabilities.FINANCE_MANAGE), requirePermission(Permissions.BILLING_VIEW), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const partner = await assertPartnerTenant(req.tenantId!);
    res.json({ success: true, data: await getPartnerPricingCatalog(partner) });
  } catch (err) {
    next(err);
  }
});

router.get("/program", requirePartnerCapability(PartnerCapabilities.FINANCE_MANAGE), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const partner = await assertPartnerTenant(req.tenantId!);
    const program = await getPartnerProgramStatus(partner.id);
    res.json({ success: true, data: { ...program, paidWhiteLabelSetupAvailable: paidWhiteLabelSetupAvailable() } });
  } catch (err) {
    next(err);
  }
});

router.get("/account-charges", requirePartnerCapability(PartnerCapabilities.FINANCE_MANAGE), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const partner = await assertPartnerTenant(req.tenantId!);
    res.json({ success: true, data: await listPartnerCharges(partner.id) });
  } catch (err) {
    next(err);
  }
});

router.post("/program/account-bundles", requirePartnerCapability(PartnerCapabilities.FINANCE_MANAGE), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const partner = await assertPartnerTenant(req.tenantId!);
    const body = z.object({ bundleId: z.string().cuid(), idempotencyKey: z.string().trim().min(8).max(120),
      expectedPricePaise: z.number().int().positive().max(1_000_000_000), expectedQuantity: z.number().int().positive().max(1_000_000) }).strict().parse(req.body);
    const result = await purchasePartnerAccountBundle(partner.id, body, req.userId!);
    res.status(result.replayed ? 200 : 201).json({ success: true, data: result });
  } catch (error) { next(error); }
});

const tierFeePaymentBody = z.union([
  z.object({
    tierId: z.string().cuid(),
    amountPaise: z.number().int().positive().max(1_000_000_000),
    termMonths: z.number().int().positive().max(120),
    paidUntil: z.string().datetime({ offset: true }).pipe(z.coerce.date()).nullable(),
  }).strict(),
  z.object({}).strict().transform(() => undefined),
]);

router.post("/program/pay-tier-fee", requirePartnerCapability(PartnerCapabilities.FINANCE_MANAGE), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const quote = tierFeePaymentBody.parse(req.body ?? {});
    if (!quote) throw new ApiError(ErrorCodes.CONFLICT, 409, "Refresh your partner plan and review the current price and term before paying.");
    const partner = await assertPartnerTenant(req.tenantId!);
    const result = await payTierFee(partner.id, req.userId, undefined, quote);
    await logAudit({
      tenantId: partner.id, userId: req.userId!, action: "UPDATE", resource: "PartnerTierFee", resourceId: partner.id,
      newValues: result, ...extractRequestMeta(req),
    });
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

// Which plan sign-ups on the partner's domain start their trial on.
router.get("/program/signup-plan", requirePartnerCapability(PartnerCapabilities.PORTFOLIO_MANAGE), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const partner = await assertPartnerTenant(req.tenantId!);
    const [row, effective, plans] = await Promise.all([
      prisma.tenant.findUnique({ where: { id: partner.id }, select: { partnerSignupPlanId: true } }),
      signupPlanFor(partner.id),
      prisma.plan.findMany({ where: notLifetime, orderBy: [{ priceInPaisa: "asc" }, { name: "asc" }], select: { id: true, displayName: true, partnerLevel: true } }),
    ]);
    res.json({ success: true, data: { chosenPlanId: row?.partnerSignupPlanId ?? null, effectivePlanId: effective?.id ?? null, plans } });
  } catch (err) {
    next(err);
  }
});

router.put("/program/signup-plan", requirePartnerCapability(PartnerCapabilities.PORTFOLIO_MANAGE), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const partner = await assertPartnerTenant(req.tenantId!);
    const { planId } = z.object({ planId: z.string().min(1).max(40).nullable() }).strict().parse(req.body);
    if (planId && !(await prisma.plan.findFirst({ where: { id: planId, ...notLifetime }, select: { id: true } }))) {
      throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Plan not found.");
    }
    await prisma.tenant.update({ where: { id: partner.id }, data: { partnerSignupPlanId: planId } });
    await logAudit({ tenantId: partner.id, userId: req.userId!, action: "UPDATE", resource: "PartnerSignupPlan", resourceId: partner.id, newValues: { planId }, ...extractRequestMeta(req) });
    res.json({ success: true, data: { chosenPlanId: planId } });
  } catch (err) {
    next(err);
  }
});

// Referral link and the customers who signed up through it.
router.get("/referrals", requirePartnerCapability(PartnerCapabilities.FINANCE_MANAGE), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const partner = await assertPartnerTenant(req.tenantId!);
    res.json({ success: true, data: await getReferralOverview(partner.id, signupWebOrigin()) });
  } catch (err) {
    next(err);
  }
});

const yearlyCustomerAccountApproval = z.object({
  expectedQuote: z.object({
    subscriptionId: z.string().cuid(),
    planId: z.string().cuid(),
    currentPeriodEnd: z.string().datetime(),
    level: z.enum(["BASIC", "FULL"]),
    chargedPaise: z.number().int().min(0).max(2_147_483_647),
    funding: z.enum(["INCLUDED", "PREPAID", "WALLET", "NO_CHARGE"]),
  }).strict().optional(),
});

for (const action of ["activate", "renew"] as const) {
  router.route(`/customers/:customerId/${action}`).all(
    requirePermission(Permissions.CLIENT_CREATE),
    requirePartnerCapability(PartnerCapabilities.PORTFOLIO_MANAGE),
    requirePartnerCapability(PartnerCapabilities.FINANCE_MANAGE),
  ).get(async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const partner = await assertPartnerTenant(req.tenantId!);
      const review = await reviewYearlyCustomerAccount(partner.id, req.params.customerId, action);
      res.setHeader("Cache-Control", "private, no-store");
      res.json({ success: true, data: review });
    } catch (err) {
      next(err);
    }
  }).post(
    async (req: RequestWithAuth, res: Response, next: NextFunction) => {
      try {
        const partner = await assertPartnerTenant(req.tenantId!);
        const approval = yearlyCustomerAccountApproval.parse(req.body ?? {});
        const result = action === "activate"
          ? await activateCustomerAccount(partner.id, req.params.customerId, req.userId, undefined, approval)
          : await renewCustomerAccount(partner.id, req.params.customerId, req.userId, undefined, approval);
        await logAudit({
          tenantId: partner.id, userId: req.userId!, action: "UPDATE", resource: "PartnerCustomerAccount",
          resourceId: req.params.customerId,
          newValues: {
            action, chargeId: result.charge.id, chargedPaise: result.charge.chargedPaise, free: result.charge.free,
            level: result.charge.level, periodEnd: result.subscription.currentPeriodEnd,
          },
          ...extractRequestMeta(req),
        });
        res.json({ success: true, data: result });
      } catch (err) {
        next(err);
      }
    },
  );
}

// PATCH /api/v1/partner/customers/:customerId/plan
//
// Lets a partner move one of their child business tenants onto a different
// SuperAdmin-managed plan. Active subscriptions are mutually exclusive; the
// new plan's limits are applied to the tenant immediately.
router.patch(
  "/customers/:customerId/plan",
  requirePermission(Permissions.CLIENT_CREATE),
  requirePartnerCapability(PartnerCapabilities.PORTFOLIO_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const partner = await assertPartnerTenant(req.tenantId!);
      const body = changeCustomerPlanSchema.parse(req.body);

      const start = new Date();
      const updated = await prisma.$transaction(async (tx) => {
        await lockTenantPlans(tx, req.params.customerId);
        const customerWhere = { id: req.params.customerId, ...currentCustomerWhere(partner.id) };
        const customer = await tx.tenant.findFirst({
          where: customerWhere,
          select: customerPortfolioSelect,
        });
        if (!customer) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Customer not found.");
        const plan = await tx.plan.findFirst({ where: { id: body.planId, ...notLifetime } });
        if (!plan) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Plan not found.");

        const activeSubscription = customer.subscriptions[0] ?? null;
        const oldLimits = {
          messageQuotaPerMonth: customer.messageQuotaPerMonth,
          contactLimit: customer.contactLimit,
          agentLimit: customer.agentLimit,
          aiCreditsPerMonth: customer.aiCreditsPerMonth,
          campaignLimit: customer.campaignLimit,
        };
        const newLimits = tenantLimitDataFromPlan(plan);
        let subscription = activeSubscription;

        // Tier partners keep the current trial or paid period on the new plan;
        // a paid basic → full move is charged pro rata to the partner wallet.
        const keptPeriod = activeSubscription?.planId !== plan.id
          ? await planChangeForTierPartner(tx, {
              partnerTenantId: partner.id, customerTenantId: customer.id,
              current: activeSubscription, newPlan: plan, actorUserId: req.userId, now: start,
              canCharge: partnerRoleHasCapability(req.partnerRole, PartnerCapabilities.FINANCE_MANAGE),
            })
          : null;

        if (activeSubscription?.planId !== plan.id) {
          await tx.subscription.updateMany({
            where: {
              tenantId: customer.id,
              status: SubscriptionStatus.ACTIVE,
            },
            data: {
              status: SubscriptionStatus.CANCELLED,
              cancelledAt: start,
            },
          });

          subscription = await tx.subscription.create({
            data: {
              tenantId: customer.id,
              planId: plan.id,
              status: SubscriptionStatus.ACTIVE,
              currentPeriodStart: start,
              currentPeriodEnd: planPeriodEnd(
                start,
                plan.billingCycle,
              ),
              ...(keptPeriod ?? {}),
            },
            select: customerSubscriptionSelect,
          });
        }

        const tenant = await tx.tenant.update({
          where: customerWhere,
          data: newLimits,
          select: customerPortfolioSelect,
        });

        return { tenant, subscription, activeSubscription, plan, oldLimits, newLimits };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      const { tenant, activeSubscription, plan, oldLimits, newLimits } = updated;

      await logAudit({
        tenantId: partner.id,
        userId: req.userId!,
        action: "UPDATE",
        resource: "PartnerCustomerPlan",
        resourceId: tenant.id,
        oldValues: {
          customerName: tenant.name,
          planId: activeSubscription?.planId ?? null,
          planName: activeSubscription?.plan?.name ?? null,
          planDisplayName: activeSubscription?.plan?.displayName ?? null,
          limits: oldLimits,
        },
        newValues: {
          customerName: tenant.name,
          planId: plan.id,
          planName: plan.name,
          planDisplayName: plan.displayName,
          subscriptionId: updated.subscription?.id ?? null,
          limits: newLimits,
        },
        ...extractRequestMeta(req),
      });

      res.json({ success: true, data: tenant });
    } catch (err) {
      next(customerWriteError(err));
    }
  },
);

// PATCH /api/v1/partner/customers/:customerId/status
//
// Lets a partner pause or reactivate one of their own child business
// workspaces without giving them destructive delete access.
router.patch(
  "/customers/:customerId/status",
  requirePermission(Permissions.CLIENT_CREATE),
  requirePartnerCapability(PartnerCapabilities.PORTFOLIO_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const partner = await assertPartnerTenant(req.tenantId!);
      const body = changeCustomerStatusSchema.parse(req.body);
      const { customer, updated, members } = await prisma.$transaction(async (tx) => {
        await lockTenantPlans(tx, req.params.customerId);
        const where = { id: req.params.customerId, ...childTenantWhere(partner.id) };
        const customer = await tx.tenant.findFirst({ where, select: customerPortfolioSelect });
        if (!customer) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Customer not found.");
        if (customer.status === TenantStatus.DELETED) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Customer not found.");
        if (body.status === TenantStatus.ACTIVE && customer.status === TenantStatus.SUSPENDED && !customer.partnerActivationSuspendedAt) {
          // A suspension by the platform can only be lifted by the platform.
          if (await suspendedByPlatform(tx, customer.id)) {
            throw new ApiError(ErrorCodes.FORBIDDEN, 403, "The platform team suspended this customer. Contact support to restore access.");
          }
        }
        if (customer.status === body.status && !customer.partnerActivationSuspendedAt) return { customer, updated: customer, members: [] };
        let clearDeadline = false;
        if (body.status === TenantStatus.ACTIVE && customer.partnerActivationSuspendedAt) {
          const policy = await tx.tenant.findFirst({ where: { id: partner.id, partnerTier: { is: { unpaidActivationEnabled: true } } }, select: { id: true } });
          const paid = await tx.subscription.findFirst({ where: { tenantId: customer.id, status: SubscriptionStatus.ACTIVE, isTrial: false, currentPeriodEnd: { gt: new Date() } }, select: { id: true } });
          if (policy && !paid) throw new ApiError(ErrorCodes.CONFLICT, 409, "Activate or renew this unpaid account before restoring access.");
          clearDeadline = !policy;
        }

        const updated = await tx.tenant.update({
          where,
          data: { status: body.status, partnerActivationSuspendedAt: null, ...(clearDeadline ? { partnerActivationDueAt: null } : {}) },
          select: customerPortfolioSelect,
        });
        const members = await tx.user.findMany({ where: { tenantId: customer.id }, select: { id: true } });
        return { customer, updated, members };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

      if (customer.status !== body.status || customer.partnerActivationSuspendedAt) {
        await Promise.all(members.map(({ id }) => invalidateAuthContext(id)));
        await logAudit({
          tenantId: partner.id,
          userId: req.userId!,
          action: "UPDATE",
          resource: "PartnerCustomerStatus",
          resourceId: customer.id,
          oldValues: {
            customerName: customer.name,
            status: customer.status,
          },
          newValues: {
            customerName: updated.name,
            status: updated.status,
          },
          ...extractRequestMeta(req),
        });
      }

      res.json({ success: true, data: updated });
    } catch (err) {
      next(customerWriteError(err));
    }
  },
);

// POST /api/v1/partner/customers/:customerId/admin-reset
//
// Emergency customer access recovery for partners. The generated
// password is returned once and emailed best-effort; it is never stored
// in plaintext.
router.post(
  "/customers/:customerId/admin-reset",
  requirePermission(Permissions.CLIENT_CREATE),
  requirePartnerCapability(PartnerCapabilities.PORTFOLIO_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const partner = await assertPartnerTenant(req.tenantId!);

      const customer = await prisma.tenant.findFirst({
        where: {
          id: req.params.customerId,
          ...currentCustomerWhere(partner.id),
        },
        select: {
          id: true,
          name: true,
          status: true,
        },
      });

      if (!customer) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Customer not found.");
      }

      const admin = await prisma.user.findFirst({
        where: {
          tenantId: customer.id,
          role: UserRole.BUSINESS_ADMIN,
          status: { not: UserStatus.DELETED },
        },
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          email: true,
          name: true,
          status: true,
          emailVerified: true,
          lastLoginAt: true,
        },
      });

      if (!admin) {
        throw new ApiError(
          ErrorCodes.NOT_FOUND,
          404,
          "No business admin found for this customer.",
        );
      }

      const temporaryPassword = generateTemporaryPassword();
      const [passwordHash, customerLoginUrl] = await Promise.all([
        authService.hashPassword(temporaryPassword),
        resolveCustomerLoginUrls(partner, [customer.id]),
      ]);
      const loginUrl = customerLoginUrl(customer.id);
      const updatedAdmin = await prisma.user.update({
        where: { id: admin.id, tenantId: customer.id, role: UserRole.BUSINESS_ADMIN },
        data: {
          password: passwordHash,
          authSessionVersion: { increment: 1 },
          status: UserStatus.ACTIVE,
          emailVerified: new Date(),
        },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          status: true,
          emailVerified: true,
          lastLoginAt: true,
          authSessionVersion: true,
        },
      });
      const { authSessionVersion, ...publicAdmin } = updatedAdmin;
      disconnectAccountSessionVersion(updatedAdmin.id, authSessionVersion - 1);
      await invalidateAuthContext(updatedAdmin.id);
      await clearTrustedDevices(updatedAdmin.id);

      void sendCustomerAdminResetEmail({
        toEmail: updatedAdmin.email,
        toName: updatedAdmin.name,
        customerWorkspaceName: customer.name,
        loginUrl,
        temporaryPassword,
        tenantId: customer.id,
      });

      await logAudit({
        tenantId: partner.id,
        userId: req.userId!,
        action: "UPDATE",
        resource: "PartnerCustomerAdminAccess",
        resourceId: updatedAdmin.id,
        oldValues: {
          customerId: customer.id,
          customerName: customer.name,
          adminEmail: admin.email,
          adminStatus: admin.status,
          emailVerified: admin.emailVerified,
        },
        newValues: {
          customerId: customer.id,
          customerName: customer.name,
          adminEmail: updatedAdmin.email,
          adminStatus: updatedAdmin.status,
          emailVerified: updatedAdmin.emailVerified,
          temporaryPasswordReturned: true,
        },
        ...extractRequestMeta(req),
      });

      res.json({
        success: true,
        data: {
          admin: publicAdmin,
          loginUrl,
          temporaryPassword,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

// GET /api/v1/partner/team — Owner-only (team management, T-030b).
router.get(
  "/team",
  requirePermission(Permissions.TEAM_MANAGE),
  requirePartnerRole("OWNER"),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      await assertPartnerTenant(req.tenantId!);
      const users = await prisma.user.findMany({
        where: { tenantId: req.tenantId, role: UserRole.WHITE_LABEL_ADMIN, status: { not: UserStatus.DELETED } },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          partnerRole: true,
          status: true,
          lastLoginAt: true,
          createdAt: true,
        },
      });
      res.json({ success: true, data: users });
    } catch (err) {
      next(err);
    }
  },
);

const inviteSchema = z.object({
  email: z.string().trim().email().max(160),
  name: z.string().trim().min(1).max(120),
  password: z.string().min(8).max(128),
  // Partner sub-role (T-030b). Platform role stays WHITE_LABEL_ADMIN for all
  // members; partnerRole is the finer tier. Default STAFF (least privilege).
  partnerRole: z.enum(["OWNER", "ADMIN", "STAFF"]).default("STAFF"),
});

const activePartnerOwner = {
  role: UserRole.WHITE_LABEL_ADMIN,
  status: UserStatus.ACTIVE,
  OR: [{ partnerRole: "OWNER" }, { partnerRole: null }],
} satisfies Prisma.UserWhereInput;

async function assertCurrentPartnerOwner(tx: Prisma.TransactionClient, tenantId: string, actorId: string) {
  const actor = await tx.user.findFirst({
    where: { id: actorId, tenantId, ...activePartnerOwner },
    select: { id: true },
  });
  if (!actor) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "An active partner owner is required to manage the team.");
}

async function assertAnotherPartnerOwner(tx: Prisma.TransactionClient, tenantId: string, memberId: string, message: string) {
  const count = await tx.user.count({ where: { tenantId, id: { not: memberId }, ...activePartnerOwner } });
  if (count === 0) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, message);
}

function teamWriteError(error: unknown): unknown {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
    return new ApiError(ErrorCodes.CONFLICT, 409, "The team changed concurrently. Refresh and try again.");
  }
  return error;
}

// POST /api/v1/partner/team — Owner-only.
router.post(
  "/team",
  requirePermission(Permissions.TEAM_MANAGE),
  requirePartnerRole("OWNER"),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      await assertPartnerTenant(req.tenantId!);
      const body = inviteSchema.parse(req.body);
      // Someone removed from this team earlier can be added back.
      const removedMember = { tenantId: req.tenantId!, role: UserRole.WHITE_LABEL_ADMIN, status: UserStatus.DELETED };
      const existing = await prisma.user.findFirst({
        where: { email: body.email.toLowerCase(), NOT: removedMember },
        select: { id: true },
      });
      if (existing) {
        throw new ApiError(
          ErrorCodes.CONFLICT,
          409,
          "Email already registered.",
        );
      }
      const passwordHash = await authService.hashPassword(body.password);
      const user = await prisma.user.upsert({
        where: { email_tenantId: { email: body.email.toLowerCase(), tenantId: req.tenantId! }, ...removedMember },
        update: {
          name: body.name, password: passwordHash, partnerRole: body.partnerRole, status: UserStatus.ACTIVE, emailVerified: new Date(),
          authSessionVersion: { increment: 1 },
        },
        create: {
          email: body.email.toLowerCase(),
          name: body.name,
          password: passwordHash,
          // All partner members carry the WHITE_LABEL_ADMIN platform role so
          // base partner access works; partnerRole scopes what they can do.
          role: UserRole.WHITE_LABEL_ADMIN,
          partnerRole: body.partnerRole,
          status: UserStatus.ACTIVE,
          tenantId: req.tenantId!,
          emailVerified: new Date(),
        },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          partnerRole: true,
          status: true,
          createdAt: true,
        },
      });
      await invalidateAuthContext(user.id);
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "CREATE",
        resource: "PartnerTeamMember",
        resourceId: user.id,
        newValues: {
          email: user.email,
          role: user.role,
          partnerRole: user.partnerRole,
        },
        ...extractRequestMeta(req),
      });
      res.status(201).json({ success: true, data: user });
    } catch (err) {
      next(err);
    }
  },
);

const roleUpdateSchema = z.object({
  partnerRole: z.enum(["OWNER", "ADMIN", "STAFF"]),
});

// PATCH /api/v1/partner/team/:id/role — change a member's partner sub-role.
// Owner-only; refuses to demote the last remaining OWNER.
router.patch(
  "/team/:id/role",
  requirePermission(Permissions.TEAM_MANAGE),
  requirePartnerRole("OWNER"),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      await assertPartnerTenant(req.tenantId!);
      const { partnerRole } = roleUpdateSchema.parse(req.body);
      const tenantId = req.tenantId!;
      const { member, updated } = await prisma.$transaction(async (tx) => {
        await assertCurrentPartnerOwner(tx, tenantId, req.userId!);
        const where = { id: req.params.id, tenantId, role: UserRole.WHITE_LABEL_ADMIN, status: { not: UserStatus.DELETED } };
        const member = await tx.user.findFirst({ where, select: { id: true, partnerRole: true, status: true } });
        if (!member) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Team member not found.");
        if (member.status === UserStatus.ACTIVE && (member.partnerRole ?? "OWNER") === "OWNER" && partnerRole !== "OWNER") {
          await assertAnotherPartnerOwner(tx, tenantId, member.id, "Cannot demote the last owner. Promote another owner first.");
        }
        const updated = await tx.user.update({
          where,
          data: { partnerRole },
          select: { id: true, email: true, name: true, role: true, partnerRole: true, status: true },
        });
        return { member, updated };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      await invalidateAuthContext(updated.id);
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "PartnerTeamMember",
        resourceId: updated.id,
        oldValues: { partnerRole: member.partnerRole },
        newValues: { partnerRole },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: updated });
    } catch (err) {
      next(teamWriteError(err));
    }
  },
);

// DELETE /api/v1/partner/team/:id — remove a member. Owner-only; can't remove
// yourself or the last owner.
router.delete(
  "/team/:id",
  requirePermission(Permissions.TEAM_MANAGE),
  requirePartnerRole("OWNER"),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      await assertPartnerTenant(req.tenantId!);
      if (req.params.id === req.userId) {
        throw new ApiError(
          ErrorCodes.BAD_REQUEST,
          400,
          "You cannot remove yourself.",
        );
      }
      const tenantId = req.tenantId!;
      const member = await prisma.$transaction(async (tx) => {
        await assertCurrentPartnerOwner(tx, tenantId, req.userId!);
        const where = { id: req.params.id, tenantId, role: UserRole.WHITE_LABEL_ADMIN, status: { not: UserStatus.DELETED } };
        const member = await tx.user.findFirst({ where, select: { id: true, email: true, name: true, partnerRole: true, status: true } });
        if (!member) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Team member not found.");
        if (member.status === UserStatus.ACTIVE && (member.partnerRole ?? "OWNER") === "OWNER") {
          await assertAnotherPartnerOwner(tx, tenantId, member.id, "Cannot remove the last owner.");
        }
        // Their audit history must stay, so the account is closed, not erased.
        const closed = await tx.user.update({
          where, data: { status: UserStatus.DELETED, authSessionVersion: { increment: 1 } }, select: { authSessionVersion: true },
        });
        return { ...member, revokedVersion: closed.authSessionVersion - 1 };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      disconnectAccountSessionVersion(member.id, member.revokedVersion);
      await invalidateAuthContext(member.id);
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "DELETE",
        resource: "PartnerTeamMember",
        resourceId: member.id,
        oldValues: {
          email: member.email,
          name: member.name,
          partnerRole: member.partnerRole,
        },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: { removed: true } });
    } catch (err) {
      next(teamWriteError(err));
    }
  },
);

// GET /api/v1/partner/channels
// Read-only view of every child tenant's WhatsApp connection state.
// Partners use this to spot tenants whose WABA connection is broken /
// expiring / unverified without clicking into each one. Token itself
// is NEVER returned — only the connection metadata.
router.get(
  "/channels",
  requirePartnerCapability(PartnerCapabilities.PORTFOLIO_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const partner = await assertPartnerTenant(req.tenantId!);
      const childIds = (
        await prisma.tenant.findMany({
          where: currentCustomerWhere(partner.id),
          select: { id: true },
        })
      ).map((t) => t.id);

      const channels = await prisma.tenant.findMany({
        where: { id: { in: childIds } },
        select: {
          id: true,
          name: true,
          status: true,
          wabaPhoneNumber: true,
          wabaId: true,
          wabaBusinessName: true,
          wabaBusinessVertical: true,
          wabaTokenExpiresAt: true,
          wabaBusinessProfileSyncedAt: true,
          // NOTE: wabaAccessToken intentionally NOT selected. Even
          // the encrypted form never crosses an API boundary from
          // this route.
          createdAt: true,
          _count: {
            select: { conversations: true, contacts: true },
          },
        },
        orderBy: { createdAt: "desc" },
      });

      // A number without its business account or sign-in token cannot send.
      const usable = new Set((await prisma.tenant.findMany({
        where: { id: { in: childIds }, wabaId: { not: null }, wabaPhoneNumber: { not: null }, wabaAccessToken: { not: null } },
        select: { id: true },
      })).map((t) => t.id));

      // Compute derived flags so the UI doesn't have to (and so they're
      // consistent if we add multi-WABA-per-tenant later).
      const now = Date.now();
      const TWO_WEEKS_MS = 14 * 24 * 60 * 60 * 1000;
      const data = channels.map((c) => {
        const isConnected = usable.has(c.id);
        const expiresInMs = c.wabaTokenExpiresAt
          ? c.wabaTokenExpiresAt.getTime() - now
          : null;
        const tokenExpiringSoon =
          expiresInMs !== null && expiresInMs > 0 && expiresInMs < TWO_WEEKS_MS;
        const tokenExpired = expiresInMs !== null && expiresInMs <= 0;
        return {
          ...c,
          isConnected,
          tokenExpiringSoon,
          tokenExpired,
        };
      });

      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

// GET /api/v1/partner/ai/usage
// Portfolio-wide AI spend rollup. The Gemini-built /partner/ai page used to
// fake all of this with setTimeout + hardcoded strings. Real version: pull
// AiUsage + AiAgent rows scoped to the partner's child tenants and group.
router.get(
  "/ai/usage",
  requirePartnerCapability(PartnerCapabilities.PORTFOLIO_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const partner = await assertPartnerTenant(req.tenantId!);
      const children = await prisma.tenant.findMany({
        where: childTenantWhere(partner.id),
        select: { id: true, name: true },
      });
      const childIds = children.map((c) => c.id);
      const nameById = new Map(children.map((c) => [c.id, c.name]));

      const monthStart = new Date();
      monthStart.setDate(1);
      monthStart.setHours(0, 0, 0, 0);

      // Empty portfolio short-circuit so we don't issue Prisma queries with
      // empty `in:[]` arrays (which return [] anyway, but cost a round-trip).
      if (childIds.length === 0) {
        res.json({
          success: true,
          data: {
            monthStart: monthStart.toISOString(),
            totalCostInCents: 0,
            totalInputTokens: 0,
            totalOutputTokens: 0,
            totalCalls: 0,
            byFeature: [],
            byTenant: [],
            agents: { total: 0, active: 0, byTenant: [] },
          },
        });
        return;
      }

      const [byFeatureRaw, byTenantRaw, totals, agentsRaw, agentsTotal] =
        await Promise.all([
          prisma.aiUsage.groupBy({
            by: ["feature"],
            where: {
              tenantId: { in: childIds },
              createdAt: { gte: monthStart },
            },
            _sum: { costInCents: true, inputTokens: true, outputTokens: true },
            _count: { _all: true },
          }),
          prisma.aiUsage.groupBy({
            by: ["tenantId"],
            where: {
              tenantId: { in: childIds },
              createdAt: { gte: monthStart },
            },
            _sum: { costInCents: true, inputTokens: true, outputTokens: true },
            _count: { _all: true },
          }),
          prisma.aiUsage.aggregate({
            where: {
              tenantId: { in: childIds },
              createdAt: { gte: monthStart },
            },
            _sum: { costInCents: true, inputTokens: true, outputTokens: true },
            _count: { _all: true },
          }),
          prisma.aiAgent.groupBy({
            by: ["tenantId"],
            where: { tenantId: { in: childIds } },
            _count: { _all: true },
          }),
          prisma.aiAgent.count({
            where: { tenantId: { in: childIds }, status: "ACTIVE" },
          }),
        ]);

      const byFeature = byFeatureRaw
        .map((row) => ({
          feature: row.feature,
          costInCents: row._sum.costInCents ?? 0,
          inputTokens: row._sum.inputTokens ?? 0,
          outputTokens: row._sum.outputTokens ?? 0,
          calls: row._count._all,
        }))
        .sort((a, b) => b.costInCents - a.costInCents);

      const byTenant = byTenantRaw
        .map((row) => ({
          tenantId: row.tenantId,
          tenantName: nameById.get(row.tenantId) ?? "(unknown)",
          costInCents: row._sum.costInCents ?? 0,
          inputTokens: row._sum.inputTokens ?? 0,
          outputTokens: row._sum.outputTokens ?? 0,
          calls: row._count._all,
        }))
        .sort((a, b) => b.costInCents - a.costInCents);

      const agentsByTenant = agentsRaw
        .map((row) => ({
          tenantId: row.tenantId,
          tenantName: nameById.get(row.tenantId) ?? "(unknown)",
          agents: row._count._all,
        }))
        .sort((a, b) => b.agents - a.agents);

      res.json({
        success: true,
        data: {
          monthStart: monthStart.toISOString(),
          totalCostInCents: totals._sum.costInCents ?? 0,
          totalInputTokens: totals._sum.inputTokens ?? 0,
          totalOutputTokens: totals._sum.outputTokens ?? 0,
          totalCalls: totals._count._all,
          byFeature,
          byTenant,
          agents: {
            total: agentsByTenant.reduce((s, t) => s + t.agents, 0),
            active: agentsTotal,
            byTenant: agentsByTenant,
          },
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

// GET /api/v1/partner/products/access
// Real product entitlement matrix: products allowed for this partner and
// per-child-customer toggles. "Customer" is the public term; internally these
// are child Tenant rows.
router.get(
  "/products/access",
  requirePartnerCapability(PartnerCapabilities.PORTFOLIO_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const partner = await assertPartnerTenant(req.tenantId!);
      const [products, partnerAccesses, children] = await Promise.all([
        prisma.product.findMany({
          orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
          include: {
            addOns: {
              where: { isActive: true },
              orderBy: { name: "asc" },
              select: {
                key: true,
                name: true,
                description: true,
                priceInPaisa: true,
                billingCycle: true,
                isActive: true,
              },
            },
          },
        }),
        prisma.partnerProductAccess.findMany({
          where: { partnerTenantId: partner.id },
          select: {
            productId: true,
            enabled: true,
            limits: true,
            source: true,
            expiresAt: true,
          },
        }),
        prisma.tenant.findMany({
          where: currentCustomerWhere(partner.id),
          orderBy: { name: "asc" },
          select: { id: true, name: true, status: true },
        }),
      ]);

      const childIds = children.map((child) => child.id);
      const customerAccesses = childIds.length
        ? await prisma.customerProductAccess.findMany({
            where: { customerTenantId: { in: childIds } },
            select: {
              customerTenantId: true,
              productId: true,
              enabled: true,
              limits: true,
              source: true,
              expiresAt: true,
            },
          })
        : [];

      const partnerByProduct = new Map(
        partnerAccesses.map((access) => [access.productId, access]),
      );
      const customerByTenantProduct = new Map(
        customerAccesses.map((access) => [
          `${access.customerTenantId}:${access.productId}`,
          access,
        ]),
      );

      const productRows = products.map((product) => {
        const partnerAccess = partnerByProduct.get(product.id);
        const enabledForPartner =
          product.isGlobalEnabled &&
          Boolean(partnerAccess?.enabled && accessStillActive(partnerAccess));
        return {
          id: product.id,
          key: product.key,
          name: product.name,
          category: product.category,
          description: product.description,
          routeHref: product.routeHref,
          featureKey: product.featureKey,
          icon: product.icon,
          enabledForPartner,
          globalEnabled: product.isGlobalEnabled,
          limits: partnerAccess?.limits ?? null,
          source: partnerAccess?.source ?? ProductAccessSource.SUPER_ADMIN,
          addOns: product.addOns,
        };
      });
      const productRowsById = new Map(productRows.map((row) => [row.id, row]));

      const customers = children.map((child) => ({
        id: child.id,
        name: child.name,
        status: child.status,
        products: Object.fromEntries(
          products.map((product) => {
            const partnerRow = productRowsById.get(product.id);
            const access = customerByTenantProduct.get(
              `${child.id}:${product.id}`,
            );
            const explicitEnabled =
              !access || (access.enabled && accessStillActive(access));
            return [
              product.key,
              {
                enabled: Boolean(
                  partnerRow?.enabledForPartner && explicitEnabled,
                ),
                explicitEnabled,
                source: access?.source ?? ProductAccessSource.GLOBAL,
                limits: access?.limits ?? partnerRow?.limits ?? null,
              },
            ];
          }),
        ),
      }));

      res.json({
        success: true,
        data: {
          partner,
          products: productRows,
          customers,
          terminology: { public: "Customer", internal: "Tenant" },
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

// PATCH /api/v1/partner/customers/:customerId/products/:productKey
router.patch(
  "/customers/:customerId/products/:productKey",
  requirePartnerCapability(PartnerCapabilities.PORTFOLIO_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = z
        .object({
          enabled: z.boolean(),
          limits: z.unknown().nullable().optional(),
        })
        .parse(req.body);
      const partner = await assertPartnerTenant(req.tenantId!);
      const customer = await assertPartnerOwnsCustomer(
        partner.id,
        req.params.customerId,
      );
      // Switching a product off must work even after the partner loses it.
      const product = body.enabled
        ? (await assertPartnerCanGrantProduct(partner.id, req.params.productKey)).product
        : await findActiveProductByKey(req.params.productKey);

      const access = await prisma.customerProductAccess.upsert({
        where: {
          customerTenantId_productId: {
            customerTenantId: customer.id,
            productId: product.id,
          },
        },
        update: {
          enabled: body.enabled,
          limits: jsonInput(body.limits),
          partnerTenantId: partner.id,
          source: ProductAccessSource.PARTNER,
          updatedByUserId: req.userId,
        },
        create: {
          customerTenantId: customer.id,
          partnerTenantId: partner.id,
          productId: product.id,
          enabled: body.enabled,
          limits: jsonInput(body.limits),
          source: ProductAccessSource.PARTNER,
          createdByUserId: req.userId,
          updatedByUserId: req.userId,
        },
      });

      await logAudit({
        tenantId: partner.id,
        userId: req.userId!,
        action: "UPDATE",
        resource: "CustomerProductAccess",
        resourceId: access.id,
        newValues: {
          customerTenantId: customer.id,
          productKey: product.key,
          enabled: access.enabled,
        },
        ...extractRequestMeta(req),
      });

      res.json({ success: true, data: access });
    } catch (err) {
      next(err);
    }
  },
);

// GET /api/v1/partner/catalog
// Portfolio inventory of reusable assets (WhatsApp templates, chatbot
// flows, service bundles) across the partner's child tenants. Replaces
// the Gemini /partner/products localStorage "distribute" mock — Meta
// requires per-WABA template submission so partners can't actually
// push a template to every customer in one click; the honest read is
// "what does my portfolio look like, who has what."
router.get(
  "/catalog",
  requirePartnerCapability(PartnerCapabilities.PORTFOLIO_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const partner = await assertPartnerTenant(req.tenantId!);
      const children = await prisma.tenant.findMany({
        where: currentCustomerWhere(partner.id),
        select: { id: true, name: true },
      });
      const childIds = children.map((c) => c.id);
      const nameById = new Map(children.map((c) => [c.id, c.name]));

      if (childIds.length === 0) {
        res.json({
          success: true,
          data: {
            templates: { total: 0, items: [], byTenant: [] },
            flows: { total: 0, items: [], byTenant: [] },
            services: { total: 0, items: [], byTenant: [] },
          },
        });
        return;
      }

      const [templates, flows, services] = await Promise.all([
        prisma.whatsAppTemplate.findMany({
          where: { tenantId: { in: childIds } },
          select: {
            id: true,
            tenantId: true,
            name: true,
            category: true,
            language: true,
            status: true,
            messageCount: true,
            updatedAt: true,
          },
          orderBy: { updatedAt: "desc" },
        }),
        prisma.chatbotFlow.findMany({
          where: { tenantId: { in: childIds } },
          select: {
            id: true,
            tenantId: true,
            name: true,
            isActive: true,
            trigger: true,
            aiIntentEnabled: true,
            updatedAt: true,
          },
          orderBy: { updatedAt: "desc" },
        }),
        prisma.service.findMany({
          where: { tenantId: { in: childIds } },
          select: {
            id: true,
            tenantId: true,
            name: true,
            durationMinutes: true,
            priceInPaisa: true,
            isActive: true,
            updatedAt: true,
          },
          orderBy: { updatedAt: "desc" },
        }),
      ]);

      res.json({
        success: true,
        data: {
          templates: {
            total: templates.length,
            byTenant: countsByTenant(templates, nameById),
            items: templates.map((t) => ({
              id: t.id,
              tenantId: t.tenantId,
              tenantName: nameById.get(t.tenantId) ?? "(unknown)",
              name: t.name,
              category: t.category,
              language: t.language,
              status: t.status,
              messageCount: t.messageCount,
              updatedAt: t.updatedAt,
            })),
          },
          flows: {
            total: flows.length,
            byTenant: countsByTenant(flows, nameById),
            items: flows.map((f) => ({
              id: f.id,
              tenantId: f.tenantId,
              tenantName: nameById.get(f.tenantId) ?? "(unknown)",
              name: f.name,
              isActive: f.isActive,
              trigger: f.trigger,
              aiIntentEnabled: f.aiIntentEnabled,
              updatedAt: f.updatedAt,
            })),
          },
          services: {
            total: services.length,
            byTenant: countsByTenant(services, nameById),
            items: services.map((s) => ({
              id: s.id,
              tenantId: s.tenantId,
              tenantName: nameById.get(s.tenantId) ?? "(unknown)",
              name: s.name,
              durationMinutes: s.durationMinutes,
              priceInPaisa: s.priceInPaisa,
              isActive: s.isActive,
              updatedAt: s.updatedAt,
            })),
          },
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

// ----------------------------------------------------------------------------
// Support tickets — read + reply for tickets raised by child tenants.
// Customers create tickets via /api/v1/support-tickets in their own portal;
// partners triage + resolve them here. Replaces the localStorage mock that
// powered the old /partner/tickets page.
// ----------------------------------------------------------------------------

const ticketListQuerySchema = z.object({
  status: z.nativeEnum(SupportTicketStatus).optional(),
  priority: z.nativeEnum(SupportTicketPriority).optional(),
});

const ticketReplySchema = z.object({
  content: z.string().trim().min(1).max(8000),
  internalNote: z.boolean().optional(),
});

const ticketUpdateSchema = z.object({
  status: z.nativeEnum(SupportTicketStatus).optional(),
  priority: z.nativeEnum(SupportTicketPriority).optional(),
});

router.get(
  "/tickets",
  requirePermission(Permissions.SUPPORT_TICKET_VIEW),
  requirePartnerCapability(PartnerCapabilities.SUPPORT_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const partner = await assertPartnerTenant(req.tenantId!);
      const q = ticketListQuerySchema.parse(req.query);
      const tickets = await listPartnerTickets(partner.id, q);
      res.json({ success: true, data: tickets });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/tickets/:id",
  requirePermission(Permissions.SUPPORT_TICKET_VIEW),
  requirePartnerCapability(PartnerCapabilities.SUPPORT_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const partner = await assertPartnerTenant(req.tenantId!);
      const ticket = await getPartnerTicket(partner.id, req.params.id);
      res.json({ success: true, data: ticket });
    } catch (err) {
      next(err);
    }
  },
);

// AI Support Ticket Resolver (Claude FINAL §9) — drafts a suggested
// reply for the partner to review + edit. Never auto-sends; the
// partner posts via /tickets/:id/replies once happy.
router.post(
  "/tickets/:id/ai-suggest-reply",
  requirePermission(Permissions.SUPPORT_TICKET_MANAGE),
  requirePartnerCapability(PartnerCapabilities.SUPPORT_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const partner = await assertPartnerTenant(req.tenantId!);
      const suggestion = await suggestTicketReply({
        partnerTenantId: partner.id,
        ticketId: req.params.id,
      });
      res.json({ success: true, data: suggestion });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/tickets/:id/replies",
  requirePermission(Permissions.SUPPORT_TICKET_MANAGE),
  requirePartnerCapability(PartnerCapabilities.SUPPORT_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const partner = await assertPartnerTenant(req.tenantId!);
      const body = ticketReplySchema.parse(req.body);
      const message = await partnerReplyToTicket({
        partnerTenantId: partner.id,
        partnerUserId: req.userId!,
        ticketId: req.params.id,
        content: body.content,
        internalNote: body.internalNote,
      });
      await logAudit({
        tenantId: partner.id,
        userId: req.userId!,
        action: body.internalNote ? "ANNOTATE" : "REPLY",
        resource: "SupportTicket",
        resourceId: req.params.id,
        newValues: {
          messageId: message.id,
          internalNote: body.internalNote ?? false,
        },
        ...extractRequestMeta(req),
      });
      res.status(201).json({ success: true, data: message });
    } catch (err) {
      next(err);
    }
  },
);

// ----------------------------------------------------------------------------
// Partner-portal sidebar config — what nav items show + their labels.
// Persisted on Tenant.partnerMenuConfig so changes survive across browsers
// and team members. Replaces the localStorage-only mock under /partner/menu.
// ----------------------------------------------------------------------------

const PARTNER_MENU_KEYS = [
  "Dashboard",
  "Customers",
  "Wallet",
  "Coupons",
  "Whitelabel",
  "AndroidApp",
  "Theme",
  "Menu",
  "Products",
  "Tickets",
  "Channels",
  "AI",
  "Team",
  "PartnerPlan",
] as const;

const menuItemSchema = z.object({
  key: z.enum(PARTNER_MENU_KEYS as unknown as [string, ...string[]]),
  label: z.string().trim().min(1).max(40),
  icon: z.string().trim().min(1).max(8),
  enabled: z.boolean(),
});

const menuConfigSchema = z.object({
  items: z.array(menuItemSchema).min(1).max(20),
});

router.get(
  "/menu-config",
  requirePartnerCapability(PartnerCapabilities.PROFILE_SELF),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const partner = await assertPartnerTenant(req.tenantId!);
      const row = await prisma.tenant.findUnique({
        where: { id: partner.id },
        select: { partnerMenuConfig: true },
      });
      res.json({
        success: true,
        data: (row?.partnerMenuConfig as unknown) ?? null,
      });
    } catch (err) {
      next(err);
    }
  },
);

router.put(
  "/menu-config",
  requirePermission(Permissions.WHITELABEL_CONFIG),
  requirePartnerCapability(PartnerCapabilities.BRANDING_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const partner = await assertPartnerTenant(req.tenantId!);
      const body = menuConfigSchema.parse(req.body);

      // Ensure every key is unique (the enum already restricts to known keys).
      const seen = new Set<string>();
      for (const item of body.items) {
        if (seen.has(item.key)) {
          throw new ApiError(
            ErrorCodes.BAD_REQUEST,
            400,
            `Duplicate menu key: ${item.key}`,
          );
        }
        seen.add(item.key);
      }

      const updated = await prisma.tenant.update({
        where: { id: partner.id },
        data: { partnerMenuConfig: body },
        select: { partnerMenuConfig: true },
      });

      await logAudit({
        tenantId: partner.id,
        userId: req.userId!,
        action: "UPDATE",
        resource: "PartnerMenuConfig",
        resourceId: partner.id,
        newValues: { itemCount: body.items.length },
        ...extractRequestMeta(req),
      });

      res.json({ success: true, data: updated.partnerMenuConfig });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/tickets/:id",
  requirePermission(Permissions.SUPPORT_TICKET_MANAGE),
  requirePartnerCapability(PartnerCapabilities.SUPPORT_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const partner = await assertPartnerTenant(req.tenantId!);
      const body = ticketUpdateSchema.parse(req.body);
      const updated = await updatePartnerTicket({
        partnerTenantId: partner.id,
        ticketId: req.params.id,
        status: body.status,
        priority: body.priority,
      });
      await logAudit({
        tenantId: partner.id,
        userId: req.userId!,
        action: "UPDATE",
        resource: "SupportTicket",
        resourceId: req.params.id,
        newValues: { status: body.status, priority: body.priority },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  },
);

// Partner coupons — tenant-scoped promotional rules. Coupon management is
// separate from payment redemption; payment creation consumes the quote and
// owns the final idempotent ledger mutation.
const couponFieldsSchema = z.object({
  name: z.string().trim().min(2).max(80),
  code: z.string().trim().min(3).max(32),
  usageType: z.enum(["SINGLE_USE", "MULTI_USE"]),
  discountType: z.enum(["PERCENTAGE", "FIXED_AMOUNT"]),
  discountValue: z.number().int().positive(),
  currency: z.string().trim().length(3).default("INR"),
  minimumAmount: z.number().int().nonnegative().default(0),
  maxDiscountAmount: z.number().int().positive().nullable().optional(),
  maxRedemptions: z.number().int().positive().nullable().optional(),
  status: z.enum(["ACTIVE", "DISABLED"]).default("ACTIVE"),
  startsAt: z.string().datetime().nullable().optional(),
  expiresAt: z.string().datetime().nullable().optional(),
});

const couponUpdateSchema = couponFieldsSchema.extend({
  currency: couponFieldsSchema.shape.currency.removeDefault(),
  minimumAmount: couponFieldsSchema.shape.minimumAmount.removeDefault(),
  status: couponFieldsSchema.shape.status.removeDefault(),
})
  .partial()
  .refine(
    (value) => Object.keys(value).length > 0,
    "At least one field is required.",
  );

function couponDateInput<
  T extends { startsAt?: string | null; expiresAt?: string | null },
>(value: T) {
  return {
    ...value,
    ...(value.startsAt !== undefined
      ? { startsAt: value.startsAt ? new Date(value.startsAt) : null }
      : {}),
    ...(value.expiresAt !== undefined
      ? { expiresAt: value.expiresAt ? new Date(value.expiresAt) : null }
      : {}),
  };
}

router.get(
  "/coupons",
  requirePermission(Permissions.BILLING_VIEW),
  requirePartnerCapability(PartnerCapabilities.FINANCE_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const partner = await assertPartnerTenant(req.tenantId!);
      const query = z
        .object({
          status: z.enum(["ACTIVE", "DISABLED"]).optional(),
          search: z.string().trim().max(80).optional(),
          limit: z.coerce.number().int().min(1).max(100).default(50),
          offset: z.coerce.number().int().nonnegative().default(0),
        })
        .parse(req.query);
      res.json({
        success: true,
        data: await listPartnerCoupons({ tenantId: partner.id, ...query }),
      });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/coupons",
  requirePermission(Permissions.BILLING_MANAGE),
  requirePartnerCapability(PartnerCapabilities.FINANCE_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const partner = await assertPartnerTenant(req.tenantId!);
      const body = couponFieldsSchema.parse(req.body);
      const created = await createPartnerCoupon({
        tenantId: partner.id,
        createdByUserId: req.userId!,
        input: couponDateInput(body),
      });
      await logAudit({
        tenantId: partner.id,
        userId: req.userId!,
        action: "CREATE",
        resource: "PartnerCoupon",
        resourceId: created.id,
        newValues: { code: created.code, discountType: created.discountType },
        ...extractRequestMeta(req),
      });
      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/coupons/:couponId",
  requirePermission(Permissions.BILLING_MANAGE),
  requirePartnerCapability(PartnerCapabilities.FINANCE_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const partner = await assertPartnerTenant(req.tenantId!);
      const body = couponUpdateSchema.parse(req.body);
      const updated = await updatePartnerCoupon({
        tenantId: partner.id,
        couponId: req.params.couponId,
        input: couponDateInput(body),
      });
      await logAudit({
        tenantId: partner.id,
        userId: req.userId!,
        action: "UPDATE",
        resource: "PartnerCoupon",
        resourceId: updated.id,
        newValues: { changes: Object.keys(body) },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  "/coupons/:couponId",
  requirePermission(Permissions.BILLING_MANAGE),
  requirePartnerCapability(PartnerCapabilities.FINANCE_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const partner = await assertPartnerTenant(req.tenantId!);
      await deletePartnerCoupon(partner.id, req.params.couponId);
      await logAudit({
        tenantId: partner.id,
        userId: req.userId!,
        action: "DELETE",
        resource: "PartnerCoupon",
        resourceId: req.params.couponId,
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: { deleted: true } });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/coupons/quote",
  requirePermission(Permissions.BILLING_VIEW),
  requirePartnerCapability(PartnerCapabilities.FINANCE_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const partner = await assertPartnerTenant(req.tenantId!);
      const body = z
        .object({
          code: z.string().trim().min(3).max(32),
          amountInMinor: z.number().int().nonnegative(),
          currency: z.string().trim().length(3),
        })
        .parse(req.body);
      res.json({
        success: true,
        data: await quotePartnerCoupon({ tenantId: partner.id, ...body }),
      });
    } catch (err) {
      next(err);
    }
  },
);

// Partner wholesale invoices — what Adgrowly bills them monthly.
// Scoped to the partner tenant; 404 if the invoiceId doesn't belong.
router.get(
  "/invoices",
  requirePartnerCapability(PartnerCapabilities.FINANCE_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const partner = await assertPartnerTenant(req.tenantId!);
      const invoices = await prisma.invoice.findMany({
        where: {
          tenantId: partner.id,
        },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          invoiceNumber: true,
          amountInPaisa: true,
          currency: true,
          status: true,
          dueAt: true,
          paidAt: true,
          createdAt: true,
        },
      });
      res.json({
        success: true,
        data: invoices.map((inv) => ({
          ...inv,
          amountInCents: inv.amountInPaisa,
        })),
      });
    } catch (err) {
      next(err);
    }
  },
);

// Partner audit log — who did what and when in the partner account.
// Scoped to the partner's tenantId.
router.get(
  "/audit",
  requirePartnerCapability(PartnerCapabilities.DEVELOPER_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const partner = await assertPartnerTenant(req.tenantId!);
      const { limit = "50", offset = "0" } = req.query;
      const take = Math.max(1, Math.min(parseInt(String(limit), 10) || 50, 100));
      const skip = Math.max(0, Math.min(parseInt(String(offset), 10) || 0, 1_000_000));

      const [logs, total] = await Promise.all([
        prisma.auditLog.findMany({
          where: { tenantId: partner.id },
          orderBy: { createdAt: "desc" },
          take,
          skip,
          select: {
            id: true,
            action: true,
            resource: true,
            resourceId: true,
            userId: true,
            newValues: true,
            oldValues: true,
            createdAt: true,
          },
        }),
        prisma.auditLog.count({ where: { tenantId: partner.id } }),
      ]);

      res.json({
        success: true,
        data: {
          logs,
          pagination: { total, limit: take, offset: skip },
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

// GET /partner/api-keys — List partner's API keys
router.get(
  "/api-keys",
  requireAuth,
  requireTenantScope,
  requirePartnerCapability(PartnerCapabilities.DEVELOPER_MANAGE),
  async (req, res, next) => {
    try {
      const { tenantId } = req as RequestWithAuth;
      const partner = await assertPartnerTenant(tenantId!);

      const keys = await prisma.apiKey.findMany({
        where: { tenantId: partner.id },
        select: {
          id: true,
          name: true,
          lastUsedAt: true,
          expiresAt: true,
          createdAt: true,
          rateLimit: true,
        },
        orderBy: { createdAt: "desc" },
      });

      res.json({ success: true, data: keys });
    } catch (err) {
      next(err);
    }
  },
);

// POST /partner/api-keys — Create a new API key
router.post(
  "/api-keys",
  requireAuth,
  requireTenantScope,
  requirePartnerCapability(PartnerCapabilities.DEVELOPER_MANAGE),
  async (req, res, next) => {
    try {
      const { tenantId, userId } = req as RequestWithAuth;
      const partner = await assertPartnerTenant(tenantId!);

      const body = z.object({
        name: z.string().trim().min(1).max(100),
        rateLimit: z.number().int().min(60).max(10_000).default(1000),
      }).parse(req.body);

      // Shared generator: requests only accept keys in this format.
      const { apiKey, secret } = await createApiKey({
        tenantId: partner.id, userId: userId!, name: body.name, rateLimit: body.rateLimit,
      });
      await logAudit({
        tenantId: partner.id,
        userId: userId!,
        action: "CREATE",
        resource: "ApiKey",
        resourceId: apiKey.id,
        newValues: { name: apiKey.name, rateLimit: apiKey.rateLimit },
        ...extractRequestMeta(req),
      });

      // The secret is only returned once, during creation.
      res.status(201).json({
        success: true,
        data: { id: apiKey.id, name: apiKey.name, key: secret, prefix: secret.slice(0, 13), createdAt: apiKey.createdAt },
      });
    } catch (err) {
      next(err);
    }
  },
);

// DELETE /partner/api-keys/:keyId — Revoke an API key
router.delete(
  "/api-keys/:keyId",
  requireAuth,
  requireTenantScope,
  requirePartnerCapability(PartnerCapabilities.DEVELOPER_MANAGE),
  async (req, res, next) => {
    try {
      const { tenantId, userId } = req as RequestWithAuth;
      const { keyId } = req.params;
      const partner = await assertPartnerTenant(tenantId!);

      const apiKey = await prisma.apiKey.findFirst({ where: { id: keyId, tenantId: partner.id }, select: { name: true } });
      const removed = apiKey ? await prisma.apiKey.deleteMany({ where: { id: keyId, tenantId: partner.id } }) : { count: 0 };
      if (!apiKey || !removed.count) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "API key not found");
      }

      await logAudit({
        tenantId: partner.id,
        userId: userId!,
        action: "DELETE",
        resource: "ApiKey",
        resourceId: keyId,
        oldValues: { name: apiKey.name },
        ...extractRequestMeta(req),
      });
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },
);

// GET /partner/account — Get current account info
router.get(
  "/account",
  requireAuth,
  requireTenantScope,
  requirePartnerCapability(PartnerCapabilities.PROFILE_SELF),
  async (req, res, next) => {
    try {
      const { tenantId, userId } = req as RequestWithAuth;
      await assertPartnerTenant(tenantId!);

      const [user, account] = await Promise.all([
        prisma.user.findUnique({
          where: { id: userId! },
          select: {
            id: true,
            email: true,
            name: true,
            createdAt: true,
          },
        }),
        prisma.tenant.findUnique({
          where: { id: tenantId! },
          select: {
            id: true,
            name: true,
            type: true,
            createdAt: true,
          },
        }),
      ]);

      res.json({
        success: true,
        data: {
          user,
          account,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

// PUT /partner/account — Update account info
router.put(
  "/account",
  requireAuth,
  requireTenantScope,
  requirePartnerCapability(PartnerCapabilities.BRANDING_MANAGE),
  async (req, res, next) => {
    try {
      const { tenantId, userId } = req as RequestWithAuth;
      const partner = await assertPartnerTenant(tenantId!);

      const schema = z.object({
        name: z.string().trim().min(1).max(120),
        userDisplayName: z.string().trim().min(1).max(120).optional(),
      });

      const body = schema.parse(req.body);

      const oldPartnerName = partner.name;
      const oldUserName = await prisma.user
        .findUnique({ where: { id: userId! } })
        .then((u) => u?.name);

      const updatedPartner = await prisma.tenant.update({
        where: { id: partner.id },
        data: { name: body.name },
        select: {
          id: true,
          name: true,
          type: true,
          createdAt: true,
        },
      });

      let updatedUser = null;
      if (body.userDisplayName) {
        updatedUser = await prisma.user.update({
          where: { id: userId! },
          data: { name: body.userDisplayName },
          select: {
            id: true,
            email: true,
            name: true,
            createdAt: true,
          },
        });
      }

      const changes: Record<string, unknown> = {};
      if (body.name !== oldPartnerName) {
        changes.partnerName = body.name;
      }
      if (body.userDisplayName && body.userDisplayName !== oldUserName) {
        changes.userName = body.userDisplayName;
      }

      if (Object.keys(changes).length > 0) {
        await logAudit({
          tenantId: partner.id,
          userId: userId!,
          action: "UPDATE",
          resource: "Account",
          resourceId: partner.id,
          oldValues: {
            partnerName: oldPartnerName,
            userName: oldUserName,
          },
          newValues: changes,
          ...extractRequestMeta(req),
        });
      }
      res.json({ success: true, data: { account: updatedPartner, user: updatedUser } });
    } catch (err) {
      next(err);
    }
  },
);

// PUT /partner/account/password — Change password
router.put(
  "/account/password",
  requireAuth,
  requireTenantScope,
  requirePartnerCapability(PartnerCapabilities.PROFILE_SELF),
  async (req, res, next) => {
    try {
      const { tenantId, userId } = req as RequestWithAuth;
      await assertPartnerTenant(tenantId!);

      const schema = z.object({
        currentPassword: z.string().min(1),
        newPassword: z.string().min(8).max(128),
      });

      const body = schema.parse(req.body);

      const user = await prisma.user.findUnique({ where: { id: userId! } });
      if (!user) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "User not found");
      }

      // Verify current password
      const isValid = await authService.comparePassword(
        body.currentPassword,
        user.password,
      );
      if (!isValid) {
        throw new ApiError(
          ErrorCodes.UNAUTHORIZED,
          401,
          "Current password is incorrect",
        );
      }

      // Hash and update password
      const hashedPassword = await authService.hashPassword(body.newPassword);
      const updated = await prisma.user.update({
        where: { id: userId!, tenantId: tenantId!, password: user.password, authSessionVersion: user.authSessionVersion },
        data: { password: hashedPassword, authSessionVersion: { increment: 1 } },
        select: { authSessionVersion: true },
      });
      disconnectAccountSessionVersion(userId!, updated.authSessionVersion - 1);
      await invalidateAuthContext(userId!);
      await clearTrustedDevices(userId!);

      await logAudit({
        tenantId: tenantId!,
        userId: userId!,
        action: "UPDATE",
        resource: "Password",
        resourceId: userId!,
        newValues: { changed: true },
        ...extractRequestMeta(req),
      });
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
