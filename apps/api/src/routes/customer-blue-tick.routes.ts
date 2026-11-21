import { Router } from "express";
import { z } from "zod";
import type { RequestWithAuth } from "../middleware/auth";
import { beginBlueTickOrder, checkBlueTickOrder, getBlueTickOrders, submitBlueTickDetails } from "../services/customerBlueTick.service";

const router = Router();
const orderId = z.string().cuid();
const purchase = z.object({
  expectedAmountInPaisa: z.number().int().positive().max(2_147_483_647),
  idempotencyKey: z.string().uuid(),
}).strict();
const contact = z.object({
  name: z.string().trim().min(2).max(100).regex(/^[^\r\n]+$/),
  whatsappNumber: z.string().trim().max(25).transform(value => value.replace(/[ .()-]/g, ""))
    .pipe(z.string().regex(/^\+[1-9]\d{7,14}$/, "Enter the number with its country code.")),
  email: z.string().trim().max(254).email(),
}).strict();

router.use((_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
router.get("/", async (req: RequestWithAuth, res, next) => {
  try { res.json({ success: true, data: await getBlueTickOrders(req.tenantId!) }); } catch (error) { next(error); }
});
router.post("/", async (req: RequestWithAuth, res, next) => {
  try {
    const data = await beginBlueTickOrder({ ...purchase.parse(req.body), tenantId: req.tenantId!, userId: req.userId! });
    res.json({ success: true, data });
  } catch (error) { next(error); }
});
router.post("/:id/check-status", async (req: RequestWithAuth, res, next) => {
  try {
    const data = await checkBlueTickOrder(req.tenantId!, orderId.parse(req.params.id));
    res.json({ success: true, data });
  } catch (error) { next(error); }
});
router.post("/:id/details", async (req: RequestWithAuth, res, next) => {
  try {
    const data = await submitBlueTickDetails({
      ...contact.parse(req.body), tenantId: req.tenantId!, userId: req.userId!, id: orderId.parse(req.params.id),
    });
    res.json({ success: true, data });
  } catch (error) { next(error); }
});

export default router;
