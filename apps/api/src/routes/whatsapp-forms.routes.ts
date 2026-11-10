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
  normalizeQuestions,
  setFormStatus,
  updateForm,
} from "../services/whatsappForm.service";
import { buildFlowJson } from "../services/whatsappFlowJson";
import { sendFormMessage } from "../services/whatsappFormSend.service";
import { listFormResponses } from "../services/whatsappFormResponse.service";
import { logAudit, extractRequestMeta } from "../services/audit.service";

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

// Render an editor snapshot without saving or contacting Meta.
router.post("/:id/flow-json", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const form = await getForm(req.tenantId!, req.params.id);
    const draft = updateSchema.parse(req.body);
    res.json({ success: true, data: buildFlowJson({
      name: draft.name ?? form.name,
      description: draft.description === undefined ? form.description : draft.description,
      questions: draft.questions === undefined ? form.questions : normalizeQuestions(draft.questions),
    }) });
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

// List submitted responses for a form (newest first, paginated).
router.get("/:id/responses", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    // Ensures the form exists + belongs to this tenant before listing.
    await getForm(req.tenantId!, req.params.id);
    const page = Number(req.query.page) || 1;
    const pageSize = Number(req.query.pageSize) || 25;
    const data = await listFormResponses(req.tenantId!, req.params.id, { page, pageSize });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// Send a published form to a phone number (test) or an existing contact.
const sendSchema = z
  .object({
    phoneNumber: z.string().regex(/^\+?\d{7,15}$/).optional(),
    contactId: z.string().min(1).optional(),
    bodyText: z.string().trim().max(1024).optional(),
    ctaLabel: z.string().trim().max(20).optional(),
  })
  .refine((v) => Boolean(v.phoneNumber || v.contactId), {
    message: "phoneNumber or contactId is required.",
  });

router.post("/:id/send", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = sendSchema.parse(req.body);
    const result = await sendFormMessage({
      tenantId: req.tenantId!,
      formId: req.params.id,
      phoneNumber: body.phoneNumber,
      contactId: body.contactId,
      bodyText: body.bodyText,
      ctaLabel: body.ctaLabel,
      actorUserId: req.userId,
    });
    await logAudit({
      tenantId: req.tenantId!,
      userId: req.userId!,
      action: "CREATE",
      resource: "WhatsAppFormResponse",
      resourceId: result.responseId,
      newValues: { formId: req.params.id, conversationId: result.conversationId },
      ...extractRequestMeta(req),
    });
    res.status(201).json({ success: true, data: result });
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
