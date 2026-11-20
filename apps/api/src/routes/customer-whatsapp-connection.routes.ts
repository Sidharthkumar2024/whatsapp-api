import { Router, type NextFunction, type RequestHandler, type Response } from "express";
import { z } from "zod";
import { ApiError, ErrorCodes, Permissions } from "@nexaflow/shared";
import type { RequestWithAuth } from "../middleware/auth";
import {
  PartnerCapabilities, PlatformCapabilities, platformRoleHasCapability,
  requirePartnerCapability, requirePermission, requirePlatformCapability,
} from "../middleware/rbac";
import { extractRequestMeta } from "../services/audit.service";
import {
  getCustomerWhatsAppConnection, resetCustomerWhatsAppConnection, type CustomerConnectionScope,
} from "../services/customerWhatsAppConnection.service";

const resetSchema = z.object({ revision: z.string().regex(/^[a-f0-9]{64}$/), confirmation: z.literal("RESET") }).strict();
const customerIdSchema = z.string().min(1).max(128);

function rejectSupportSession(req: RequestWithAuth, _res: Response, next: NextFunction) {
  if (req.impersonating || req.actorUserId) {
    return next(new ApiError(ErrorCodes.IMPERSONATION_BLOCKED, 403, "Manage this WhatsApp connection from your own account."));
  }
  next();
}

function connectionRouter(options: {
  idParam: "id" | "customerId";
  scope: (req: RequestWithAuth) => CustomerConnectionScope;
  canManage: (req: RequestWithAuth) => boolean;
  read?: RequestHandler[];
  write?: RequestHandler[];
}) {
  const router = Router({ mergeParams: true });
  router.use(rejectSupportSession, ...(options.read ?? []));
  router.get("/", async (req: RequestWithAuth, res, next) => {
    try {
      const customerId = customerIdSchema.parse(req.params[options.idParam]);
      const data = await getCustomerWhatsAppConnection(customerId, options.scope(req), options.canManage(req));
      res.set("Cache-Control", "no-store").json({ success: true, data });
    } catch (err) { next(err); }
  });
  router.post("/reset", ...(options.write ?? []), async (req: RequestWithAuth, res, next) => {
    try {
      const customerId = customerIdSchema.parse(req.params[options.idParam]);
      const { revision } = resetSchema.parse(req.body);
      const data = await resetCustomerWhatsAppConnection({
        customerId, scope: options.scope(req), revision, userId: req.userId!, ...extractRequestMeta(req),
      });
      res.set("Cache-Control", "no-store").json({ success: true, data });
    } catch (err) { next(err); }
  });
  return router;
}

export const platformCustomerWhatsAppConnectionRouter = connectionRouter({
  idParam: "id",
  scope: () => ({ kind: "platform" }),
  canManage: req => platformRoleHasCapability(req.platformRole, PlatformCapabilities.TENANT_MUTATE),
  write: [requirePlatformCapability(PlatformCapabilities.TENANT_MUTATE)],
});

export const partnerCustomerWhatsAppConnectionRouter = connectionRouter({
  idParam: "customerId",
  scope: req => ({ kind: "partner", partnerTenantId: req.tenantId! }),
  canManage: () => true,
  read: [requirePermission(Permissions.CLIENT_CREATE), requirePartnerCapability(PartnerCapabilities.PORTFOLIO_MANAGE)],
});
