import { Router } from "express";
import { z } from "zod";
import { Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, type RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { requireFeature } from "../services/features.service";
import { extractRequestMeta } from "../services/audit.service";
import { getShopifyCatalogImport, importShopifyCatalog } from "../services/shopifyCatalog.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requireFeature("integrations"), requirePermission(Permissions.INTEGRATION_MANAGE, Permissions.COMMERCE_MANAGE));
const id = z.string().cuid();
const input = z.object({ catalogId: id, after: z.string().min(1).max(4096).optional() }).strict();
router.get("/:integrationId/catalog-import", async (req: RequestWithAuth, res, next) => {
  try {
    const data = await getShopifyCatalogImport({ tenantId: req.tenantId!, userId: req.userId! }, id.parse(req.params.integrationId));
    res.set("Cache-Control", "private, no-store").json({ success: true, data });
  } catch (error) { next(error); }
});
router.post("/:integrationId/catalog-import", async (req: RequestWithAuth, res, next) => {
  try {
    const data = await importShopifyCatalog({ tenantId: req.tenantId!, userId: req.userId!, ...extractRequestMeta(req) }, id.parse(req.params.integrationId), input.parse(req.body));
    res.set("Cache-Control", "private, no-store").json({ success: true, data });
  } catch (error) { next(error); }
});
export default router;
