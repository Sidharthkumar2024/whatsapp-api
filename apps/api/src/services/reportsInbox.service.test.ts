import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ findNumbers: vi.fn(), group: vi.fn() }));
vi.mock("@nexaflow/db", () => ({
  prisma: { wabaNumber: { findMany: mocks.findNumbers }, conversation: { groupBy: mocks.group } },
}));

import { getInboxReport, inboxReportToCsv } from "./reportsInbox.service";

const tenantId = "account-a";
const since = new Date("2026-11-01T00:00:00Z");
const primary = { id: "primary", label: "Support", displayPhoneNumber: "+15550000001", isPrimary: true };
const secondary = { id: "secondary", label: "Sales", displayPhoneNumber: "+15550000002", isPrimary: false };
const archive = { id: "disabled", label: "Archive", displayPhoneNumber: null, isPrimary: false };

describe("getInboxReport", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.findNumbers.mockResolvedValue([]);
    mocks.group.mockResolvedValue([]);
  });

  it("separates channels and numbers and weights legacy response times into the primary", async () => {
    mocks.findNumbers.mockResolvedValue([primary, secondary, archive]);
    mocks.group
      .mockResolvedValueOnce([
        { channel: "WHATSAPP", wabaNumberId: "primary", _count: { _all: 4, firstResponseSeconds: 2 }, _sum: { firstResponseSeconds: 60 } },
        { channel: "WHATSAPP", wabaNumberId: null, _count: { _all: 1, firstResponseSeconds: 1 }, _sum: { firstResponseSeconds: 90 } },
        { channel: "WHATSAPP", wabaNumberId: "secondary", _count: { _all: 1, firstResponseSeconds: 0 }, _sum: { firstResponseSeconds: null } },
        { channel: "INSTAGRAM", wabaNumberId: null, _count: { _all: 3, firstResponseSeconds: 1 }, _sum: { firstResponseSeconds: 5 } },
      ])
      .mockResolvedValueOnce([
        { channel: "WHATSAPP", wabaNumberId: null, _count: { _all: 2 } },
        { channel: "WHATSAPP", wabaNumberId: "disabled", _count: { _all: 1 } },
      ]);

    const rows = await getInboxReport(tenantId, since);
    expect(rows).toEqual([
      { inboxId: "WHATSAPP:primary", wabaNumberId: "primary", inboxName: "Support · +15550000001", conversations: 5, avgFirstResponseSeconds: 50, resolutionCount: 2 },
      { inboxId: "WHATSAPP:secondary", wabaNumberId: "secondary", inboxName: "Sales · +15550000002", conversations: 1, avgFirstResponseSeconds: null, resolutionCount: 0 },
      { inboxId: "WHATSAPP:disabled", wabaNumberId: "disabled", inboxName: "Archive", conversations: 0, avgFirstResponseSeconds: null, resolutionCount: 1 },
      { inboxId: "INSTAGRAM", inboxName: "Instagram Inbox", conversations: 3, avgFirstResponseSeconds: 5, resolutionCount: 0 },
    ]);
    expect(mocks.findNumbers).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId } }));
    expect(mocks.group).toHaveBeenNthCalledWith(1, expect.objectContaining({ where: { tenantId, createdAt: { gte: since } } }));
    expect(mocks.group).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: { tenantId, isActive: false, updatedAt: { gte: since } },
    }));
    expect(inboxReportToCsv(rows)).toContain("Support · +15550000001,5,50,2\r\n");
  });

  it.each([
    [primary, { OR: [{ wabaNumberId: "primary" }, { wabaNumberId: null }] }],
    [secondary, { wabaNumberId: "secondary" }],
  ])("scopes both aggregates to an owned $id number", async (number, numberScope) => {
    mocks.findNumbers.mockResolvedValue([number]);
    await expect(getInboxReport(tenantId, since, number.id)).resolves.toEqual([
      expect.objectContaining({ wabaNumberId: number.id, conversations: 0 }),
    ]);
    expect(mocks.findNumbers).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId, id: number.id } }));
    const scope = { tenantId, channel: "WHATSAPP", ...numberScope };
    expect(mocks.group).toHaveBeenNthCalledWith(1, expect.objectContaining({
      where: { ...scope, createdAt: { gte: since } },
    }));
    expect(mocks.group).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: { ...scope, isActive: false, updatedAt: { gte: since } },
    }));
  });

  it("rejects a missing or foreign number before reading conversations", async () => {
    await expect(getInboxReport(tenantId, since, "foreign")).rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.findNumbers).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId, id: "foreign" } }));
    expect(mocks.group).not.toHaveBeenCalled();
  });

  it("keeps a WhatsApp row for an empty or legacy account without number records", async () => {
    await expect(getInboxReport(tenantId, since)).resolves.toEqual([
      { inboxId: "WHATSAPP", inboxName: "WhatsApp Cloud Inbox", conversations: 0, avgFirstResponseSeconds: null, resolutionCount: 0 },
    ]);
    mocks.group.mockResolvedValueOnce([
      { channel: "WHATSAPP", wabaNumberId: null, _count: { _all: 2, firstResponseSeconds: 0 }, _sum: { firstResponseSeconds: null } },
    ]);
    await expect(getInboxReport(tenantId, since)).resolves.toEqual([
      expect.objectContaining({ inboxId: "WHATSAPP", conversations: 2, avgFirstResponseSeconds: null }),
    ]);
  });
});
