import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ user: vi.fn(), find: vi.fn(), list: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), audit: vi.fn(), transaction: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: {
  user: { findFirst: m.user }, adPlan: { findFirst: m.find, findMany: m.list, create: m.create, updateMany: m.update, deleteMany: m.remove }, $transaction: m.transaction,
} }));
vi.mock("./audit.service", () => ({ logAudit: m.audit }));
import { createAdPlan, deleteAdPlan, getAdPlan, listAdPlans, updateAdPlan } from "./adPlan.service";
const actor = { tenantId: "tenant-1", userId: "user-1" };
const now = new Date("2026-11-27T12:00:00Z");
const base = {
  id: "plan-1", tenantId: actor.tenantId, platform: "META", name: "", objective: "WHATSAPP_MESSAGES", businessName: "", audience: "",
  destinationUrl: null, currency: "INR", dailyBudgetMinor: null, durationDays: 7, countries: [],
  creative: { headline: "", primaryText: "", description: "", callToAction: "LEARN_MORE", imageUrl: null }, keywords: [],
  status: "DRAFT", revision: 1, createdByUserId: actor.userId, createdAt: now, updatedAt: now,
};
let rows: Map<string, typeof base>;
beforeEach(async () => {
  Object.values(m).forEach(mock => mock.mockReset());
  rows = new Map([[base.id, structuredClone(base)]]);
  m.user.mockResolvedValue({ role: "BUSINESS_ADMIN", customRole: null });
  m.find.mockImplementation(async ({ where }) => {
    const row = rows.get(where.id); return row?.tenantId === where.tenantId ? structuredClone(row) : null;
  });
  m.list.mockImplementation(async ({ where }) => [...rows.values()].filter(row => row.tenantId === where.tenantId &&
    (typeof where.platform === "string" ? row.platform === where.platform : where.platform.in.includes(row.platform))));
  m.create.mockImplementation(async ({ data }) => { const row = { ...structuredClone(base), ...data, id: "new-plan" }; rows.set(row.id, row); return structuredClone(row); });
  m.update.mockImplementation(async ({ where, data }) => {
    const row = rows.get(where.id);
    if (!row || row.tenantId !== where.tenantId || row.revision !== where.revision) return { count: 0 };
    rows.set(row.id, { ...row, ...data, revision: row.revision + 1 }); return { count: 1 };
  });
  m.remove.mockImplementation(async ({ where }) => {
    const row = rows.get(where.id); if (!row || row.tenantId !== where.tenantId || row.revision !== where.revision) return { count: 0 };
    rows.delete(row.id); return { count: 1 };
  });
  const { prisma } = await import("@nexaflow/db");
  m.transaction.mockImplementation(work => work(prisma));
});
const ready = {
  name: "Summer offer", businessName: "Fixture shop", audience: "Consenting shoppers in India", dailyBudgetMinor: 10_000, countries: ["IN"],
  creative: { headline: "Summer offer", primaryText: "Discover our collection", description: "Explore the range", callToAction: "LEARN_MORE" },
};

describe("tenant advertising plan drafts", () => {
  it("saves incomplete drafts durably with explicit readiness and unavailable publication", async () => {
    const result = await createAdPlan(actor, { platform: "META" });
    expect(result).toMatchObject({ status: "DRAFT", revision: 1, dailyBudgetMinor: null, plannedSpendMinor: null, createdByUserId: actor.userId, publication: { available: false } });
    expect(result.readinessIssues).toContain("Set a daily budget.");
    expect(m.create.mock.calls[0][0].data).toMatchObject({ tenantId: actor.tenantId, createdByUserId: actor.userId });
    expect(await getAdPlan(actor, result.id)).toMatchObject({ id: result.id, status: "DRAFT" });
  });

  it("never reads or edits another tenant's plan and rejects client-supplied ownership", async () => {
    rows.set("foreign", { ...structuredClone(base), id: "foreign", tenantId: "other-tenant" });
    await expect(getAdPlan(actor, "foreign")).rejects.toMatchObject({ statusCode: 404 });
    await expect(updateAdPlan(actor, "foreign", { expectedRevision: 1, name: "Overwritten" })).rejects.toMatchObject({ statusCode: 404 });
    await expect(createAdPlan(actor, { platform: "META", tenantId: "other-tenant" })).rejects.toHaveProperty("name", "ZodError");
    expect(await listAdPlans(actor)).toHaveLength(1);
    expect(m.update).not.toHaveBeenCalled();
  });

  it("uses current platform permissions and custom-role scope for reads and writes", async () => {
    m.user.mockResolvedValue({ role: "TEAM_LEAD", customRole: null });
    expect(await getAdPlan(actor, base.id)).toMatchObject({ id: base.id });
    await expect(createAdPlan(actor, { platform: "META" })).rejects.toMatchObject({ statusCode: 403 });
    m.user.mockResolvedValue({ role: "BUSINESS_ADMIN", customRole: { tenantId: actor.tenantId, permissions: ["meta_ads:view"] } });
    expect(await listAdPlans(actor, "META")).toHaveLength(1);
    await expect(listAdPlans(actor, "GOOGLE")).rejects.toMatchObject({ statusCode: 403 });
    await expect(updateAdPlan(actor, base.id, { expectedRevision: 1, name: "No permission" })).rejects.toMatchObject({ statusCode: 403 });
  });

  it("rejects stale revisions and platform switches without overwriting a saved plan", async () => {
    const first = await updateAdPlan(actor, base.id, { expectedRevision: 1, name: "Saved" });
    expect(first.revision).toBe(2);
    await expect(updateAdPlan(actor, base.id, { expectedRevision: 1, name: "Stale" })).rejects.toMatchObject({ statusCode: 409 });
    await expect(updateAdPlan(actor, base.id, { expectedRevision: 2, platform: "GOOGLE" })).rejects.toMatchObject({ statusCode: 409 });
    expect(rows.get(base.id)?.name).toBe("Saved");
  });

  it("allows only one of two concurrent saves at the same revision", async () => {
    const results = await Promise.allSettled([
      updateAdPlan(actor, base.id, { expectedRevision: 1, name: "First" }),
      updateAdPlan(actor, base.id, { expectedRevision: 1, name: "Second" }),
    ]);
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter(result => result.status === "rejected")).toMatchObject([{ reason: { statusCode: 409 } }]);
    expect(rows.get(base.id)?.revision).toBe(2);
    expect(m.audit).toHaveBeenCalledOnce();
  });

  it("keeps oversized Google copy in drafts but requires valid copy, destination and keywords for review", async () => {
    const google = await createAdPlan(actor, { platform: "GOOGLE", ...ready, creative: { ...ready.creative, headline: "x".repeat(31), description: "y".repeat(91) } });
    expect(google.readinessIssues).toContain("Google headlines must be 30 characters or fewer.");
    await expect(updateAdPlan(actor, google.id, { expectedRevision: 1, status: "READY_FOR_REVIEW" })).rejects.toMatchObject({ statusCode: 400 });
    const reviewed = await updateAdPlan(actor, google.id, { expectedRevision: 1, status: "READY_FOR_REVIEW", creative: { headline: "Review this offer", description: "Explore the collection" }, destinationUrl: "https://shop.example.test/collection", keywords: ["seasonal collection"] });
    expect(reviewed).toMatchObject({ status: "READY_FOR_REVIEW", revision: 2, readinessIssues: [], publication: { available: false } });
  });

  it("requires explicit downgrade to draft before making an already reviewed plan incomplete", async () => {
    await updateAdPlan(actor, base.id, { expectedRevision: 1, ...ready, status: "READY_FOR_REVIEW" });
    await expect(updateAdPlan(actor, base.id, { expectedRevision: 2, dailyBudgetMinor: null })).rejects.toMatchObject({ statusCode: 400 });
    expect(await updateAdPlan(actor, base.id, { expectedRevision: 2, status: "DRAFT", dailyBudgetMinor: null })).toMatchObject({ status: "DRAFT", revision: 3, plannedSpendMinor: null });
  });

  it("requires a destination for non-WhatsApp Meta objectives and rejects Google's WhatsApp objective", async () => {
    await expect(createAdPlan(actor, { platform: "GOOGLE", objective: "WHATSAPP_MESSAGES" })).rejects.toMatchObject({ statusCode: 400 });
    await expect(updateAdPlan(actor, base.id, { expectedRevision: 1, ...ready, objective: "SALES", status: "READY_FOR_REVIEW" })).rejects.toMatchObject({ statusCode: 400 });
    expect((await updateAdPlan(actor, base.id, { expectedRevision: 1, ...ready, status: "READY_FOR_REVIEW" })).readinessIssues).toEqual([]);
  });

  it("persists Meta lead options and workspace assets while validating incompatible targeting", async () => {
    const meta = {
      conversionLocation: "INSTANT_FORM", audienceMode: "ADVANTAGE_PLUS", placementMode: "ADVANTAGE_PLUS",
      startDate: "2026-12-06", placement: "STORY", format: "IMAGE",
      ageMin: 24, ageMax: 49, gender: "ALL", interests: "Bookings", location: "Mumbai",
      specialCategory: "NONE", conversionEvent: "", assetReference: "Consultation form", followUp: "Route to the booking team",
    };
    const imageUrl = "/api/v1/media/file/tenant-1/ad-variant.jpg";
    const input = { ...ready, platform: "META", objective: "LEAD_GENERATION", creative: { ...ready.creative, imageUrl, meta } };
    const draft = await createAdPlan(actor, input);
    expect(draft).toMatchObject({ objective: "LEAD_GENERATION", creative: { imageUrl, meta }, readinessIssues: [] });
    await expect(updateAdPlan(actor, draft.id, {
      expectedRevision: 1, creative: { meta: { ...meta, specialCategory: "HOUSING" } },
    })).rejects.toMatchObject({ statusCode: 400 });
    await expect(updateAdPlan(actor, draft.id, {
      expectedRevision: 1, creative: { imageUrl: "/api/v1/media/file/tenant-2/ad-variant.jpg" },
    })).rejects.toMatchObject({ statusCode: 400 });
    await expect(createAdPlan(actor, { ...input, objective: "APP_PROMOTION" })).rejects.toMatchObject({ statusCode: 400 });
  });

  it("validates currencies, exact integer budgets, ISO countries and safe URLs", async () => {
    for (const patch of [{ currency: "JPY" }, { currency: "BHD" }, { dailyBudgetMinor: 1.5 }, { dailyBudgetMinor: -100 }, { countries: ["XX"] }, { countries: ["in", "IN"] }, { destinationUrl: "https://user:password@shop.example.test" }, { creative: { imageUrl: "javascript:alert(1)" } }]) {
      await expect(createAdPlan(actor, { platform: "META", ...patch })).rejects.toHaveProperty("name", "ZodError");
    }
    expect(await createAdPlan(actor, { platform: "META", dailyBudgetMinor: 100_000_000, durationDays: 90, countries: ["in"], currency: "inr" })).toMatchObject({ plannedSpendMinor: 9_000_000_000, countries: ["IN"], currency: "INR" });
  });

  it("requires the saved revision for deletion and audits only small lifecycle metadata", async () => {
    await expect(deleteAdPlan(actor, base.id, 9)).rejects.toMatchObject({ statusCode: 409 });
    expect(await deleteAdPlan(actor, base.id, 1)).toEqual({ id: base.id, deleted: true, revision: 1 });
    expect(m.remove).toHaveBeenCalledWith({ where: { id: base.id, tenantId: actor.tenantId, revision: 1 } });
    expect(m.audit.mock.calls[0][0]).toMatchObject({ resource: "AdPlan", oldValues: { platform: "META", status: "DRAFT", revision: 1 } });
    expect(m.audit.mock.calls[0][0]).not.toHaveProperty("creative");
  });
});
