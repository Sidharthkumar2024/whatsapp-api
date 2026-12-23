// Lead sources (ADR-107). Business admins only: the page shows full phone
// numbers and private URLs.
import { Router, type NextFunction, type Response } from "express";
import { z } from "zod";
import { Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, type RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import { requireFeature } from "../services/features.service";
import { getApiUrl } from "../services/platformSettings.service";
import { LEAD_SOURCE_KINDS, type LeadSourceKind } from "../services/leadSourceParse";
import {
  createLeadSource, deleteLeadSource, leadSourceInputSchema, leadSourceSummary, listLeads, listLeadSources, MAX_LEAD_SOURCES,
  revealLeadSourceUrl, rotateLeadSourceUrl, sendTestLead, setIndiaMartKey, updateLeadSource,
} from "../services/leadSource.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requireFeature("integrations"), requirePermission(Permissions.INTEGRATION_MANAGE));

const apiBase = async () => (await getApiUrl()).replace(/\/+$/, "");
const handle = (run: (req: RequestWithAuth) => Promise<unknown>, status = 200) => async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try { res.status(status).json({ success: true, data: await run(req) }); } catch (error) { next(error); }
};
const audit = (req: RequestWithAuth, action: "CREATE" | "UPDATE" | "DELETE", resourceId: string, newValues?: Record<string, unknown>) =>
  logAudit({ tenantId: req.tenantId!, userId: req.userId!, action, resource: "LeadSource", resourceId, newValues, ...extractRequestMeta(req) });

const createSchema = z.object({
  kind: z.enum(Object.keys(LEAD_SOURCE_KINDS) as [LeadSourceKind, ...LeadSourceKind[]]),
  name: z.string().trim().min(1).max(120),
  wabaNumberId: z.string().max(64).nullable().optional(),
});
const leadsQuery = z.object({ sourceId: z.string().max(64).optional(), problems: z.enum(["true", "false"]).optional(), days: z.coerce.number().int().min(1).max(90).default(30) });

router.get("/", handle(async (req) => ({ sources: await listLeadSources(req.tenantId!), limit: MAX_LEAD_SOURCES })));
router.get("/summary", handle((req) => leadSourceSummary(req.tenantId!)));
router.get("/leads", handle((req) => {
  const query = leadsQuery.parse(req.query);
  return listLeads(req.tenantId!, { sourceId: query.sourceId, days: query.days, problems: query.problems === "true" });
}));
router.post("/", handle(async (req) => {
  const body = createSchema.parse(req.body);
  const source = await createLeadSource(req.tenantId!, req.userId!, body);
  await audit(req, "CREATE", source.id, { kind: body.kind, name: body.name });
  return source;
}, 201));
router.put("/:id", handle(async (req) => {
  const source = await updateLeadSource(req.tenantId!, req.params.id, leadSourceInputSchema.parse(req.body));
  await audit(req, "UPDATE", source.id, { name: source.name, enabled: source.enabled, consent: source.consent, actions: source.actions });
  return source;
}));
router.post("/:id/url", handle(async (req) => {
  const out = await revealLeadSourceUrl(req.tenantId!, req.params.id, await apiBase());
  await audit(req, "UPDATE", req.params.id, { urlShown: true });
  return out;
}));
router.post("/:id/rotate", handle(async (req) => {
  const out = await rotateLeadSourceUrl(req.tenantId!, req.params.id, await apiBase());
  await audit(req, "UPDATE", req.params.id, { urlRotated: true });
  return out;
}));
router.post("/:id/test", handle(async (req) => {
  const { phone } = z.object({ phone: z.string().trim().max(30).nullable().optional() }).parse(req.body ?? {});
  if (phone) await audit(req, "UPDATE", req.params.id, { testLead: true });
  return sendTestLead(req.tenantId!, req.params.id, phone || null);
}));
router.put("/:id/indiamart-key", handle(async (req) => {
  const { key } = z.object({ key: z.string().trim().min(8).max(300).nullable() }).parse(req.body);
  const source = await setIndiaMartKey(req.tenantId!, req.params.id, key);
  await audit(req, "UPDATE", source.id, { indiaMartKey: key ? "saved" : "removed" });
  return source;
}));
router.delete("/:id", handle(async (req) => {
  await deleteLeadSource(req.tenantId!, req.params.id);
  await audit(req, "DELETE", req.params.id);
  return { deleted: true };
}));

export default router;
