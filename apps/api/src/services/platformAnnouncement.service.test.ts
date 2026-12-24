import { beforeEach, describe, expect, it, vi } from "vitest";
import { UserRole } from "@nexaflow/shared";
const db = vi.hoisted(() => ({ tenant: vi.fn(), many: vi.fn(), one: vi.fn(), create: vi.fn(), update: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { tenant: { findUnique: db.tenant }, platformAnnouncement: { findMany: db.many, findUnique: db.one, create: db.create, update: db.update } } }));
import { createAnnouncement, currentAnnouncements, updateAnnouncement } from "./platformAnnouncement.service";

const now = new Date("2026-12-24T10:00:00Z");
const input = { title: "Update", body: "Words", audience: "EVERYONE" as const, tone: "INFO" as const, startsAt: null, endsAt: null };
describe("platform announcements", () => {
  beforeEach(() => { vi.resetAllMocks(); db.many.mockResolvedValue([]); });
  it.each([
    ["a direct customer", UserRole.BUSINESS_ADMIN, null, ["EVERYONE", "DIRECT_CUSTOMERS"]],
    ["a white-label partner's customer", UserRole.BUSINESS_ADMIN, "partner", ["EVERYONE"]],
    ["a partner", UserRole.WHITE_LABEL_ADMIN, null, ["EVERYONE", "PARTNERS"]],
  ])("shows %s only what is meant for them", async (_who, role, parentTenantId, audiences) => {
    db.tenant.mockResolvedValue({ parentTenantId });
    await currentAnnouncements("t1", role, now);
    expect(db.many.mock.calls[0][0].where).toEqual({ audience: { in: audiences }, startsAt: { lte: now }, OR: [{ endsAt: null }, { endsAt: { gt: now } }] });
  });
  it("starts now unless scheduled, and refuses an end in the past", async () => {
    await createAnnouncement(input, "u1", now);
    expect(db.create).toHaveBeenCalledWith({ data: { ...input, startsAt: now, createdByUserId: "u1" } });
    expect(() => createAnnouncement({ ...input, endsAt: new Date("2026-12-23") }, "u1", now)).toThrow("The end must be after the start");
  });
  it("keeps the first start time when a live announcement is edited", async () => {
    const startsAt = new Date("2026-12-20"); db.one.mockResolvedValue({ id: "a", startsAt });
    await updateAnnouncement("a", input, now);
    expect(db.update.mock.calls[0][0].data.startsAt).toBe(startsAt);
  });
});
