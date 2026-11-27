import { Router, type NextFunction } from "express";
import { z } from "zod";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import type { RequestWithAuth } from "../middleware/auth";
import { requirePartnerRole } from "../middleware/rbac";
import {
  beginPartnerAndroidCheckout,
  checkPartnerAndroidOrder,
  getPartnerAndroidCheckout,
  retryPartnerAndroidBuild,
} from "../services/partnerAndroidPurchase.service";

const checkoutInput = z.object({
  expectedAmountPaise: z.number().int().positive().max(2_147_483_647),
  idempotencyKey: z.string().uuid(),
}).strict();
const orderId = z.string().regex(/^c[a-z0-9]{24}$/);

const router = Router();
router.use(requirePartnerRole("OWNER"));
router.use((req: RequestWithAuth, _res, next: NextFunction) => {
  if (!req.tenantId || !req.userId || req.impersonating || req.actorUserId) {
    return next(new ApiError(ErrorCodes.FORBIDDEN, 403, "Use your own partner owner account to manage Android APK orders."));
  }
  next();
});

router.get("/", async (req: RequestWithAuth, res, next) => {
  try {
    const data = await getPartnerAndroidCheckout({ tenantId: req.tenantId!, userId: req.userId! });
    res.set("Cache-Control", "no-store").json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.post("/checkout", async (req: RequestWithAuth, res, next) => {
  try {
    const input = checkoutInput.parse(req.body);
    const data = await beginPartnerAndroidCheckout({ ...input, tenantId: req.tenantId!, userId: req.userId! });
    res.set("Cache-Control", "no-store").json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.post("/orders/:orderId/verify", async (req: RequestWithAuth, res, next) => {
  try {
    const data = await checkPartnerAndroidOrder(
      { tenantId: req.tenantId!, userId: req.userId! }, orderId.parse(req.params.orderId),
    );
    res.set("Cache-Control", "no-store").json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.post("/build/retry", async (req: RequestWithAuth, res, next) => {
  try {
    const data = await retryPartnerAndroidBuild({ tenantId: req.tenantId!, userId: req.userId! });
    res.set("Cache-Control", "no-store").json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

export default router;
