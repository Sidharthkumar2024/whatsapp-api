import { Router } from "express";
import { z } from "zod";
import { Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, type RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { extractRequestMeta } from "../services/audit.service";
import { createAdSetupSchema, updateAdSetupSchema, getWhatsAppAdsOptions, listWhatsAppAdSetups, getWhatsAppAdSetup, createWhatsAppAdSetup, updateWhatsAppAdSetup } from "../services/whatsappAdsSetup.service";
import { getWhatsAppAdsReport, whatsAppAdsReportCsv, whatsAppAdsReportSchema } from "../services/whatsappAdsReport.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requirePermission(Permissions.META_ADS_VIEW, Permissions.CONVERSATION_READ));
const scope = (req: RequestWithAuth) => ({ tenantId: req.tenantId!, userId: req.userId! });
const setupId = z.string().cuid();
router.use((_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); });
router.get("/options", async (req: RequestWithAuth, res, next) => {
  try { res.json({ success: true, data: await getWhatsAppAdsOptions(scope(req)) }); } catch (error) { next(error); }
});
router.get("/setups", async (req: RequestWithAuth, res, next) => {
  try { const query = z.object({ cursor: z.string().min(1).max(256).optional() }).strict().parse(req.query);
    res.json({ success: true, data: await listWhatsAppAdSetups(scope(req), query.cursor) }); } catch (error) { next(error); }
});
router.get("/setups/:id", async (req: RequestWithAuth, res, next) => {
  try { res.json({ success: true, data: await getWhatsAppAdSetup(scope(req), setupId.parse(req.params.id)) }); } catch (error) { next(error); }
});
router.post("/setups", requirePermission(Permissions.META_ADS_MANAGE), async (req: RequestWithAuth, res, next) => {
  try { const result = await createWhatsAppAdSetup(scope(req), createAdSetupSchema.parse(req.body), { actorUserId: req.actorUserId, ...extractRequestMeta(req) });
    res.status(result.changed ? 201 : 200).json({ success: true, data: result.value }); } catch (error) { next(error); }
});
router.patch("/setups/:id", requirePermission(Permissions.META_ADS_MANAGE), async (req: RequestWithAuth, res, next) => {
  try { const result = await updateWhatsAppAdSetup(scope(req), setupId.parse(req.params.id), updateAdSetupSchema.parse(req.body), { actorUserId: req.actorUserId, ...extractRequestMeta(req) });
    res.json({ success: true, data: result.value }); } catch (error) { next(error); }
});
router.get("/results", async (req: RequestWithAuth, res, next) => {
  try { res.json({ success: true, data: await getWhatsAppAdsReport(scope(req), whatsAppAdsReportSchema.parse(req.query)) }); } catch (error) { next(error); }
});
router.get("/results.csv", async (req: RequestWithAuth, res, next) => {
  try { const report = await getWhatsAppAdsReport(scope(req), whatsAppAdsReportSchema.parse(req.query), true);
    res.set({ "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="whatsapp-ad-results.csv"', "X-Content-Type-Options": "nosniff" }).send(whatsAppAdsReportCsv(report)); } catch (error) { next(error); }
});
export default router;
