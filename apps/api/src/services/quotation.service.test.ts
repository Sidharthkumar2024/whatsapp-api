import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  quotation: { findFirst: vi.fn(), findFirstOrThrow: vi.fn(), findUniqueOrThrow: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
  quotationSettings: { findUnique: vi.fn(), upsert: vi.fn() }, tenant: { findUnique: vi.fn() }, leadActivity: { create: vi.fn() }, $transaction: vi.fn(),
}));
const notify = vi.hoisted(() => vi.fn());
vi.mock("@nexaflow/db", () => ({ prisma: db, Prisma: {} }));
vi.mock("./notification.service", () => ({ createNotification: notify }));
import { answerQuotation, createQuotation, isExpired, markSent, publicQuotation, quotationTotals, updateDraft } from "./quotation.service";

const item = { name: "Website", quantity: 1, unitPaise: 100_000, taxPercent: 18 };
beforeEach(() => {
  vi.resetAllMocks();
  notify.mockResolvedValue(undefined);
  db.$transaction.mockImplementation((run: (tx: typeof db) => unknown) => run(db));
});

describe("quotation totals", () => {
  it("rounds each line and taxes it after its share of the discount", () => {
    expect(quotationTotals([{ ...item, quantity: 2, unitPaise: 50_000 }, { ...item, taxPercent: 0 }], 20_000))
      .toEqual({ subtotalPaise: 200_000, discountPaise: 20_000, taxPaise: 16_200, totalPaise: 196_200 });
    expect(quotationTotals([{ ...item, quantity: 1.5, unitPaise: 333 }], 0).subtotalPaise).toBe(500);
  });
  it("refuses a discount above the amount and totals the column can't hold", () => {
    expect(() => quotationTotals([item], 100_001)).toThrow(/discount/i);
    expect(() => quotationTotals([{ ...item, quantity: 30_000 }], 0)).toThrow(/2 crore/);
  });
});

describe("quotation life", () => {
  it("numbers from the locked settings row and gives an unguessable link", async () => {
    db.quotationSettings.upsert.mockResolvedValue({ prefix: "Q-", lastNumber: 7 });
    db.quotation.create.mockImplementation(({ data }: { data: object }) => data);
    const row = await createQuotation("t1", "u1", { contactId: "c1", items: [item], discountPaise: 0, validUntil: null, notes: null, terms: null });
    expect(row).toMatchObject({ tenantId: "t1", number: "Q-0007", totalPaise: 118_000 });
    expect(row.shareToken).toMatch(/^[A-Za-z0-9_-]{32}$/);
  });
  it("never edits a quotation the customer has seen", async () => {
    db.quotation.updateMany.mockResolvedValue({ count: 0 });
    await expect(updateDraft("t1", "q1", { items: [item], discountPaise: 0, validUntil: null, notes: null, terms: null })).rejects.toMatchObject({ statusCode: 409 });
    expect(db.quotation.updateMany.mock.calls[0][0].where).toEqual({ id: "q1", tenantId: "t1", status: "DRAFT" });
  });
  it("will not send an offer whose last day has passed", async () => {
    db.quotation.findFirst.mockResolvedValue({ id: "q1", status: "DRAFT", validUntil: new Date("2020-01-01") });
    await expect(markSent("t1", "q1", "u1")).rejects.toMatchObject({ statusCode: 400 });
    expect(db.quotation.updateMany).not.toHaveBeenCalled();
  });
  it("shows customers only sent quotations", async () => {
    db.quotation.findFirst.mockResolvedValue(null);
    await expect(publicQuotation("x")).rejects.toMatchObject({ statusCode: 404 });
    expect(db.quotation.findFirst.mock.calls[0][0].where.status).toEqual({ in: ["SENT", "ACCEPTED", "DECLINED"] });
    expect(isExpired({ status: "SENT", validUntil: new Date(0) })).toBe(true);
    expect(isExpired({ status: "ACCEPTED", validUntil: new Date(0) })).toBe(false);
  });
  it("records one answer and tells the owner", async () => {
    db.quotation.updateMany.mockResolvedValue({ count: 1 });
    db.quotation.findUniqueOrThrow.mockResolvedValue({ id: "q1", tenantId: "t1", number: "Q-1", leadId: "d1", ownerId: "u1", contact: { name: "Asha" } });
    db.quotation.findFirst.mockResolvedValue({ status: "ACCEPTED", validUntil: null, contact: { name: "Asha" }, company: null });
    expect((await answerQuotation("tok", "ACCEPTED", null)).status).toBe("ACCEPTED");
    expect(db.leadActivity.create.mock.calls[0][0].data).toMatchObject({ tenantId: "t1", leadId: "d1" });
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "t1", userId: "u1", linkUrl: "/quotations/q1" }));
  });
  it("refuses a second, different answer and an expired offer", async () => {
    db.quotation.updateMany.mockResolvedValue({ count: 0 });
    db.quotation.findFirst.mockResolvedValue({ status: "DECLINED", validUntil: null, contact: { name: "A" }, company: null });
    await expect(answerQuotation("tok", "ACCEPTED", null)).rejects.toMatchObject({ statusCode: 409 });
    db.quotation.findFirst.mockResolvedValue({ status: "SENT", validUntil: new Date(0), contact: { name: "A" }, company: null });
    await expect(answerQuotation("tok", "ACCEPTED", null)).rejects.toThrow(/expired/);
    expect(notify).not.toHaveBeenCalled();
  });
});
