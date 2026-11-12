// Refer & earn (ADR-080). Businesses see their link and earnings; Super
// Admins see referrers and pay or cancel earnings.
import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { UserRole } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { PlatformCapabilities, requirePlatformCapability, requireRole } from "../middleware/rbac";
import { getCustomerReferralOverview, listReferralCommissions, listReferrers, payReferrer, voidReferralCommission } from "../services/customerReferral.service";
import { getWebUrl } from "../services/platformSettings.service";
import { extractRequestMeta, logAudit } from "../services/audit.service";

export const referralsRouter = Router();
referralsRouter.use(requireAuth, requireTenantScope, requireRole(UserRole.BUSINESS_ADMIN));

referralsRouter.get("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const webUrl = process.env.WEB_BASE_URL?.trim() || await getWebUrl();
    res.json({ success: true, data: await getCustomerReferralOverview(req.tenantId!, webUrl) });
  } catch (err) { next(err); }
});

export const adminReferralsRouter = Router();
adminReferralsRouter.use(requireAuth, requireRole(UserRole.SUPER_ADMIN));

adminReferralsRouter.get("/", requirePlatformCapability(PlatformCapabilities.READ), async (_req, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await listReferrers() });
  } catch (err) { next(err); }
});

adminReferralsRouter.get("/:tenantId/earnings", requirePlatformCapability(PlatformCapabilities.READ), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await listReferralCommissions(req.params.tenantId) });
  } catch (err) { next(err); }
});

const paySchema = z.object({
  currency: z.string().trim().regex(/^[A-Za-z]{3}$/),
  method: z.enum(["WALLET_CREDIT", "BANK"]),
  payoutRef: z.string().trim().max(120).optional(),
});
adminReferralsRouter.post("/:tenantId/pay", requirePlatformCapability(PlatformCapabilities.FINANCE_MUTATE), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = paySchema.parse(req.body);
    const result = await payReferrer({ referrerTenantId: req.params.tenantId, ...body, actorUserId: req.userId! });
    await logAudit({ tenantId: req.params.tenantId, userId: req.userId!, action: "UPDATE", resource: "CustomerReferralPayout", resourceId: result.payoutRef, newValues: result, ...extractRequestMeta(req) });
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
});

const voidSchema = z.object({ reason: z.string().trim().min(3).max(300) });
adminReferralsRouter.post("/earnings/:id/void", requirePlatformCapability(PlatformCapabilities.FINANCE_MUTATE), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { reason } = voidSchema.parse(req.body);
    const row = await voidReferralCommission(req.params.id, reason);
    await logAudit({ tenantId: row?.referrerTenantId ?? null, userId: req.userId!, action: "UPDATE", resource: "CustomerReferralCommission", resourceId: req.params.id, newValues: { status: "VOID", reason }, ...extractRequestMeta(req) });
    res.json({ success: true, data: row });
  } catch (err) { next(err); }
});
