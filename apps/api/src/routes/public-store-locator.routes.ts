import { Router, Response, NextFunction, Request } from "express";
import { z } from "zod";
import { getPublicStores } from "../services/storeLocator.service";

// Public store locator (T-037). Unauthenticated — returns ONLY a tenant's
// CONNECTED locations, projected to a public view. Rate-limited at the
// mount. Mounted ahead of the auth-required routers.

const router = Router();

const paramsSchema = z.object({
  tenantId: z.string().trim().min(1).max(64),
});

const querySchema = z.object({
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  search: z.string().trim().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

router.get(
  "/:tenantId",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { tenantId } = paramsSchema.parse(req.params);
      const q = querySchema.parse(req.query);
      // lat and lng only take effect together.
      const hasBoth = q.lat !== undefined && q.lng !== undefined;
      const data = await getPublicStores(tenantId, {
        lat: hasBoth ? q.lat : undefined,
        lng: hasBoth ? q.lng : undefined,
        search: q.search,
        limit: q.limit,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
