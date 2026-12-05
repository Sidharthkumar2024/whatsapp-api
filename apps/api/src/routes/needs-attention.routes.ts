import { Router } from "express";
import { requireAuth, requireTenantScope, type RequestWithAuth } from "../middleware/auth";
import { getNeedsAttention } from "../services/needsAttention.service";

const router = Router();
router.use(requireAuth, requireTenantScope);
router.get("/", async (req: RequestWithAuth, res, next) => {
  try { res.set("Cache-Control", "private, no-store").json({ success: true, data: await getNeedsAttention(req) }); }
  catch (error) { next(error); }
});
export default router;
