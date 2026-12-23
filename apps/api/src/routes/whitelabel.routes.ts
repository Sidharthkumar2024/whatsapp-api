import { Router } from "express";
import { z } from "zod";
import { ApiError, DomainStatus, ErrorCodes, Permissions, UserRole } from "@nexaflow/shared";
import { requireAuth, RequestWithAuth } from "../middleware/auth";
import { requirePartnerFirstTermPaid } from "../middleware/partnerFirstTerm";
import {
  PartnerCapabilities,
  partnerRoleHasCapability,
  requirePartnerCapability,
  requirePermission,
} from "../middleware/rbac";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import {
  getBranding,
  updateBranding,
  resetBrandingField,
  resetBrandingTheme,
  generateBrandingCss,
  prepareWhiteLabelSetup,
} from "../services/whitelabel.service";
import { checkDomain, getDomainRecordInstructions } from "../services/domain.service";
import { applyWhiteLabelSetupDns } from "../services/whiteLabelInfrastructure.service";
import { requestWhiteLabelSetupEmail, whiteLabelSetupEmailStatus } from "../services/whiteLabelSetupEmail.service";
import { requestPublicUrl } from "../services/flow/flowHttp";
import {
  checkEmailDomain,
  verifyAndPersistEmailDomain,
} from "../services/emailDomain.service";
import { prisma } from "@nexaflow/db";
import { deletePartnerSmtp, getPartnerSmtp, savePartnerSmtp, testPartnerSmtp } from "../services/partnerSmtp.service";

const router = Router();

// ============================================================================
// SCHEMAS
// ============================================================================

const brandingUrl = z.string().trim().url().max(2_000).regex(/^https?:\/\//i, "Use a web address that starts with https://.");
/** Goes into generated CSS, so only characters found in font names. */
const fontName = z.string().trim().min(1).max(100).regex(/^[\p{L}\p{N} ,_'-]+$/u, "Use a font name like Inter or Open Sans.");

const updateBrandingSchema = z.object({
  // null clears the picture.
  logoUrl: brandingUrl.nullable().optional(),
  logoSquareUrl: brandingUrl.nullable().optional(),
  faviconUrl: brandingUrl.nullable().optional(),
  primaryColor: z
    .string()
    .regex(/^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/)
    .optional(),
  secondaryColor: z
    .string()
    .regex(/^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/)
    .optional(),
  accentColor: z
    .string()
    .regex(/^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/)
    .optional(),
  fontFamily: fontName.optional(),
  fontUrl: brandingUrl.optional(),
  customCss: z.string().max(10000).optional(),
});

const resetFieldSchema = z.object({
  field: z.enum([
    "logoUrl",
    "logoSquareUrl",
    "faviconUrl",
    "primaryColor",
    "secondaryColor",
    "accentColor",
    "fontFamily",
    "fontUrl",
    "customCss",
  ]),
});
const resetBrandingSchema = z.union([
  resetFieldSchema,
  z.object({ scope: z.literal("theme") }).strict(),
]);

const setupSchema = z.object({
  domain: z.string().trim().min(3).max(253),
  applyDns: z.boolean().default(false),
  payment: z.object({
    tierId: z.string().trim().min(1).max(120),
    amountPaise: z.number().int().positive().max(2_147_483_647),
    termMonths: z.number().int().positive().max(120),
  }).strict().optional(),
  branding: updateBrandingSchema.omit({ fontUrl: true, customCss: true }).extend({
    brandName: z.string().trim().min(1).max(60).optional(),
    logoUrl: brandingUrl.optional(),
    logoSquareUrl: brandingUrl.optional(),
    faviconUrl: brandingUrl.optional(),
  }).strict().default({}),
}).strict();

// ============================================================================
// MIDDLEWARE
// ============================================================================

router.use(requireAuth);
router.use(requirePermission(Permissions.WHITELABEL_CONFIG));
// Branding, theme & domains are Owner-only within a partner (T-030b).
// SUPER_ADMIN and other platform roles pass through (see requirePartnerRole).
router.use(requirePartnerCapability(PartnerCapabilities.BRANDING_MANAGE));

type SetupDomain = Parameters<typeof getDomainRecordInstructions>[0] & {
  id: string;
  domain: string;
  status: string;
  dnsStatus: string;
  sslStatus: string;
  lastError: string | null;
};

async function readSetupStatus(current: SetupDomain, paused: boolean, checkFailed = false) {
  let loginUrl: string | null = null;
  if (!checkFailed && current.status === DomainStatus.LIVE && !paused) {
    const webOrigin = `https://${current.domain}`;
    const response = await requestPublicUrl(`${webOrigin}/api/white-label-ready`, {
      method: "GET",
      headers: {},
      signal: AbortSignal.timeout(5000),
      maxResponseBytes: 128,
    }).catch(() => null);
    if (response?.status === 200 && response.body === "nexaflow-white-label") loginUrl = `${webOrigin}/login`;
  }

  return {
    domain: {
      id: current.id, domain: current.domain, status: current.status,
      dnsStatus: current.dnsStatus, sslStatus: current.sslStatus, lastError: current.lastError,
      records: getDomainRecordInstructions(current),
    },
    paused, checkFailed, loginUrl,
  };
}

router.get("/setup/:id", requirePartnerFirstTermPaid, async (req: RequestWithAuth, res, next) => {
  try {
    if (req.userRole !== UserRole.WHITE_LABEL_ADMIN || !req.tenantId) {
      throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Partner owner access is required.");
    }
    const domain = await prisma.domain.findFirst({
      where: { id: req.params.id, tenantId: req.tenantId, portalType: "CUSTOMER", tenant: { type: "WHITE_LABEL", status: "ACTIVE" } },
      include: { tenant: { select: { domainAsleepSince: true } } },
    });
    if (!domain) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Customer portal domain not found.");
    const data = await readSetupStatus(domain, Boolean(domain.tenant.domainAsleepSince));
    const setupEmail = req.query.email === "1" && !req.actorUserId && !req.impersonating && req.userId
      ? await whiteLabelSetupEmailStatus({ tenantId: req.tenantId, domainId: domain.id, ownerId: req.userId })
      : undefined;
    res.json({ success: true, data: { ...data, setupEmail } });
  } catch (error) {
    next(error);
  }
});

router.post("/setup", (req: RequestWithAuth, res, next) => {
  // Existing paid accounts and the current plan-first UI keep the early gate.
  // An explicit legacy setup payment is validated and settled atomically below.
  if (req.body?.payment !== undefined) return next();
  return requirePartnerFirstTermPaid(req, res, next);
}, async (req: RequestWithAuth, res, next) => {
  try {
    if (req.userRole !== UserRole.WHITE_LABEL_ADMIN || !req.tenantId) {
      throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Partner owner access is required.");
    }
    const body = setupSchema.parse(req.body);
    if (body.payment && (req.impersonating || req.actorUserId ||
      !partnerRoleHasCapability(req.partnerRole, PartnerCapabilities.FINANCE_MANAGE))) {
      throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Use your own partner owner account to pay the tier fee.");
    }
    const tenantId = req.tenantId;
    const meta = extractRequestMeta(req);
    const paymentRequest = body.payment ? { quote: body.payment, userId: req.userId!, ...meta } : undefined;
    const setup = await prepareWhiteLabelSetup(tenantId, body.domain, body.branding, new Date(), paymentRequest);
    await logAudit({
      tenantId,
      userId: req.userId!,
      action: setup.created ? "CREATE" : "UPDATE",
      resource: "WhiteLabelSetup",
      resourceId: setup.domain.id,
      newValues: { domain: setup.domain.domain, brandingFields: Object.keys(body.branding), applyDns: body.applyDns },
      ...meta,
    });

    const setupEmail = (setup.created || body.payment) && !req.actorUserId && !req.impersonating && req.userId
      ? await requestWhiteLabelSetupEmail({ tenantId, domainId: setup.domain.id, ownerId: req.userId }).catch(() => "FAILED" as const)
      : undefined;

    let dns = null;
    if (body.applyDns && setup.domain.status !== DomainStatus.LIVE) {
      try {
        dns = await applyWhiteLabelSetupDns({ partnerTenantId: tenantId, domainId: setup.domain.id, actorUserId: req.userId! });
      } catch {
        dns = { status: "skipped", reason: "Automatic DNS did not finish. Retry or add the displayed records manually." };
      }
    }

    const checked = await checkDomain(setup.domain.id).catch(() => null);
    res.status(setup.created ? 201 : 200).json({
      success: true,
      data: {
        branding: setup.branding,
        dns,
        payment: setup.payment,
        setupEmail,
        ...await readSetupStatus(checked ?? setup.domain, setup.asleep, !checked),
      },
    });
  } catch (error) {
    next(error);
  }
});

// The setup POST above checks payment inside the same transaction as setup.
router.use(requirePartnerFirstTermPaid);

router.post("/setup/:id/email", async (req: RequestWithAuth, res, next) => {
  try {
    if (req.userRole !== UserRole.WHITE_LABEL_ADMIN || !req.tenantId || !req.userId || req.actorUserId || req.impersonating) {
      throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Use your own partner owner account to send the setup email.");
    }
    const setupEmail = await requestWhiteLabelSetupEmail({
      tenantId: req.tenantId, domainId: req.params.id, ownerId: req.userId,
    }, true);
    if (!setupEmail) throw new ApiError(ErrorCodes.CONFLICT, 409, "A saved domain, active paid term and verified owner email are required.");
    res.json({ success: true, data: { setupEmail } });
  } catch (error) {
    next(error);
  }
});

// ============================================================================
// ROUTES
// ============================================================================

/**
 * GET /api/v1/partner/whitelabel
 *
 * Get current branding configuration
 * - Returns existing branding or creates default
 */
router.get("/", async (req: RequestWithAuth, res, next) => {
  try {
    const branding = await getBranding(req.tenantId!);

    res.json({
      success: true,
      data: branding,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/v1/partner/whitelabel/css
 *
 * Generate CSS for branding
 * - Returns CSS variables that can be injected into frontend
 */
router.get("/css", async (req: RequestWithAuth, res, next) => {
  try {
    const branding = await getBranding(req.tenantId!);
    const css = generateBrandingCss(branding);

    res.setHeader("Content-Type", "text/css");
    res.send(css);
  } catch (error) {
    next(error);
  }
});

/**
 * PUT /api/v1/partner/whitelabel
 *
 * Update branding configuration
 * - Validates all inputs (colors, URLs)
 * - Supports partial updates
 */
router.put("/", async (req: RequestWithAuth, res, next) => {
  try {
    const body = updateBrandingSchema.parse(req.body);

    const updated = await updateBranding(req.tenantId!, body);

    // Audit log
    await logAudit({
      tenantId: req.tenantId!,
      userId: req.userId!,
      action: "UPDATE",
      resource: "BRANDING",
      resourceId: updated.id,
      newValues: {
        changes: Object.keys(body).filter(
          (key) => body[key as keyof typeof body] !== undefined,
        ),
      },
      ...extractRequestMeta(req),
    });

    res.json({
      success: true,
      data: updated,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/v1/partner/whitelabel/reset
 *
 * Reset one branding field, or reset the theme colors and font family together.
 */
router.post("/reset", async (req: RequestWithAuth, res, next) => {
  try {
    const body = resetBrandingSchema.parse(req.body);

    const updated = "field" in body
      ? await resetBrandingField(req.tenantId!, body.field)
      : await resetBrandingTheme(req.tenantId!);

    // Audit log
    await logAudit({
      tenantId: req.tenantId!,
      userId: req.userId!,
      action: "UPDATE",
      resource: "BRANDING",
      resourceId: updated.id,
      newValues: "field" in body ? { resetField: body.field } : { resetScope: body.scope },
      ...extractRequestMeta(req),
    });

    res.json({
      success: true,
      data: updated,
    });
  } catch (error) {
    next(error);
  }
});

// Registered before DELETE /:field, which would otherwise catch "/smtp".
// DELETE /api/v1/partner/whitelabel/smtp — back to platform email.
router.delete("/smtp", async (req: RequestWithAuth, res, next) => {
  try {
    await deletePartnerSmtp(req.tenantId!);
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "DELETE", resource: "PartnerSmtpConfig", resourceId: req.tenantId!, ...extractRequestMeta(req) });
    res.json({ success: true, data: null });
  } catch (err) {
    next(err);
  }
});

/**
 * DELETE /api/v1/partner/whitelabel/:field
 *
 * Delete (clear) a specific branding field
 */
router.delete("/:field", async (req: RequestWithAuth, res, next) => {
  try {
    const { field } = req.params;

    // Validate field name
    const validFields = [
      "logoUrl",
      "logoSquareUrl",
      "faviconUrl",
      "customCss",
      "fontUrl",
    ];

    if (!validFields.includes(field)) {
      throw new ApiError(
        ErrorCodes.BAD_REQUEST,
        400,
        `Cannot delete field '${field}'. Only clearable fields: ${validFields.join(", ")}`,
      );
    }

    const updated = await resetBrandingField(req.tenantId!, field as any);

    // Audit log
    await logAudit({
      tenantId: req.tenantId!,
      userId: req.userId!,
      action: "DELETE",
      resource: "BRANDING",
      resourceId: updated.id,
      newValues: {
        deletedField: field,
      },
      ...extractRequestMeta(req),
    });

    res.json({
      success: true,
      data: updated,
    });
  } catch (error) {
    next(error);
  }
});

// ===========================================================================
// Public profile: what customers see on the partner's sign-in, sign-up and
// "service paused" pages. Empty strings clear a field.
// ===========================================================================

const webUrl = z.string().trim().max(500).url()
  .refine((u) => /^https?:\/\//i.test(u), "Use an http(s) link.");
const optional = <T extends z.ZodTypeAny>(schema: T) =>
  z.union([z.literal("").transform(() => null), z.null(), schema]).optional();
const phone = z.string().trim().regex(/^\+?[0-9 ()-]{6,20}$/, "Enter a valid phone number.");

const profileSchema = z.object({
  brandName: optional(z.string().trim().min(1).max(60)),
  logoDarkUrl: optional(webUrl),
  loginTitle: optional(z.string().trim().min(1).max(80)),
  loginSubtitle: optional(z.string().trim().min(1).max(200)),
  supportEmail: optional(z.string().trim().email().max(160)),
  supportPhone: optional(phone),
  supportWhatsapp: optional(phone),
  termsUrl: optional(webUrl),
  privacyUrl: optional(webUrl),
}).strict();

const PROFILE_FIELDS = {
  brandName: true, logoDarkUrl: true, loginTitle: true, loginSubtitle: true, supportEmail: true,
  supportPhone: true, supportWhatsapp: true, termsUrl: true, privacyUrl: true,
} as const;

// GET /api/v1/partner/whitelabel/profile
router.get("/profile", async (req: RequestWithAuth, res, next) => {
  try {
    const row = await prisma.branding.findUnique({ where: { tenantId: req.tenantId! }, select: PROFILE_FIELDS });
    res.json({ success: true, data: row ?? Object.fromEntries(Object.keys(PROFILE_FIELDS).map((k) => [k, null])) });
  } catch (err) {
    next(err);
  }
});

// PUT /api/v1/partner/whitelabel/profile
router.put("/profile", async (req: RequestWithAuth, res, next) => {
  try {
    const body = profileSchema.parse(req.body);
    const row = await prisma.branding.upsert({
      where: { tenantId: req.tenantId! },
      create: { tenantId: req.tenantId!, ...body },
      update: body,
      select: PROFILE_FIELDS,
    });
    await logAudit({
      tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "BRANDING", resourceId: req.tenantId!,
      newValues: { profileChanges: Object.keys(body) }, ...extractRequestMeta(req),
    });
    res.json({ success: true, data: row });
  } catch (err) {
    next(err);
  }
});

// ===========================================================================
// Partner's own SMTP server (emails for the partner and its customers)
// ===========================================================================

const smtpSchema = z.object({
  host: z.string().trim().toLowerCase().min(3).max(253).regex(/^[a-z0-9.-]+$/, "Enter a host name like smtp.yourdomain.com."),
  port: z.number().int(),
  secure: z.boolean(),
  username: z.string().trim().min(1).max(200),
  password: z.string().max(500).optional(),
  fromEmail: z.string().trim().email().max(160),
  fromName: z.string().trim().min(1).max(80),
  enabled: z.boolean(),
}).strict();

// GET /api/v1/partner/whitelabel/smtp
router.get("/smtp", async (req: RequestWithAuth, res, next) => {
  try {
    res.json({ success: true, data: await getPartnerSmtp(req.tenantId!) });
  } catch (err) {
    next(err);
  }
});

// PUT /api/v1/partner/whitelabel/smtp
router.put("/smtp", async (req: RequestWithAuth, res, next) => {
  try {
    const body = smtpSchema.parse(req.body);
    const { config, changed } = await savePartnerSmtp(req.tenantId!, body, req.userId!);
    await logAudit({
      tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "PartnerSmtpConfig", resourceId: req.tenantId!,
      newValues: { host: config.host, port: config.port, username: config.username, fromEmail: config.fromEmail, enabled: config.enabled, passwordChanged: !!body.password?.trim(), needsTest: changed },
      ...extractRequestMeta(req),
    });
    res.json({ success: true, data: config });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/partner/whitelabel/smtp/test  { to }
router.post("/smtp/test", async (req: RequestWithAuth, res, next) => {
  try {
    const { to } = z.object({ to: z.string().trim().email().max(160) }).strict().parse(req.body);
    const result = await testPartnerSmtp(req.tenantId!, to);
    res.json({ success: true, data: { ...result, config: await getPartnerSmtp(req.tenantId!) } });
  } catch (err) {
    next(err);
  }
});


// ===========================================================================
// T-041: Custom email sender domain
// ===========================================================================

const emailSenderSchema = z.object({
  emailFromAddress: z.string().email().max(120).nullable().optional(),
  emailFromName: z.string().trim().max(80).nullable().optional(),
});

// GET /api/v1/partner/whitelabel/email-sender
router.get("/email-sender", async (req: RequestWithAuth, res, next) => {
  try {
    const t = await prisma.tenant.findUnique({
      where: { id: req.tenantId! },
      select: {
        emailFromAddress: true,
        emailFromName: true,
        emailDomainVerifiedAt: true,
        emailDomainLastError: true,
      },
    });
    res.json({ success: true, data: t });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/v1/partner/whitelabel/email-sender
// Saves the from-address + display name. Does NOT auto-verify;
// operator clicks "Verify domain" after saving to run the DNS check.
router.patch("/email-sender", async (req: RequestWithAuth, res, next) => {
  try {
    const body = emailSenderSchema.parse(req.body);
    const data: Record<string, unknown> = {};
    if (body.emailFromAddress !== undefined) {
      const current = await prisma.tenant.findUnique({ where: { id: req.tenantId! }, select: { emailFromAddress: true } });
      data.emailFromAddress = body.emailFromAddress;
      // The check is about the domain: only a different domain needs a new one.
      const domainOf = (address?: string | null) => address?.split("@")[1]?.toLowerCase() ?? null;
      if (domainOf(current?.emailFromAddress) !== domainOf(body.emailFromAddress)) {
        data.emailDomainVerifiedAt = null;
        data.emailDomainLastError = null;
      }
    }
    if (body.emailFromName !== undefined) {
      data.emailFromName = body.emailFromName;
    }
    const updated = await prisma.tenant.update({
      where: { id: req.tenantId! },
      data,
      select: {
        emailFromAddress: true,
        emailFromName: true,
        emailDomainVerifiedAt: true,
        emailDomainLastError: true,
      },
    });
    await logAudit({
      tenantId: req.tenantId!,
      userId: req.userId!,
      action: "UPDATE",
      resource: "Tenant",
      resourceId: req.tenantId!,
      newValues: body as Record<string, unknown>,
      ...extractRequestMeta(req),
    });
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/partner/whitelabel/email-sender/verify
// Runs DNS check + persists the result. Returns the structured
// check so the UI can show pass/fail per-record.
router.post("/email-sender/verify", async (req: RequestWithAuth, res, next) => {
  try {
    const result = await verifyAndPersistEmailDomain(req.tenantId!);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/partner/whitelabel/email-sender/preview
// Dry-run check for a domain WITHOUT persisting (e.g. while the
// operator is still typing). Useful for the "test" button on the
// settings form.
const previewSchema = z.object({ domain: z.string().min(3).max(120) });
router.post(
  "/email-sender/preview",
  async (req: RequestWithAuth, res, next) => {
    try {
      const { domain } = previewSchema.parse(req.body);
      const result = await checkEmailDomain(domain);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
