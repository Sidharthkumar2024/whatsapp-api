// ============================================================================
// WhatsApp Forms (Google-Form-style builder) — tenant-scoped CRUD + publish.
// Gated by TEAM_MANAGE. Drafts may be incomplete; publish validates strictly.
// ============================================================================

import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { ApiError, ErrorCodes, Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import {
  FORM_QUESTION_TYPES,
  FORM_SCREEN_ID,
  MAX_FORM_SCREENS,
  createForm,
  deleteForm,
  getForm,
  listForms,
  normalizeQuestions,
  normalizeScreens,
  setFormStatus,
  updateForm,
  type FormQuestion,
} from "../services/whatsappForm.service";
import { buildFlowJson } from "../services/whatsappFlowJson";
import { getFlowsConfig } from "../services/whatsappFlowsApi.service";
import { fetchMetaFlowJson, flowJsonToForm, listMetaFlows, MAX_META_FLOW_CURSOR_LENGTH } from "../services/whatsappFlowImport.service";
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
  contactAttributeId: z.string().trim().min(1).max(100).optional(),
});

const questionsSchema = z.array(questionSchema).max(50);
const screensSchema = z.array(z.object({
  id: z.string().regex(FORM_SCREEN_ID, "Use capital letters and underscores for the screen ID.").refine((id) => id !== "SUCCESS", "SUCCESS is reserved by WhatsApp."),
  title: z.string().trim().max(30),
  buttonLabel: z.string().trim().max(20).optional(),
  questions: questionsSchema,
})).min(1).max(MAX_FORM_SCREENS)
  .refine((screens) => new Set(screens.map(({ id }) => id)).size === screens.length, "Screen IDs must be unique.")
  .refine((screens) => screens.reduce((total, screen) => total + screen.questions.length, 0) <= 50, "Add at most 50 fields across the form.");

const contentSchema = z.object({ questions: questionsSchema.optional(), screens: screensSchema.optional() });
const hasSingleContent = (input: z.infer<typeof contentSchema>) => !input.questions || !input.screens;

const createSchema = contentSchema.extend({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(300).optional(),
}).refine(hasSingleContent, "Provide screens or a single list of questions.");

const updateSchema = contentSchema.extend({
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(300).nullable().optional(),
}).refine(hasSingleContent, "Provide screens or a single list of questions.");

router.get("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await listForms(req.tenantId!) });
  } catch (err) {
    next(err);
  }
});

// Import from Meta (ADR-076): list the account's flows, then copy one into a
// new draft form. Declared before "/:id".
const metaFlowsQuery = z.object({ after: z.string().min(1).max(MAX_META_FLOW_CURSOR_LENGTH).optional() });
router.get("/meta-flows", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { after } = metaFlowsQuery.parse(req.query);
    const cfg = await getFlowsConfig(req.tenantId!);
    const page = cfg ? await listMetaFlows(cfg, after) : { flows: [], nextCursor: null };
    res.json({ success: true, data: { configured: Boolean(cfg), ...page } });
  } catch (err) {
    next(err);
  }
});

const importSchema = z.object({ metaFlowId: z.string().regex(/^\d{5,30}$/, "Choose a flow from the list.") });
router.post("/import", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { metaFlowId } = importSchema.parse(req.body);
    const cfg = await getFlowsConfig(req.tenantId!);
    if (!cfg) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Connect WhatsApp before importing flows.");
    const { name, json } = await fetchMetaFlowJson(cfg, metaFlowId);
    const { screens, skipped } = flowJsonToForm(json);
    const form = await createForm(req.tenantId!, { name, description: null, screens: screensSchema.parse(screens) });
    await logAudit({
      tenantId: req.tenantId!, userId: req.userId!, action: "CREATE", resource: "WhatsAppForm", resourceId: form.id,
      newValues: { importedFromMetaFlowId: metaFlowId, skipped: skipped.length }, ...extractRequestMeta(req),
    });
    res.status(201).json({ success: true, data: { form, skipped } });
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
    const form = await createForm(req.tenantId!, body);
    await auditForm(req, "CREATE", form.id, form.status, form.questions);
    res.status(201).json({ success: true, data: form });
  } catch (err) {
    next(err);
  }
});

router.patch("/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = updateSchema.parse(req.body);
    const form = await updateForm(req.tenantId!, req.params.id, body);
    await auditForm(req, "UPDATE", form.id, form.status, form.questions);
    res.json({ success: true, data: form });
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
      screens: draft.screens ? normalizeScreens(draft.screens) : draft.questions === undefined ? form.screens : undefined,
    }) });
  } catch (err) {
    next(err);
  }
});

router.post("/:id/publish", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const form = await setFormStatus(req.tenantId!, req.params.id, true);
    await auditForm(req, "UPDATE", form.id, form.status);
    res.json({ success: true, data: form });
  } catch (err) {
    next(err);
  }
});

const responsePage = z.object({
  page: z.coerce.number().int().min(1).max(1_000_000).catch(1),
  pageSize: z.coerce.number().int().min(1).max(100).catch(25),
});

// List submitted responses for a form (newest first, paginated).
router.get("/:id/responses", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    // Ensures the form exists + belongs to this tenant before listing.
    await getForm(req.tenantId!, req.params.id);
    const { page, pageSize } = responsePage.parse(req.query);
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
    const form = await setFormStatus(req.tenantId!, req.params.id, false);
    await auditForm(req, "UPDATE", form.id, form.status);
    res.json({ success: true, data: form });
  } catch (err) {
    next(err);
  }
});

router.delete("/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    await deleteForm(req.tenantId!, req.params.id);
    await auditForm(req, "DELETE", req.params.id);
    res.json({ success: true, data: null });
  } catch (err) {
    next(err);
  }
});

function auditForm(req: RequestWithAuth, action: "CREATE" | "UPDATE" | "DELETE", id: string, status?: string, questions?: FormQuestion[]) {
  const contactMappings = questions?.flatMap(({ id, contactAttributeId }) => contactAttributeId ? [{ id, contactAttributeId }] : []);
  return logAudit({
    tenantId: req.tenantId!, userId: req.userId!, action, resource: "WhatsAppForm", resourceId: id,
    ...(status ? { newValues: { status, ...(contactMappings ? { contactMappings } : {}) } } : {}),
    ...extractRequestMeta(req),
  });
}

export default router;
