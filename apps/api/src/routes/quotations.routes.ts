// ============================================================================
// Quotations
//   /api/v1/quotations                      list, create, read, edit draft, send, copy, delete
//   /api/v1/public/quotations/:token        what the customer sees, and their answer
// Reads need CONTACT_READ, changes LEAD_UPDATE, seller details TEAM_MANAGE.
// Visibility follows the deal rules in crmAccess.service.
// ============================================================================
import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { prisma, Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import { conversationScopeConditions } from "../services/conversationAccess";
import { dealScope, quotationScope, requireCrmAccess } from "../services/crmAccess.service";
import { requireFeature } from "../services/features.service";
import {
  answerQuotation, createQuotation, isExpired, markSent, publicQuotation, quotationSettings, updateDraft, type QuotationItem,
} from "../services/quotation.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requireFeature("crm"), requireCrmAccess);
const read = requirePermission(Permissions.CONTACT_READ);
const write = requirePermission(Permissions.LEAD_UPDATE);
const manage = requirePermission(Permissions.TEAM_MANAGE);

const optionalText = (max: number) => z.string().trim().max(max).transform((v) => v || null).nullable().default(null);
const content = {
  items: z.array(z.object({
    name: z.string().trim().min(1, "Name every item.").max(200),
    quantity: z.number().positive().max(1_000_000),
    unitPaise: z.number().int().nonnegative().max(2_000_000_000),
    taxPercent: z.number().min(0).max(100).default(0),
  }).strict()).min(1, "Add at least one item.").max(100),
  discountPaise: z.number().int().nonnegative().max(2_000_000_000).default(0),
  /** The last day of the offer, YYYY-MM-DD. It stands until that day ends in India. */
  validUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a valid date.")
    .transform((v) => new Date(`${v}T23:59:59.999+05:30`)).refine((d) => !Number.isNaN(d.getTime()), "Choose a valid date.").nullable().default(null),
  notes: optionalText(2000),
  terms: optionalText(4000),
};
const createSchema = z.object({ ...content, contactId: z.string().min(1).max(40).optional(), leadId: z.string().min(1).max(40).optional() }).strict();
const updateSchema = z.object(content).strict();

const audit = (req: RequestWithAuth, action: "CREATE" | "UPDATE" | "DELETE", resourceId: string, newValues?: object) =>
  logAudit({ tenantId: req.tenantId!, userId: req.userId!, action, resource: "Quotation", resourceId, newValues, ...extractRequestMeta(req) });

const include = {
  contact: { select: { id: true, name: true, phoneNumber: true } },
  lead: { select: { id: true, title: true } },
  company: { select: { id: true, name: true } },
} as const;

async function find(req: RequestWithAuth) {
  const row = await prisma.quotation.findFirst({ where: { id: req.params.id, tenantId: req.tenantId!, ...quotationScope(req) }, include });
  if (!row) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Quotation not found.");
  return row;
}
const view = <T extends { status: string; validUntil: Date | null }>(row: T) => ({ ...row, status: isExpired(row) ? "EXPIRED" : row.status });

router.get("/settings", read, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await quotationSettings(req.tenantId!) });
  } catch (err) { next(err); }
});

router.put("/settings", manage, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = z.object({
      sellerName: z.string().trim().min(1, "Enter your business name.").max(160), address: optionalText(400),
      gstin: z.string().trim().toUpperCase().refine((v) => v === "" || /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/.test(v), "Enter a valid 15-character GSTIN.").transform((v) => v || null).nullable().default(null),
      terms: optionalText(4000), prefix: z.string().trim().max(12).regex(/^[A-Za-z0-9/_-]*$/, "Use letters, numbers, - or / in the prefix."),
    }).strict().parse(req.body);
    await prisma.quotationSettings.upsert({ where: { tenantId: req.tenantId! }, create: { tenantId: req.tenantId!, ...body }, update: body });
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "QuotationSettings", resourceId: req.tenantId!, newValues: body, ...extractRequestMeta(req) });
    res.json({ success: true, data: await quotationSettings(req.tenantId!) });
  } catch (err) { next(err); }
});

router.get("/", read, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const q = z.object({
      search: z.string().trim().max(80).optional(), leadId: z.string().max(40).optional(),
      status: z.enum(["DRAFT", "SENT", "ACCEPTED", "DECLINED", "EXPIRED"]).optional(),
      page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(25),
    }).parse(req.query);
    const now = new Date();
    const open: Prisma.QuotationWhereInput = { OR: [{ validUntil: null }, { validUntil: { gte: now } }] };
    const where: Prisma.QuotationWhereInput = {
      tenantId: req.tenantId!, ...(q.leadId ? { leadId: q.leadId } : {}),
      AND: [
        ...(quotationScope(req).AND ?? []),
        ...(q.status === "EXPIRED" ? [{ status: "SENT", validUntil: { lt: now } }] : q.status === "SENT" ? [{ status: "SENT" }, open] : q.status ? [{ status: q.status }] : []),
        ...(q.search ? [{ OR: [
          { number: { contains: q.search, mode: "insensitive" as const } },
          { contact: { is: { name: { contains: q.search, mode: "insensitive" as const } } } },
          { company: { is: { name: { contains: q.search, mode: "insensitive" as const } } } },
        ] }] : []),
      ],
    };
    const [rows, total] = await Promise.all([
      prisma.quotation.findMany({
        where, orderBy: { createdAt: "desc" }, skip: (q.page - 1) * q.limit, take: q.limit,
        select: { id: true, number: true, status: true, totalPaise: true, validUntil: true, createdAt: true, ...include },
      }),
      prisma.quotation.count({ where }),
    ]);
    res.json({ success: true, data: { items: rows.map(view), total, page: q.page, limit: q.limit } });
  } catch (err) { next(err); }
});

router.post("/", write, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { contactId, leadId, ...body } = createSchema.parse(req.body);
    const tenantId = req.tenantId!;
    const deal = leadId ? await prisma.lead.findFirst({ where: { id: leadId, tenantId, ...dealScope(req) }, select: { contactId: true, companyId: true } }) : null;
    if (leadId && !deal) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Deal not found.");
    const contact = deal ?? (contactId ? await prisma.contact.findFirst({ where: { id: contactId, tenantId }, select: { id: true, companyId: true } }) : null);
    if (!contact) throw new ApiError(contactId ? ErrorCodes.NOT_FOUND : ErrorCodes.BAD_REQUEST, contactId ? 404 : 400, contactId ? "Contact not found." : "Choose who the quotation is for.");
    const row = await createQuotation(tenantId, req.userId!, { ...body, contactId: deal?.contactId ?? contactId!, leadId, companyId: contact.companyId });
    await audit(req, "CREATE", row.id, { number: row.number, totalPaise: row.totalPaise });
    res.status(201).json({ success: true, data: row });
  } catch (err) { next(err); }
});

router.get("/:id", read, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const row = await find(req);
    // The chat to send it in, when this member may open one.
    const conversation = await prisma.conversation.findFirst({
      where: { tenantId: req.tenantId!, contactId: row.contactId, AND: conversationScopeConditions(req.userRole!, req.userId!, req.customRole) },
      orderBy: { lastMessageAt: "desc" }, select: { id: true },
    });
    res.json({ success: true, data: { ...view(row), conversationId: conversation?.id ?? null } });
  } catch (err) { next(err); }
});

router.put("/:id", write, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = updateSchema.parse(req.body);
    const row = await find(req);
    await updateDraft(req.tenantId!, row.id, body);
    const saved = await find(req);
    await audit(req, "UPDATE", row.id, { totalPaise: saved.totalPaise });
    res.json({ success: true, data: view(saved) });
  } catch (err) { next(err); }
});

/** Opens the customer link. The browser then sends it through the normal chat send. */
router.post("/:id/send", write, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const row = await find(req);
    const sent = await markSent(req.tenantId!, row.id, req.userId!);
    if (row.status === "DRAFT") await audit(req, "UPDATE", row.id, { status: "SENT" });
    res.json({ success: true, data: view({ ...row, ...sent }) });
  } catch (err) { next(err); }
});

router.post("/:id/copy", write, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const row = await find(req);
    const copy = await createQuotation(req.tenantId!, req.userId!, {
      contactId: row.contactId, leadId: row.leadId, companyId: row.companyId, items: row.items as unknown as QuotationItem[],
      discountPaise: row.discountPaise, validUntil: row.validUntil && row.validUntil > new Date() ? row.validUntil : null, notes: row.notes, terms: row.terms,
    });
    await audit(req, "CREATE", copy.id, { number: copy.number, copiedFrom: row.number });
    res.status(201).json({ success: true, data: copy });
  } catch (err) { next(err); }
});

router.delete("/:id", write, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const row = await find(req);
    // Sent quotations are a record of what was offered.
    const { count } = await prisma.quotation.deleteMany({ where: { id: row.id, tenantId: req.tenantId!, status: "DRAFT" } });
    if (!count) throw new ApiError(ErrorCodes.CONFLICT, 409, "Only a draft can be deleted.");
    await audit(req, "DELETE", row.id, { number: row.number });
    res.json({ success: true, data: null });
  } catch (err) { next(err); }
});

export default router;

export const publicQuotationsRouter = Router();
const token = z.string().regex(/^[A-Za-z0-9_-]{32}$/);
const byToken = (req: Request) => {
  const parsed = token.safeParse(req.params.token);
  if (!parsed.success) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "This quotation is not available.");
  return parsed.data;
};

publicQuotationsRouter.get("/:token", async (req, res, next) => {
  try {
    res.set("Cache-Control", "no-store").json({ success: true, data: await publicQuotation(byToken(req)) });
  } catch (err) { next(err); }
});

publicQuotationsRouter.post("/:token/answer", async (req, res, next) => {
  try {
    const { decision, note } = z.object({ decision: z.enum(["ACCEPTED", "DECLINED"]), note: optionalText(500) }).strict().parse(req.body);
    res.json({ success: true, data: await answerQuotation(byToken(req), decision, note) });
  } catch (err) { next(err); }
});
