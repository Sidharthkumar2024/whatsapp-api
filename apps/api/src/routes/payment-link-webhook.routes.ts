// Razorpay payment-link webhook setup (ADR-083). Same guards as the other
// integrations: feature "integrations" + INTEGRATION_MANAGE.
import { Router, Response, NextFunction } from "express";
import { Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { requireFeature } from "../services/features.service";
import { getApiUrl } from "../services/platformSettings.service";
import { getPaymentLinkWebhook, removePaymentLinkWebhook, setupPaymentLinkWebhook } from "../services/paymentLinkWebhook.service";
import { extractRequestMeta, logAudit } from "../services/audit.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requireFeature("integrations"), requirePermission(Permissions.INTEGRATION_MANAGE));
const apiBase = async () => (await getApiUrl()).replace(/\/+$/, "");

router.get("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getPaymentLinkWebhook(req.tenantId!, await apiBase()) });
  } catch (err) { next(err); }
});

// Set up, or make a new secret (the old one stops working at once).
router.post("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const out = await setupPaymentLinkWebhook(req.tenantId!, req.userId!, await apiBase());
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "RazorpayPaymentLinkWebhook", resourceId: out.webhook.connected ? out.webhook.id : undefined, newValues: { secretRotated: true }, ...extractRequestMeta(req) });
    res.json({ success: true, data: out });
  } catch (err) { next(err); }
});

router.delete("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    await removePaymentLinkWebhook(req.tenantId!);
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "DELETE", resource: "RazorpayPaymentLinkWebhook", ...extractRequestMeta(req) });
    res.json({ success: true, data: { removed: true } });
  } catch (err) { next(err); }
});

export default router;
