import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { prisma, PartnerModel, type Prisma, type Tenant } from "@nexaflow/db";
import {
  ApiError,
  ErrorCodes,
  TenantStatus,
  TenantType,
  UserRole,
  UserStatus,
} from "@nexaflow/shared";
import { requireAuth, RequestWithAuth } from "../middleware/auth";
import { requireRole } from "../middleware/rbac";
import { invalidateAuthContext } from "../lib/redis";
import { logAudit, extractRequestMeta } from "../services/audit.service";
import { authService } from "../services/auth.service";
import { platformCustomerWhatsAppConnectionRouter } from "./customer-whatsapp-connection.routes";
import {
  createdTenantAdminSelect, publicCreatedTenantAdmin, publicTenantDetail, publicTenantListItem,
  publicTenantManagement, tenantDetailSelect, tenantListSelect, tenantManagementSelect,
} from "../lib/tenantPublic";

const router = Router();

/** A suspended or closed workspace stops working at once, not when the cached sign-in expires. */
async function signOutCachedMembers(tenantId: string) {
  const members = await prisma.user.findMany({ where: { tenantId }, select: { id: true } });
  await Promise.all(members.map(({ id }) => invalidateAuthContext(id)));
}

const customerScopeSchema = z.enum(["direct", "white-label"]);
type CustomerScope = z.infer<typeof customerScopeSchema>;

const whiteLabelCustomerWhere: Prisma.TenantWhereInput = {
  type: TenantType.BUSINESS,
  parentTenant: {
    is: {
      type: TenantType.WHITE_LABEL,
      // Legacy partners without a tier retain white-label setup access.
      OR: [{ partnerTierId: null }, { partnerTier: { is: { whiteLabel: true } } }],
    },
  },
};

const platformWorkspaceDomain = "platform.nexaflow.local";
const platformWorkspaceWhere: Prisma.TenantWhereInput = {
  type: TenantType.DIRECT,
  domain: platformWorkspaceDomain,
  users: { some: { role: UserRole.SUPER_ADMIN } },
};

const customerScopeWhere: Record<CustomerScope, Prisma.TenantWhereInput> = {
  direct: {
    type: { not: TenantType.WHITE_LABEL },
    AND: [
      { OR: [{ parentTenantId: null }, { NOT: whiteLabelCustomerWhere }] },
      { OR: [{ domain: null }, { NOT: platformWorkspaceWhere }] },
    ],
  },
  "white-label": whiteLabelCustomerWhere,
};

async function scopeForTenant(tenant: Pick<Tenant, "id" | "type" | "domain">): Promise<CustomerScope | null> {
  if (tenant.type === TenantType.WHITE_LABEL) return null;
  if (tenant.type === TenantType.BUSINESS) {
    const match = await prisma.tenant.findFirst({ where: { id: tenant.id, ...whiteLabelCustomerWhere }, select: { id: true } });
    return match ? "white-label" : "direct";
  }
  if (tenant.domain === platformWorkspaceDomain) {
    const match = await prisma.tenant.findFirst({ where: { id: tenant.id, ...platformWorkspaceWhere }, select: { id: true } });
    if (match) return null;
  }
  return "direct";
}

const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.nativeEnum(TenantStatus).optional(),
  type: z.nativeEnum(TenantType).optional(),
  customerScope: customerScopeSchema.optional(),
  search: z.string().trim().min(1).max(80).optional(),
});

const createSchema = z.object({
  name: z.string().min(1).max(120),
  type: z.nativeEnum(TenantType).default(TenantType.DIRECT),
  domain: z.string().trim().max(120).optional(),
  parentTenantId: z.string().cuid().optional(),
  adminEmail: z.string().email(),
  adminName: z.string().min(1).max(120),
  adminPassword: z.string().min(8),
  messageQuotaPerMonth: z.number().int().positive().optional(),
  contactLimit: z.number().int().positive().optional(),
  agentLimit: z.number().int().positive().optional(),
  aiCreditsPerMonth: z.number().int().nonnegative().optional(),
  // Corrected Billing §4 — partner model is recorded on the WHITE_LABEL
  // partner tenant. partnerMarginEnabled gates whether the partner may
  // fund its customers (partner wallet / partner credit line).
  partnerModel: z.nativeEnum(PartnerModel).optional(),
  partnerMarginEnabled: z.boolean().optional(),
});

const updateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  status: z.nativeEnum(TenantStatus).optional(),
  domain: z.string().trim().max(120).optional(),
  logoUrl: z.string().trim().url().max(2_000).regex(/^https?:\/\//i, "Use a web address that starts with https://.").optional(),
  brandColors: z.record(z.string(), z.string()).optional(),
  customCss: z.string().max(10_000).optional(),
  messageQuotaPerMonth: z.number().int().positive().optional(),
  contactLimit: z.number().int().positive().optional(),
  agentLimit: z.number().int().positive().optional(),
  aiCreditsPerMonth: z.number().int().nonnegative().optional(),
  // Corrected Billing §4 — SuperAdmin may change a partner's model /
  // margin flag after creation (e.g. upgrade RESELLER → HYBRID).
  partnerModel: z.nativeEnum(PartnerModel).optional(),
  partnerMarginEnabled: z.boolean().optional(),
});

router.use(requireAuth, requireRole(UserRole.SUPER_ADMIN));
router.use("/:id/whatsapp-connection", platformCustomerWhatsAppConnectionRouter);

// GET /api/v1/tenants
router.get("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const q = listQuerySchema.parse(req.query);
    const where: Prisma.TenantWhereInput = {};
    if (q.status) where.status = q.status;
    if (q.type) where.type = q.type;
    if (q.customerScope) where.AND = customerScopeWhere[q.customerScope];
    if (q.search) {
      where.OR = [
        { name: { contains: q.search, mode: "insensitive" } },
        { domain: { contains: q.search, mode: "insensitive" } },
      ];
    }

    const [total, items] = await prisma.$transaction([
      prisma.tenant.count({ where }),
      prisma.tenant.findMany({
        where,
        skip: (q.page - 1) * q.limit,
        take: q.limit,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: tenantListSelect,
      }),
    ]);

    res.set("Cache-Control", "private, no-store").json({
      success: true,
      data: items.map(item => ({ ...publicTenantListItem(item), ...(q.customerScope && { customerScope: q.customerScope }) })),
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
});

// POST /api/v1/tenants
router.post("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = createSchema.parse(req.body);
    const existing = await prisma.user.findFirst({
      where: { email: body.adminEmail.toLowerCase() },
      select: { id: true },
    });
    if (existing) {
      throw new ApiError(
        ErrorCodes.CONFLICT,
        409,
        "A user with this admin email already exists.",
      );
    }
    if (body.domain) {
      const domainTaken = await prisma.tenant.findUnique({
        where: { domain: body.domain },
        select: { id: true },
      });
      if (domainTaken) {
        throw new ApiError(ErrorCodes.CONFLICT, 409, "Domain is already in use.");
      }
    }

    if (body.parentTenantId && !(await prisma.tenant.findFirst({
      where: { id: body.parentTenantId, type: TenantType.WHITE_LABEL, status: { not: TenantStatus.DELETED } }, select: { id: true },
    }))) {
      throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Partner not found.");
    }

    const passwordHash = await authService.hashPassword(body.adminPassword);
    const isPartner = body.type === TenantType.WHITE_LABEL;
    const adminRole = isPartner
      ? UserRole.WHITE_LABEL_ADMIN
      : UserRole.BUSINESS_ADMIN;

    const created = await prisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.create({
        select: tenantManagementSelect,
        data: {
          name: body.name,
          type: body.type,
          status: TenantStatus.ACTIVE,
          domain: body.domain ?? null,
          parentTenantId: body.parentTenantId ?? null,
          messageQuotaPerMonth: body.messageQuotaPerMonth ?? 1_000_000,
          contactLimit: body.contactLimit ?? 1_000,
          agentLimit: body.agentLimit ?? 5,
          aiCreditsPerMonth: body.aiCreditsPerMonth ?? 1_000,
          // Partner model is meaningful only on a WHITE_LABEL partner;
          // direct/business tenants leave it null. Default a partner with
          // no explicit model to RESELLER (NexaFlow-owned provider + rates).
          partnerModel: isPartner
            ? body.partnerModel ?? PartnerModel.RESELLER
            : null,
          partnerMarginEnabled: isPartner
            ? body.partnerMarginEnabled ?? false
            : false,
        },
      });
      const admin = await tx.user.create({
        select: createdTenantAdminSelect,
        data: {
          email: body.adminEmail.toLowerCase(),
          name: body.adminName,
          password: passwordHash,
          role: adminRole,
          status: UserStatus.ACTIVE,
          tenantId: tenant.id,
          emailVerified: new Date(),
        },
      });
      return { tenant, admin };
    });

    await logAudit({
      tenantId: created.tenant.id,
      userId: req.userId!,
      action: "CREATE",
      resource: "Tenant",
      resourceId: created.tenant.id,
      newValues: {
        name: created.tenant.name,
        type: created.tenant.type,
        partnerModel: created.tenant.partnerModel,
        partnerMarginEnabled: created.tenant.partnerMarginEnabled,
      },
      ...extractRequestMeta(req),
    });

    res.set("Cache-Control", "private, no-store").status(201).json({ success: true, data: {
      tenant: publicTenantManagement(created.tenant), admin: publicCreatedTenantAdmin(created.admin),
    } });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/tenants/:id
router.get("/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const tenant = await prisma.tenant.findUnique({
      where: { id: req.params.id },
      select: tenantDetailSelect,
    });
    if (!tenant) {
      throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Tenant not found.");
    }
    const customerScope = await scopeForTenant(tenant);
    res.set("Cache-Control", "private, no-store").json({ success: true, data: { ...publicTenantDetail(tenant), customerScope } });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/v1/tenants/:id
router.patch("/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = updateSchema.parse(req.body);
    const existing = await prisma.tenant.findUnique({ where: { id: req.params.id }, select: { id: true, type: true, name: true, status: true } });
    if (!existing) {
      throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Tenant not found.");
    }

    const updated = await prisma.tenant.update({
      where: { id: req.params.id },
      select: tenantManagementSelect,
      data: {
        name: body.name,
        status: body.status,
        partnerActivationSuspendedAt: body.status !== undefined ? null : undefined,
        domain: body.domain,
        logoUrl: body.logoUrl,
        brandColors: body.brandColors ? JSON.stringify(body.brandColors) : undefined,
        customCss: body.customCss,
        messageQuotaPerMonth: body.messageQuotaPerMonth,
        contactLimit: body.contactLimit,
        agentLimit: body.agentLimit,
        aiCreditsPerMonth: body.aiCreditsPerMonth,
        ...(existing.type === TenantType.WHITE_LABEL
          ? {
              partnerModel: body.partnerModel,
              partnerMarginEnabled: body.partnerMarginEnabled,
            }
          : {}),
      },
    });

    if (body.status !== undefined && body.status !== existing.status) await signOutCachedMembers(updated.id);

    await logAudit({
      tenantId: updated.id,
      userId: req.userId!,
      action: "UPDATE",
      resource: "Tenant",
      resourceId: updated.id,
      oldValues: { name: existing.name, status: existing.status },
      newValues: body,
      ...extractRequestMeta(req),
    });

    res.set("Cache-Control", "private, no-store").json({ success: true, data: publicTenantManagement(updated) });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/v1/tenants/:id  (soft-delete via status)
router.delete("/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const existing = await prisma.tenant.findUnique({ where: { id: req.params.id }, select: { id: true, status: true } });
    if (!existing) {
      throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Tenant not found.");
    }
    if (existing.status === TenantStatus.DELETED) {
      res.json({ success: true });
      return;
    }
    await prisma.tenant.update({
      where: { id: req.params.id },
      select: { id: true },
      data: { status: TenantStatus.DELETED },
    });
    await signOutCachedMembers(existing.id);
    await logAudit({
      tenantId: existing.id,
      userId: req.userId!,
      action: "DELETE",
      resource: "Tenant",
      resourceId: existing.id,
      oldValues: { status: existing.status },
      newValues: { status: TenantStatus.DELETED },
      ...extractRequestMeta(req),
    });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

export default router;
