// Quotations (ADR-173): a price offer the customer opens from a link in the
// chat and accepts or declines. Money is whole paise; totals are always worked
// out here, never taken from the browser. A sent quotation is not edited: copy
// it into a new draft instead, so the customer's version never changes.
import { randomBytes } from "node:crypto";
import { prisma, Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { createNotification } from "./notification.service";

export interface QuotationItem { name: string; quantity: number; unitPaise: number; taxPercent: number }
export interface QuotationTotals { subtotalPaise: number; discountPaise: number; taxPaise: number; totalPaise: number }
/** Largest total: the database column is a 32-bit whole number of paise (₹2 crore). */
export const MAX_TOTAL_PAISE = 2_000_000_000;

/** Pure: tax is charged on each line after its share of the discount. */
export function quotationTotals(items: QuotationItem[], discountPaise: number): QuotationTotals {
  const lines = items.map((item) => Math.round(item.quantity * item.unitPaise));
  const subtotalPaise = lines.reduce((sum, line) => sum + line, 0);
  if (discountPaise > subtotalPaise) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "The discount is more than the quotation amount.");
  const kept = subtotalPaise ? (subtotalPaise - discountPaise) / subtotalPaise : 0;
  const taxPaise = Math.round(items.reduce((sum, item, i) => sum + (lines[i] * kept * item.taxPercent) / 100, 0));
  const totalPaise = subtotalPaise - discountPaise + taxPaise;
  if (Math.max(totalPaise, subtotalPaise) > MAX_TOTAL_PAISE) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "A quotation can be up to ₹2 crore.");
  return { subtotalPaise, discountPaise, taxPaise, totalPaise };
}

/** Pure: the offer stands until the end of its last day (stored as that moment). */
export const isExpired = (row: { status: string; validUntil: Date | null }, now = new Date()) =>
  row.status === "SENT" && row.validUntil !== null && row.validUntil < now;

export async function quotationSettings(tenantId: string) {
  const [saved, tenant] = await Promise.all([
    prisma.quotationSettings.findUnique({ where: { tenantId } }),
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } }),
  ]);
  return {
    sellerName: saved?.sellerName ?? tenant?.name ?? "", address: saved?.address ?? null, gstin: saved?.gstin ?? null,
    terms: saved?.terms ?? null, prefix: saved?.prefix ?? "Q-",
  };
}

export interface QuotationInput {
  contactId: string; leadId?: string | null; companyId?: string | null;
  items: QuotationItem[]; discountPaise: number; validUntil: Date | null; notes: string | null; terms: string | null;
}

export async function createQuotation(tenantId: string, ownerId: string, input: QuotationInput) {
  const totals = quotationTotals(input.items, input.discountPaise);
  return prisma.$transaction(async (tx) => {
    // The upsert locks this business's row, so two quotations never share a number.
    const settings = await tx.quotationSettings.upsert({
      where: { tenantId }, create: { tenantId, lastNumber: 1 }, update: { lastNumber: { increment: 1 } },
    });
    return tx.quotation.create({
      data: {
        tenantId, ownerId, number: `${settings.prefix}${String(settings.lastNumber).padStart(4, "0")}`,
        shareToken: randomBytes(24).toString("base64url"),
        contactId: input.contactId, leadId: input.leadId ?? null, companyId: input.companyId ?? null,
        items: input.items as unknown as Prisma.InputJsonValue, ...totals,
        validUntil: input.validUntil, notes: input.notes, terms: input.terms,
      },
    });
  });
}

/** Only a draft can change; the condition is part of the write. */
export async function updateDraft(tenantId: string, id: string, input: Omit<QuotationInput, "contactId" | "leadId" | "companyId">) {
  const totals = quotationTotals(input.items, input.discountPaise);
  const { count } = await prisma.quotation.updateMany({
    where: { id, tenantId, status: "DRAFT" },
    data: { items: input.items as unknown as Prisma.InputJsonValue, ...totals, validUntil: input.validUntil, notes: input.notes, terms: input.terms },
  });
  if (!count) throw new ApiError(ErrorCodes.CONFLICT, 409, "This quotation was already sent. Copy it to make changes.");
}

export async function markSent(tenantId: string, id: string, userId: string) {
  const row = await prisma.quotation.findFirst({ where: { id, tenantId } });
  if (!row) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Quotation not found.");
  if (row.status === "SENT") return row;
  if (row.status !== "DRAFT") throw new ApiError(ErrorCodes.CONFLICT, 409, "The customer has already answered this quotation.");
  if (row.validUntil && row.validUntil < new Date()) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "The valid-until date has passed. Choose a later date first.");
  const seller = await quotationSettings(tenantId);
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.quotation.updateMany({
      where: { id, tenantId, status: "DRAFT" },
      data: { status: "SENT", sentAt: new Date(), seller: { name: seller.sellerName, address: seller.address, gstin: seller.gstin } },
    });
    if (count && row.leadId) {
      await tx.leadActivity.create({ data: { tenantId, leadId: row.leadId, kind: "note", note: `Quotation ${row.number} sent`, actorType: "user", actorUserId: userId } });
    }
    return tx.quotation.findFirstOrThrow({ where: { id, tenantId } });
  });
}

/** What the customer sees. Drafts and unknown links look the same: not found. */
export async function publicQuotation(shareToken: string) {
  const row = await prisma.quotation.findFirst({
    where: { shareToken, status: { in: ["SENT", "ACCEPTED", "DECLINED"] } },
    select: {
      number: true, status: true, items: true, subtotalPaise: true, discountPaise: true, taxPaise: true, totalPaise: true,
      validUntil: true, notes: true, terms: true, seller: true, sentAt: true, respondedAt: true, contact: { select: { name: true } },
      company: { select: { name: true, gstin: true, address: true } },
    },
  });
  if (!row) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "This quotation is not available.");
  const { contact, company, ...rest } = row;
  return { ...rest, status: isExpired(row) ? "EXPIRED" : row.status, customerName: contact.name, company };
}

/** The customer's one answer. The status condition makes a second answer a no-op. */
export async function answerQuotation(shareToken: string, decision: "ACCEPTED" | "DECLINED", note: string | null) {
  const now = new Date();
  const { count } = await prisma.quotation.updateMany({
    where: { shareToken, status: "SENT", OR: [{ validUntil: null }, { validUntil: { gte: now } }] },
    data: { status: decision, respondedAt: now, responseNote: note },
  });
  if (!count) {
    const current = await publicQuotation(shareToken);
    if (current.status === decision) return current;
    throw new ApiError(ErrorCodes.CONFLICT, 409, current.status === "EXPIRED" ? "This quotation has expired. Ask for a new one." : "This quotation was already answered.");
  }
  const row = await prisma.quotation.findUniqueOrThrow({ where: { shareToken }, include: { contact: { select: { name: true } } } });
  const verb = decision === "ACCEPTED" ? "accepted" : "declined";
  if (row.leadId) {
    await prisma.leadActivity.create({
      data: { tenantId: row.tenantId, leadId: row.leadId, kind: "note", note: `Customer ${verb} quotation ${row.number}${note ? `: ${note}` : ""}`, actorType: "automation" },
    });
  }
  if (row.ownerId) {
    void createNotification({
      tenantId: row.tenantId, userId: row.ownerId, type: "QUOTATION_ANSWERED",
      title: `${row.contact.name} ${verb} quotation ${row.number}`, body: note, linkUrl: `/quotations/${row.id}`,
    }).catch(() => undefined);
  }
  return publicQuotation(shareToken);
}
