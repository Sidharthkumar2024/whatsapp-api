import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ findNumbers: vi.fn(), group: vi.fn(), query: vi.fn() }));
vi.mock("@nexaflow/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@nexaflow/db")>()),
  prisma: { wabaNumber: { findMany: mocks.findNumbers }, conversation: { groupBy: mocks.group }, $queryRaw: mocks.query },
}));

import { getInboxReport, inboxReportToCsv } from "./reportsInbox.service";

const tenantId = "account-a";
const since = new Date("2026-11-01T00:00:00Z");
const through = new Date("2026-11-08T00:00:00Z");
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
        { channel: "TELEGRAM", wabaNumberId: null, _count: { _all: 2, firstResponseSeconds: 1 }, _sum: { firstResponseSeconds: 8 } },
      ])
      .mockResolvedValueOnce([
        { channel: "WHATSAPP", wabaNumberId: null, _count: { _all: 2 } },
        { channel: "WHATSAPP", wabaNumberId: "disabled", _count: { _all: 1 } },
      ]);

    const { rows } = await getInboxReport(tenantId, since, undefined, { through });
    expect(rows).toEqual([
      { inboxId: "WHATSAPP:primary", wabaNumberId: "primary", inboxName: "Support · +15550000001", conversations: 5, avgFirstResponseSeconds: 50, resolutionCount: 2 },
      { inboxId: "WHATSAPP:secondary", wabaNumberId: "secondary", inboxName: "Sales · +15550000002", conversations: 1, avgFirstResponseSeconds: null, resolutionCount: 0 },
      { inboxId: "WHATSAPP:disabled", wabaNumberId: "disabled", inboxName: "Archive", conversations: 0, avgFirstResponseSeconds: null, resolutionCount: 1 },
      { inboxId: "INSTAGRAM", inboxName: "Instagram Inbox", conversations: 3, avgFirstResponseSeconds: 5, resolutionCount: 0 },
      { inboxId: "TELEGRAM", inboxName: "Telegram Inbox", conversations: 2, avgFirstResponseSeconds: 8, resolutionCount: 0 },
    ]);
    expect(mocks.findNumbers).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId } }));
    expect(mocks.group).toHaveBeenNthCalledWith(1, expect.objectContaining({ where: { tenantId, createdAt: { gte: since, lt: through } } }));
    expect(mocks.group).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: { tenantId, isActive: false, updatedAt: { gte: since, lt: through } },
    }));
    expect(inboxReportToCsv(rows)).toContain("Support · +15550000001,5,50,2\r\n");
  });

  it.each([
    [primary, { OR: [{ wabaNumberId: "primary" }, { wabaNumberId: null }] }],
    [secondary, { wabaNumberId: "secondary" }],
  ])("scopes both aggregates to an owned $id number", async (number, numberScope) => {
    mocks.findNumbers.mockResolvedValue([number]);
    const { rows } = await getInboxReport(tenantId, since, number.id, { through });
    expect(rows).toEqual([
      expect.objectContaining({ wabaNumberId: number.id, conversations: 0 }),
    ]);
    expect(mocks.findNumbers).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId, id: number.id } }));
    const scope = { tenantId, channel: "WHATSAPP", ...numberScope };
    expect(mocks.group).toHaveBeenNthCalledWith(1, expect.objectContaining({
      where: { ...scope, createdAt: { gte: since, lt: through } },
    }));
    expect(mocks.group).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: { ...scope, isActive: false, updatedAt: { gte: since, lt: through } },
    }));
  });

  it("rejects a missing or foreign number before reading conversations", async () => {
    await expect(getInboxReport(tenantId, since, "foreign")).rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.findNumbers).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId, id: "foreign" } }));
    expect(mocks.group).not.toHaveBeenCalled();
  });

  it("keeps a WhatsApp row for an empty or legacy account without number records", async () => {
    await expect(getInboxReport(tenantId, since)).resolves.toMatchObject({ rows: [
      { inboxId: "WHATSAPP", inboxName: "WhatsApp Cloud Inbox", conversations: 0, avgFirstResponseSeconds: null, resolutionCount: 0 },
    ] });
    mocks.group.mockResolvedValueOnce([
      { channel: "WHATSAPP", wabaNumberId: null, _count: { _all: 2, firstResponseSeconds: 0 }, _sum: { firstResponseSeconds: null } },
    ]);
    await expect(getInboxReport(tenantId, since)).resolves.toMatchObject({ rows: [
      expect.objectContaining({ inboxId: "WHATSAPP", conversations: 2, avgFirstResponseSeconds: null }),
    ] });
  });

  it("scopes hourly inbound traffic and report rows to the same team and number access", async () => {
    mocks.findNumbers.mockResolvedValue([primary]);
    mocks.query.mockResolvedValue([{ weekday: 3, hour: 9, received: 7n }]);
    const options = {
      userId: "owner", access: { chatScope: "team" as const, teamId: "support-team", numberIds: [primary.id], maskPhone: true },
      through, includeActivity: true,
    };
    const report = await getInboxReport(tenantId, since, primary.id, options);
    expect(report.hourlyActivity).toEqual({ timeZone: "UTC", counts: [{ weekday: 3, hour: 9, received: 7 }] });
    expect(report.rows[0]?.inboxName).toBe("Support · +•••••••0001");
    expect(mocks.group.mock.calls[0][0].where).toMatchObject({
      tenantId, channel: "WHATSAPP", OR: [{ wabaNumberId: primary.id }, { wabaNumberId: null }], AND: [
        { OR: [{ agentId: "owner" }, { teamId: "support-team" }] },
        { OR: [{ wabaNumberId: { in: [primary.id] } }, { wabaNumberId: null }] },
      ],
    });
    expect(mocks.query).toHaveBeenCalledWith(expect.any(Array), expect.objectContaining({
      text: expect.stringContaining('c."agentId" = $3 OR c."teamId" = $4'),
      values: [tenantId, primary.id, "owner", "support-team", primary.id, tenantId, primary.id],
    }), since, through);
    expect(mocks.group.mock.calls[0][0].where.AND).toContainEqual(expect.objectContaining({ channel: { not: "TELEGRAM" } }));
    expect(mocks.query.mock.calls[0][1].text).toContain('c."channel" <> \'TELEGRAM\'');
    await expect(getInboxReport(tenantId, since, secondary.id, options)).rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.query).toHaveBeenCalledTimes(1);
  });
});
