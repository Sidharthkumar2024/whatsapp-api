import { Router } from "express";
import { z } from "zod";
import { Permissions, UserRole } from "@nexaflow/shared";
import { requireTenantScope, type RequestWithAuth } from "../middleware/auth";
import { PartnerCapabilities, requirePartnerCapability, requirePermission, requireRole } from "../middleware/rbac";
import { extractRequestMeta } from "../services/audit.service";
import { listPartnerRetailPrices, partnerRetailPriceInput, savePartnerRetailPrice } from "../services/partnerRetailPricing.service";

// Mounted after the partner router's auth, tenant scope and WHITE_LABEL role guards.
const router = Router();
router.use(requireRole(UserRole.WHITE_LABEL_ADMIN), requireTenantScope, requirePartnerCapability(PartnerCapabilities.FINANCE_MANAGE));

router.get("/", requirePermission(Permissions.BILLING_VIEW), async (req: RequestWithAuth, res, next) => {
  try {
    res.json({ success: true, data: await listPartnerRetailPrices(req.tenantId!) });
  } catch (error) { next(error); }
});

router.put("/:planId", requirePermission(Permissions.BILLING_MANAGE), async (req: RequestWithAuth, res, next) => {
  try {
    const planId = z.string().cuid().parse(req.params.planId);
    const input = partnerRetailPriceInput.parse(req.body);
    const saved = await savePartnerRetailPrice({
      ...input, planId, partnerTenantId: req.tenantId!, updatedByUserId: req.userId!, ...extractRequestMeta(req),
    });
    res.json({ success: true, data: saved });
  } catch (error) { next(error); }
});

export default router;
