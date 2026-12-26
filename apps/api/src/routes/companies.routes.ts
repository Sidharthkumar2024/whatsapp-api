// ============================================================================
// Companies   /api/v1/companies
//   A business the team sells to, with its people (contacts) and deals.
// Reads need CONTACT_READ, edits LEAD_UPDATE, deleting TEAM_MANAGE. Agents see
// every company, but only the deals their role allows (crmAccess.service).
// ============================================================================

import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { prisma, Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { dealScope, requireCrmAccess } from "../services/crmAccess.service";
import { requireFeature } from "../services/features.service";
import { extractRequestMeta, logAudit } from "../services/audit.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requireFeature("crm"), requireCrmAccess);

const read = requirePermission(Permissions.CONTACT_READ);
const write = requirePermission(Permissions.LEAD_UPDATE);
const manage = requirePermission(Permissions.TEAM_MANAGE);

const ownDeals = dealScope;

/** Empty text clears a field. */
const text = (max: number) => z.string().trim().max(max).transform((v) => v || null).nullable();
const fields = {
  phoneNumber: text(40),
  email: z.union([z.literal("").transform(() => null), z.string().trim().email("Enter a valid email address.").max(200)]).nullable(),
  website: z.string().trim().max(300)
    .transform((v) => (!v ? null : /^https?:\/\//i.test(v) ? v : `https://${v}`))
    .refine((v) => v === null || (URL.canParse(v) && /^https?:$/.test(new URL(v).protocol)), "Enter a valid website address.")
    .nullable(),
  industry: text(80),
  address: text(400),
  gstin: z.string().trim().toUpperCase()
    .refine((v) => v === "" || /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/.test(v), "Enter a valid 15-character GSTIN.")
    .transform((v) => v || null).nullable(),
  notes: text(4000),
};
const name = z.string().trim().min(1, "Enter the company name.").max(160);
const createSchema = z.object({ name, ...fields }).partial({
  phoneNumber: true, email: true, website: true, industry: true, address: true, gstin: true, notes: true,
}).extend({ contactId: z.string().min(1).max(40).optional() }).strict();
const updateSchema = z.object({ name, ...fields }).partial().strict();
const listSchema = z.object({
  search: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

async function assertNameFree(tenantId: string, value: string, exceptId?: string) {
  const taken = await prisma.company.findFirst({
    where: { tenantId, name: { equals: value, mode: "insensitive" }, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true },
  });
  if (taken) throw new ApiError(ErrorCodes.CONFLICT, 409, "A company with this name already exists.");
}

async function findCompany(tenantId: string, id: string) {
  const company = await prisma.company.findFirst({ where: { id, tenantId } });
  if (!company) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Company not found.");
  return company;
}

/** Links a contact and gives their deals without a company this one. */
async function linkContact(tx: Prisma.TransactionClient, tenantId: string, companyId: string, contactId: string) {
  const { count } = await tx.contact.updateMany({ where: { id: contactId, tenantId }, data: { companyId } });
  if (!count) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Contact not found.");
  await tx.lead.updateMany({ where: { tenantId, contactId, companyId: null }, data: { companyId } });
}

const audit = (req: RequestWithAuth, action: "CREATE" | "UPDATE" | "DELETE", resourceId: string, newValues?: object, oldValues?: object) =>
  logAudit({ tenantId: req.tenantId!, userId: req.userId!, action, resource: "Company", resourceId, newValues, oldValues, ...extractRequestMeta(req) });

router.get("/", read, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const q = listSchema.parse(req.query);
    const tenantId = req.tenantId!;
    const where: Prisma.CompanyWhereInput = { tenantId, ...(q.search ? { name: { contains: q.search, mode: "insensitive" } } : {}) };
    const [total, companies] = await Promise.all([
      prisma.company.count({ where }),
      prisma.company.findMany({
        where, orderBy: { updatedAt: "desc" }, skip: (q.page - 1) * q.limit, take: q.limit,
        include: { _count: { select: { contacts: true } } },
      }),
    ]);
    const open = companies.length ? await prisma.lead.groupBy({
      by: ["companyId"], where: { tenantId, companyId: { in: companies.map((c) => c.id) }, closedAt: null, ...ownDeals(req) },
      _count: { _all: true }, _sum: { value: true },
    }) : [];
    const byCompany = new Map(open.map((row) => [row.companyId, row]));
    res.json({ success: true, data: {
      items: companies.map(({ _count, ...company }) => ({
        ...company, contacts: _count.contacts,
        openDeals: byCompany.get(company.id)?._count._all ?? 0, openValue: byCompany.get(company.id)?._sum.value ?? 0,
      })),
      total, page: q.page, limit: q.limit,
    } });
  } catch (err) { next(err); }
});

router.post("/", write, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { contactId, ...data } = createSchema.parse(req.body);
    const tenantId = req.tenantId!;
    await assertNameFree(tenantId, data.name);
    const company = await prisma.$transaction(async (tx) => {
      const created = await tx.company.create({ data: { ...data, tenantId } });
      if (contactId) await linkContact(tx, tenantId, created.id, contactId);
      return created;
    });
    await audit(req, "CREATE", company.id, { name: company.name, contactId });
    res.status(201).json({ success: true, data: company });
  } catch (err) { next(err); }
});

router.get("/:id", read, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const tenantId = req.tenantId!;
    const company = await findCompany(tenantId, req.params.id);
    const [contacts, deals] = await Promise.all([
      prisma.contact.findMany({
        where: { tenantId, companyId: company.id }, orderBy: { name: "asc" }, take: 200,
        select: { id: true, name: true, phoneNumber: true, email: true, lastInteractionAt: true },
      }),
      prisma.lead.findMany({
        where: { tenantId, companyId: company.id, ...ownDeals(req) }, orderBy: { updatedAt: "desc" }, take: 200,
        select: {
          id: true, title: true, value: true, closedAt: true, closedWonAt: true, expectedCloseAt: true,
          stage: { select: { name: true, color: true } }, contact: { select: { id: true, name: true } }, assignee: { select: { id: true, name: true } },
        },
      }),
    ]);
    res.json({ success: true, data: { ...company, contacts, deals } });
  } catch (err) { next(err); }
});

router.patch("/:id", write, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = updateSchema.parse(req.body);
    const company = await findCompany(req.tenantId!, req.params.id);
    if (body.name) await assertNameFree(req.tenantId!, body.name, company.id);
    const updated = await prisma.company.update({ where: { id: company.id }, data: body });
    await audit(req, "UPDATE", company.id, body);
    res.json({ success: true, data: updated });
  } catch (err) { next(err); }
});

router.delete("/:id", manage, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const company = await findCompany(req.tenantId!, req.params.id);
    await prisma.company.delete({ where: { id: company.id } });
    await audit(req, "DELETE", company.id, undefined, { name: company.name });
    res.json({ success: true, data: null });
  } catch (err) { next(err); }
});

router.post("/:id/contacts", write, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { contactId } = z.object({ contactId: z.string().min(1).max(40) }).strict().parse(req.body);
    const company = await findCompany(req.tenantId!, req.params.id);
    await prisma.$transaction((tx) => linkContact(tx, req.tenantId!, company.id, contactId));
    await audit(req, "UPDATE", company.id, { linkedContactId: contactId });
    res.json({ success: true, data: null });
  } catch (err) { next(err); }
});

router.delete("/:id/contacts/:contactId", write, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const company = await findCompany(req.tenantId!, req.params.id);
    const { count } = await prisma.contact.updateMany({
      where: { id: req.params.contactId, tenantId: req.tenantId!, companyId: company.id }, data: { companyId: null },
    });
    if (!count) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Contact not found.");
    await audit(req, "UPDATE", company.id, { unlinkedContactId: req.params.contactId });
    res.json({ success: true, data: null });
  } catch (err) { next(err); }
});

export default router;
