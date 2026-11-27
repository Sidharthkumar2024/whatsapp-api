// ============================================================================
// Partner applications.
//   publicPartnerApplicationRouter — POST from the public "Become a partner"
//     form (no auth, rate limited where mounted, honeypot field).
//   default router — Super Admin review queue: list, approve, reject.
//     Approval creates a partner account, so it needs TENANT_MUTATE and is
//     audited.
// ============================================================================

import { Router, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { PartnerModel } from "@nexaflow/db";
import { UserRole } from "@nexaflow/shared";
import { requireAuth, RequestWithAuth } from "../middleware/auth";
import { PlatformCapabilities, requirePlatformCapability, requireRole } from "../middleware/rbac";
import { logAudit, extractRequestMeta } from "../services/audit.service";
import {
  approvePartnerApplication, listPartnerApplications, rejectPartnerApplication, submitPartnerApplication,
} from "../services/partnerApplication.service";
import {
  listPaidWhiteLabelRegistrationTiers, requestResellerRegistration, requestWhiteLabelRegistration,
} from "../services/resellerRegistration.service";

const applySchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(160),
  phone: z.string().trim().regex(/^\+?[0-9 ()-]{8,20}$/, "Enter a valid phone number."),
  company: z.string().trim().min(2).max(120),
  city: z.string().trim().max(80).nullable().optional(),
  website: z.string().trim().max(200).nullable().optional(),
  tierCode: z.string().trim().max(40).nullable().optional(),
  expectedCustomers: z.number().int().min(0).max(100_000).nullable().optional(),
  message: z.string().trim().max(1000).nullable().optional(),
  /** Honeypot: hidden on the form, so only bots fill it. */
  companyFax: z.string().max(200).optional(),
});

const resellerRegistrationSchema = applySchema.pick({ name: true, email: true, company: true, companyFax: true }).extend({
  phone: applySchema.shape.phone.optional(),
  website: z.string().trim().max(200).optional(),
}).strict();
const whiteLabelRegistrationSchema = resellerRegistrationSchema.extend({
  tierCode: z.string().trim().min(1).max(40),
});

export const publicPartnerApplicationRouter = Router();

publicPartnerApplicationRouter.post("/", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { companyFax, ...body } = applySchema.parse(req.body);
    // Bots get the same reply as people, but nothing is stored.
    if (!companyFax) await submitPartnerApplication(body, req.ip);
    res.status(201).json({ success: true, data: { received: true } });
  } catch (err) {
    next(err);
  }
});

publicPartnerApplicationRouter.post("/register-reseller", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { companyFax, ...body } = resellerRegistrationSchema.parse(req.body);
    if (!companyFax) await requestResellerRegistration(body);
    res.status(202).json({ success: true, data: { received: true } });
  } catch (err) {
    next(err);
  }
});

publicPartnerApplicationRouter.get("/white-label-tiers", async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const data = await listPaidWhiteLabelRegistrationTiers();
    res.set("Cache-Control", "no-store").json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

publicPartnerApplicationRouter.post("/register-white-label", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { companyFax, ...input } = whiteLabelRegistrationSchema.parse(req.body);
    if (!companyFax) await requestWhiteLabelRegistration(input);
    res.status(202).json({ success: true, data: { received: true } });
  } catch (error) {
    next(error);
  }
});

const router = Router();
router.use(requireAuth, requireRole(UserRole.SUPER_ADMIN));
const tenantMutate = requirePlatformCapability(PlatformCapabilities.TENANT_MUTATE);

router.get("/", async (req, res: Response, next: NextFunction) => {
  try {
    const status = z.enum(["PENDING", "APPROVED", "REJECTED"]).optional().parse(req.query.status || undefined);
    res.json({ success: true, data: await listPartnerApplications(status) });
  } catch (err) {
    next(err);
  }
});

router.post("/:id/approve", tenantMutate, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = z.object({
      tierCode: z.string().trim().max(40).nullable().optional(),
      partnerModel: z.nativeEnum(PartnerModel).optional(),
      note: z.string().trim().max(500).nullable().optional(),
    }).strict().parse(req.body ?? {});
    const result = await approvePartnerApplication(req.params.id, req.userId!, body);
    await logAudit({
      tenantId: result.tenant.id, userId: req.userId!, action: "PARTNER_APPLICATION_APPROVED", resource: "PartnerApplication", resourceId: req.params.id,
      newValues: { status: "APPROVED", partnerTenantId: result.tenant.id, partnerModel: result.tenant.partnerModel, partnerTierId: result.tenant.partnerTierId },
      ...extractRequestMeta(req),
    });
    res.json({ success: true, data: { partnerTenantId: result.tenant.id, ownerEmail: result.owner.email, inviteUrl: result.inviteUrl, emailed: result.emailed } });
  } catch (err) {
    next(err);
  }
});

router.post("/:id/reject", tenantMutate, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { note } = z.object({ note: z.string().trim().max(500).nullable().optional() }).strict().parse(req.body ?? {});
    const app = await rejectPartnerApplication(req.params.id, req.userId!, note ?? null);
    await logAudit({
      tenantId: null, userId: req.userId!, action: "PARTNER_APPLICATION_REJECTED", resource: "PartnerApplication", resourceId: app.id,
      newValues: { status: "REJECTED", reviewNote: app.reviewNote }, ...extractRequestMeta(req),
    });
    res.json({ success: true, data: app });
  } catch (err) {
    next(err);
  }
});

export default router;
