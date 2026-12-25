import { assertExternallyManagedDomain, assertUnmanagedHostname, MANAGED_RESELLER_TOKEN_PREFIX } from "../lib/resellerManagedHost";
import { requirePartnerFirstTermPaid } from "../middleware/partnerFirstTerm";
import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { prisma } from "@nexaflow/db";
import {
  ApiError,
  DomainDnsStatus,
  DomainPortalType,
  DomainSslStatus,
  DomainStatus,
  ErrorCodes,
  Permissions,
  TenantType,
  UserRole,
} from "@nexaflow/shared";
import { requireAuth, RequestWithAuth } from "../middleware/auth";
import {
  PartnerCapabilities,
  requirePartnerCapability,
  requirePermission,
  requirePlatformRequestPolicy,
} from "../middleware/rbac";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import {
  buildDomainRecords,
  checkDomain,
  getDomainRecordInstructions,
  normalizeDomain,
} from "../services/domain.service";
import {
  getWhiteLabelInfrastructureConfig,
  listWhiteLabelRemediationRuns,
  remediateWhiteLabelDomain,
  testWhiteLabelInfrastructureConnection,
  upsertWhiteLabelInfrastructureConfig,
} from "../services/whiteLabelInfrastructure.service";

const router = Router();

const listSchema = z.object({
  tenantId: z.string().cuid().optional(),
  portalType: z.nativeEnum(DomainPortalType).optional(),
  status: z.nativeEnum(DomainStatus).optional(),
});

const createSchema = z.object({
  tenantId: z.string().cuid().optional(),
  domain: z.string().min(3).max(253),
  // The other types are only kept for older rows: no portal answers on them.
  portalType: z.nativeEnum(DomainPortalType).refine((type) => type === DomainPortalType.CUSTOMER, "Only a customer portal can use its own domain."),
  isPrimary: z.boolean().optional(),
});

const updateSchema = z.object({
  isPrimary: z.boolean().optional(),
  status: z.nativeEnum(DomainStatus).optional(),
});

router.use(
  requireAuth,
  requirePlatformRequestPolicy,
  requirePermission(Permissions.WHITELABEL_CONFIG),
  requirePartnerCapability(PartnerCapabilities.BRANDING_MANAGE),
  requirePartnerFirstTermPaid,
);

async function getManageableTenantId(
  req: RequestWithAuth,
  requestedTenantId?: string,
) {
  if (req.userRole === UserRole.SUPER_ADMIN) {
    if (!requestedTenantId) return null;
    const tenant = await prisma.tenant.findUnique({
      where: { id: requestedTenantId },
    });
    if (!tenant)
      throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Tenant not found.");
    return requestedTenantId;
  }

  if (!req.tenantId) {
    throw new ApiError(
      ErrorCodes.MULTI_TENANT_VIOLATION,
      400,
      "Tenant context required for domain management.",
    );
  }

  if (!requestedTenantId || requestedTenantId === req.tenantId)
    return req.tenantId;

  const childTenant = await prisma.tenant.findFirst({
    where: {
      id: requestedTenantId,
      parentTenantId: req.tenantId,
      type: TenantType.BUSINESS,
    },
    select: { id: true },
  });

  if (!childTenant) {
    throw new ApiError(
      ErrorCodes.FORBIDDEN,
      403,
      "You can only manage domains for your partner account or customer accounts.",
    );
  }

  return requestedTenantId;
}

async function assertDomainAccess(req: RequestWithAuth, domainId: string) {
  const domain = await prisma.domain.findUnique({
    where: { id: domainId },
    include: { tenant: { select: { parentTenantId: true } } },
  });
  if (!domain)
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Domain not found.");
  if (req.userRole === UserRole.SUPER_ADMIN) return domain;

  if (
    req.tenantId &&
    (domain.tenantId === req.tenantId ||
      domain.partnerTenantId === req.tenantId ||
      domain.tenant.parentTenantId === req.tenantId)
  ) {
    return domain;
  }

  throw new ApiError(
    ErrorCodes.FORBIDDEN,
    403,
    "You do not have access to this domain.",
  );
}

async function assertNotPlatformSuspended(domainId: string) {
  const suspension = await prisma.auditLog.findFirst({
    where: {
      resource: "Domain", resourceId: domainId, newValues: { contains: '"status":"SUSPENDED"' },
      // Later edits also record the status, so look for the change itself.
      NOT: { oldValues: { contains: '"status":"SUSPENDED"' } },
    },
    orderBy: { createdAt: "desc" },
    select: { user: { select: { role: true } } },
  });
  if (suspension?.user.role === UserRole.SUPER_ADMIN) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "The platform team suspended this domain. Contact support to reactivate it.");
  }
}

function infrastructurePartnerId(
  req: RequestWithAuth,
  requested?: string,
): string {
  const partnerId =
    req.userRole === UserRole.SUPER_ADMIN ? requested : req.tenantId;
  if (!partnerId) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "partnerTenantId is required for infrastructure automation.",
    );
  }
  return partnerId;
}

const infrastructureQuerySchema = z.object({
  partnerTenantId: z.string().cuid().optional(),
});
const infrastructureConfigSchema = z.object({
  partnerTenantId: z.string().cuid().optional(),
  zoneId: z.string().trim().max(80).default(""),
  apiToken: z.string().trim().min(10).max(500).nullable().optional(),
  autoRemediation: z.boolean().default(false),
  emailSpfInclude: z.string().trim().max(120).nullable().optional(),
  emailDkimSelector: z.string().trim().max(120).nullable().optional(),
  emailDkimValue: z.string().trim().max(5000).nullable().optional(),
  emailDmarcPolicy: z.enum(["none", "quarantine", "reject"]).default("none"),
});

router.get(
  "/infrastructure-config",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const query = infrastructureQuerySchema.parse(req.query);
      const partnerId = infrastructurePartnerId(req, query.partnerTenantId);
      res.json({
        success: true,
        data: await getWhiteLabelInfrastructureConfig(partnerId),
      });
    } catch (err) {
      next(err);
    }
  },
);

router.put(
  "/infrastructure-config",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = infrastructureConfigSchema.parse(req.body);
      const partnerId = infrastructurePartnerId(req, body.partnerTenantId);
      const config = await upsertWhiteLabelInfrastructureConfig({
        partnerTenantId: partnerId,
        actorUserId: req.userId!,
        zoneId: body.zoneId,
        apiToken: body.apiToken,
        autoRemediation: body.autoRemediation,
        emailSpfInclude: body.emailSpfInclude,
        emailDkimSelector: body.emailDkimSelector,
        emailDkimValue: body.emailDkimValue,
        emailDmarcPolicy: body.emailDmarcPolicy,
      });
      await logAudit({
        tenantId: partnerId,
        userId: req.userId!,
        action: "UPDATE",
        resource: "WhiteLabelInfrastructureConfig",
        resourceId: config.id,
        newValues: {
          dnsProvider: config.dnsProvider,
          zoneId: config.zoneId,
          autoRemediation: config.autoRemediation,
          hasApiToken: config.hasApiToken,
          emailSpfInclude: config.emailSpfInclude,
          emailDkimSelector: config.emailDkimSelector,
          hasEmailDkimValue: config.hasEmailDkimValue,
          emailDmarcPolicy: config.emailDmarcPolicy,
        },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: config });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/infrastructure-config/test",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = infrastructureQuerySchema.parse(req.body ?? {});
      const partnerId = infrastructurePartnerId(req, body.partnerTenantId);
      const result = await testWhiteLabelInfrastructureConnection(partnerId);
      await logAudit({
        tenantId: partnerId,
        userId: req.userId!,
        action: "UPDATE",
        resource: "WhiteLabelInfrastructureConnectionTest",
        resourceId: partnerId,
        newValues: result,
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/remediation-runs",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const query = infrastructureQuerySchema.parse(req.query);
      const partnerId = infrastructurePartnerId(req, query.partnerTenantId);
      res.json({
        success: true,
        data: await listWhiteLabelRemediationRuns(partnerId),
      });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/:id/remediate",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = infrastructureQuerySchema.parse(req.body ?? {});
      const partnerId = infrastructurePartnerId(req, body.partnerTenantId);
      const run = await remediateWhiteLabelDomain({
        domainId: req.params.id,
        partnerTenantId: partnerId,
      });
      await logAudit({
        tenantId: partnerId,
        userId: req.userId!,
        action: "UPDATE",
        resource: "WhiteLabelInfrastructureRemediation",
        resourceId: run.id,
        newValues: {
          domainId: req.params.id,
          status: run.status,
          action: run.action,
        },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: run });
    } catch (err) {
      next(err);
    }
  },
);

// GET /api/v1/domains
router.get(
  "/",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const q = listSchema.parse(req.query);
      const requestedTenantId = await getManageableTenantId(req, q.tenantId);

      const where: Record<string, unknown> = { NOT: { verificationToken: { startsWith: MANAGED_RESELLER_TOKEN_PREFIX } } };
      if (q.portalType) where.portalType = q.portalType;
      if (q.status) where.status = q.status;

      if (req.userRole === UserRole.SUPER_ADMIN) {
        if (requestedTenantId) where.tenantId = requestedTenantId;
      } else if (q.tenantId) {
        where.tenantId = requestedTenantId;
      } else {
        where.OR = [
          { tenantId: requestedTenantId },
          { partnerTenantId: req.tenantId },
          { tenant: { parentTenantId: req.tenantId } },
        ];
      }

      const domains = await prisma.domain.findMany({
        where,
        orderBy: [{ isPrimary: "desc" }, { createdAt: "desc" }],
        include: {
          tenant: { select: { id: true, name: true, type: true } },
          partnerTenant: { select: { id: true, name: true } },
        },
      });

      res.json({
        success: true,
        data: domains.map((domain) => ({
          ...domain,
          records: getDomainRecordInstructions(domain),
        })),
      });
    } catch (err) {
      next(err);
    }
  },
);

// POST /api/v1/domains
router.post(
  "/",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = createSchema.parse(req.body);
      const tenantId = await getManageableTenantId(req, body.tenantId);
      if (!tenantId) {
        throw new ApiError(
          ErrorCodes.BAD_REQUEST,
          400,
          "tenantId is required when a SuperAdmin creates a domain.",
        );
      }

      if (req.userRole === UserRole.SUPER_ADMIN) {
        const owner = await prisma.tenant.findUnique({
          where: { id: tenantId }, select: { type: true, parentTenant: { select: { type: true } } },
        });
        if (owner?.type !== TenantType.WHITE_LABEL && owner?.parentTenant?.type !== TenantType.WHITE_LABEL) {
          throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Only a white-label partner or one of its customers can use its own domain.");
        }
      }

      const normalizedDomain = normalizeDomain(body.domain);
      assertUnmanagedHostname(normalizedDomain);
      const existing = await prisma.domain.findUnique({
        where: { domain: normalizedDomain },
      });
      if (existing) {
        throw new ApiError(
          ErrorCodes.CONFLICT,
          409,
          "Domain is already connected.",
        );
      }

      const records = buildDomainRecords(normalizedDomain, body.portalType);
      const partnerTenantId =
        req.userRole === UserRole.SUPER_ADMIN
          ? undefined
          : tenantId === req.tenantId
            ? undefined
            : req.tenantId;

      const created = await prisma.$transaction(async (tx) => {
        if (body.isPrimary) {
          await tx.domain.updateMany({
            where: { tenantId, portalType: body.portalType },
            data: { isPrimary: false },
          });
        }

        return tx.domain.create({
          data: {
            tenantId,
            partnerTenantId,
            domain: records.domain,
            portalType: records.portalType,
            verificationToken: records.verificationToken,
            cnameHost: records.cnameHost,
            cnameValue: records.cnameValue,
            txtHost: records.txtHost,
            txtValue: records.txtValue,
            isPrimary: body.isPrimary ?? false,
          },
          include: {
            tenant: { select: { id: true, name: true, type: true } },
            partnerTenant: { select: { id: true, name: true } },
          },
        });
      });

      await logAudit({
        tenantId,
        userId: req.userId!,
        action: "CREATE",
        resource: "Domain",
        resourceId: created.id,
        newValues: {
          domain: created.domain,
          portalType: created.portalType,
          isPrimary: created.isPrimary,
        },
        ...extractRequestMeta(req),
      });

      res.status(201).json({
        success: true,
        data: { ...created, records: getDomainRecordInstructions(created) },
      });
    } catch (err) {
      next(err);
    }
  },
);

// POST /api/v1/domains/:id/check
router.post(
  "/:id/check",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      await assertDomainAccess(req, req.params.id);
      const checked = await checkDomain(req.params.id);
      res.json({
        success: true,
        data: { ...checked, records: getDomainRecordInstructions(checked) },
      });
    } catch (err) {
      next(err);
    }
  },
);

// PATCH /api/v1/domains/:id
router.patch(
  "/:id",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = updateSchema.parse(req.body);
      const existing = await assertDomainAccess(req, req.params.id);
      assertExternallyManagedDomain(existing);

      if (
        body.status &&
        req.userRole !== UserRole.SUPER_ADMIN &&
        ![DomainStatus.SUSPENDED, DomainStatus.PENDING_DNS].includes(
          body.status,
        )
      ) {
        throw new ApiError(
          ErrorCodes.FORBIDDEN,
          403,
          "Only SuperAdmins can manually promote domain status.",
        );
      }

      // A suspension by the platform can only be lifted by the platform.
      if (body.status && existing.status === DomainStatus.SUSPENDED && req.userRole !== UserRole.SUPER_ADMIN) {
        await assertNotPlatformSuspended(existing.id);
      }
      // Nobody, including the platform team, can serve an unverified domain.
      const activating = body.status === DomainStatus.LIVE || body.status === DomainStatus.SSL_ACTIVE;
      if (activating && (existing.dnsStatus !== DomainDnsStatus.TXT_VERIFIED || existing.sslStatus !== DomainSslStatus.ACTIVE)) {
        throw new ApiError(ErrorCodes.CONFLICT, 409, "Verify both DNS records and the certificate first. Use Check to verify them.");
      }

      const updated = await prisma.$transaction(async (tx) => {
        if (body.isPrimary) {
          await tx.domain.updateMany({
            where: {
              tenantId: existing.tenantId,
              portalType: existing.portalType,
            },
            data: { isPrimary: false },
          });
        }
        const data: {
          isPrimary?: boolean;
          status?: DomainStatus;
          lastError?: string | null;
        } = {
          isPrimary: body.isPrimary,
          status: body.status,
        };
        if (activating) data.lastError = null;

        return tx.domain.update({
          where: { id: existing.id },
          data,
          include: {
            tenant: { select: { id: true, name: true, type: true } },
            partnerTenant: { select: { id: true, name: true } },
          },
        });
      });

      await logAudit({
        tenantId: updated.tenantId,
        userId: req.userId!,
        action: "UPDATE",
        resource: "Domain",
        resourceId: updated.id,
        oldValues: {
          isPrimary: existing.isPrimary,
          status: existing.status,
        },
        newValues: {
          isPrimary: updated.isPrimary,
          status: updated.status,
        },
        ...extractRequestMeta(req),
      });

      res.json({
        success: true,
        data: { ...updated, records: getDomainRecordInstructions(updated) },
      });
    } catch (err) {
      next(err);
    }
  },
);

// DELETE /api/v1/domains/:id
router.delete(
  "/:id",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const existing = await assertDomainAccess(req, req.params.id);
      assertExternallyManagedDomain(existing);
      // Removing and re-adding the domain would lift the suspension.
      if (existing.status === DomainStatus.SUSPENDED && req.userRole !== UserRole.SUPER_ADMIN) await assertNotPlatformSuspended(existing.id);
      await prisma.domain.delete({ where: { id: existing.id } });

      await logAudit({
        tenantId: existing.tenantId,
        userId: req.userId!,
        action: "DELETE",
        resource: "Domain",
        resourceId: existing.id,
        oldValues: {
          domain: existing.domain,
          portalType: existing.portalType,
        },
        ...extractRequestMeta(req),
      });

      res.json({ success: true, data: { deleted: true } });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
