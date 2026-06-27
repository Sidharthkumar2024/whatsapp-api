// ============================================================================
// WhatsApp Forms (Google-Form-style builder) — tenant-scoped CRUD + publish.
// Gated by TEAM_MANAGE. Drafts may be incomplete; publish validates strictly.
// ============================================================================

import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import {
  FORM_QUESTION_TYPES,
  createForm,
  deleteForm,
  getForm,
  listForms,
  setFormStatus,
  updateForm,
} from "../services/whatsappForm.service";
import { buildFlowJson } from "../services/whatsappFlowJson";

const router = Router();
router.use(requireAuth, requireTenantScope, requirePermission(Permissions.TEAM_MANAGE));

const questionSchema = z.object({
  id: z.string().optional(),
  type: z.enum(FORM_QUESTION_TYPES),
  label: z.string().max(160).optional().default(""),
  required: z.boolean().optional(),
  placeholder: z.string().max(80).optional(),
  options: z.array(z.string().max(60)).max(20).optional(),
});

const createSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(300).optional(),
  questions: z.array(questionSchema).max(50).optional(),
});

const updateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(300).nullable().optional(),
  questions: z.array(questionSchema).max(50).optional(),
});

router.get("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await listForms(req.tenantId!) });
  } catch (err) {
    next(err);
  }
});

router.get("/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getForm(req.tenantId!, req.params.id) });
  } catch (err) {
    next(err);
  }
});

router.post("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = createSchema.parse(req.body);
    res.status(201).json({ success: true, data: await createForm(req.tenantId!, body) });
  } catch (err) {
    next(err);
  }
});

router.patch("/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = updateSchema.parse(req.body);
    res.json({ success: true, data: await updateForm(req.tenantId!, req.params.id, body) });
  } catch (err) {
    next(err);
  }
});

// Preview the generated Meta WhatsApp Flow JSON for this form.
router.get("/:id/flow-json", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const form = await getForm(req.tenantId!, req.params.id);
    res.json({ success: true, data: buildFlowJson(form) });
  } catch (err) {
    next(err);
  }
});

router.post("/:id/publish", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await setFormStatus(req.tenantId!, req.params.id, true) });
  } catch (err) {
    next(err);
  }
});

router.post("/:id/unpublish", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await setFormStatus(req.tenantId!, req.params.id, false) });
  } catch (err) {
    next(err);
  }
});

router.delete("/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    await deleteForm(req.tenantId!, req.params.id);
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

export default router;
