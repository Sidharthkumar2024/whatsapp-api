// ============================================================================
// Click-to-WhatsApp QR codes (Marketing → QR Codes) — tenant-scoped CRUD.
// Each item renders to a wa.me QR SVG. Gated by TEAM_MANAGE.
// ============================================================================

import { auditAfter } from "../middleware/auditAfter";
import { Router, Response, NextFunction } from "express";
import QRCode from "qrcode";
import { z } from "zod";
import { Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import {
  buildWaMeUrl,
  createQrCode,
  deleteQrCode,
  getQrCode,
  listQrCodes,
  updateQrCode,
} from "../services/qrCode.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requirePermission(Permissions.TEAM_MANAGE));

const createSchema = z.object({
  name: z.string().trim().min(1).max(80),
  phoneNumber: z.string().trim().min(5).max(20),
  prefilledMessage: z.string().trim().max(1000).optional(),
});

const updateSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  phoneNumber: z.string().trim().min(5).max(20).optional(),
  prefilledMessage: z.string().trim().max(1000).nullable().optional(),
});

router.get("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await listQrCodes(req.tenantId!) });
  } catch (err) {
    next(err);
  }
});

router.get("/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getQrCode(req.tenantId!, req.params.id) });
  } catch (err) {
    next(err);
  }
});

router.post("/preview", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { phoneNumber, prefilledMessage } = createSchema.omit({ name: true }).parse(req.body);
    z.string().regex(/^[1-9]\d{4,14}$/).parse(phoneNumber.replace(/\D/g, ""));
    const svg = await QRCode.toString(buildWaMeUrl(phoneNumber, prefilledMessage), { type: "svg", margin: 4, width: 256 });
    res.json({ success: true, data: { svg } });
  } catch (err) {
    next(err);
  }
});

router.post("/", auditAfter("CREATE", "QrCode"), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = createSchema.parse(req.body);
    res.status(201).json({ success: true, data: await createQrCode(req.tenantId!, body) });
  } catch (err) {
    next(err);
  }
});

router.patch("/:id", auditAfter("UPDATE", "QrCode"), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = updateSchema.parse(req.body);
    res.json({ success: true, data: await updateQrCode(req.tenantId!, req.params.id, body) });
  } catch (err) {
    next(err);
  }
});

router.delete("/:id", auditAfter("DELETE", "QrCode"), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    await deleteQrCode(req.tenantId!, req.params.id);
    res.json({ success: true, data: { deleted: true } });
  } catch (err) {
    next(err);
  }
});

export default router;
