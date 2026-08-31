import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  findFirst: vi.fn(),
  findUnique: vi.fn(),
  syncStatus: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  TenantType: { DIRECT: "DIRECT", BUSINESS: "BUSINESS" },
  TenantStatus: { DELETED: "DELETED" },
  prisma: {
    tenant: {
      findMany: mocks.findMany,
      findFirst: mocks.findFirst,
      findUnique: mocks.findUnique,
    },
  },
}));

vi.mock("./whatsappConfig.service", () => ({
  syncWhatsAppBusinessStatus: mocks.syncStatus,
}));

async function fresh() {
  vi.resetModules();
  return import("./adminWhatsAppDisplayName.service");
}

const base = {
  id: "tenant-1",
  name: "Acme",
  type: "BUSINESS",
  status: "ACTIVE",
  wabaId: "waba-1",
  wabaPhoneNumber: "phone-1",
  wabaDisplayPhoneNumber: "+919000000000",
  wabaBusinessName: "Acme Support",
  wabaAccountStatus: "APPROVED",
  wabaLastSyncedAt: new Date("2026-08-30T10:00:00.000Z"),
  wabaLastSyncError: null,
};

beforeEach(() => vi.clearAllMocks());

describe("SuperAdmin WhatsApp display-name status", () => {
  it("lists redacted cases and summarizes Meta review states", async () => {
    mocks.findMany.mockResolvedValue([
      base,
      {
        ...base,
        id: "tenant-2",
        name: "Beta",
        wabaAccountStatus: "PENDING_REVIEW",
      },
      {
        ...base,
        id: "tenant-3",
        name: "Gamma",
        wabaId: null,
        wabaPhoneNumber: null,
        wabaAccountStatus: null,
      },
      {
        ...base,
        id: "tenant-4",
        name: "Delta",
        wabaAccountStatus: "DECLINED",
      },
    ]);

    const service = await fresh();
    const result = await service.listAdminWhatsAppDisplayNameCases();

    expect(result.summary).toEqual({
      total: 4,
      approved: 1,
      pending: 1,
      actionRequired: 1,
      notConnected: 1,
      unknown: 0,
    });
    expect(result.items[0]).toMatchObject({
      verifiedName: "Acme Support",
      displayNameStatus: "APPROVED",
      state: "APPROVED",
    });
    expect(JSON.stringify(result)).not.toContain("accessToken");
    expect(mocks.findMany.mock.calls[0][0].select).not.toHaveProperty(
      "wabaAccessToken",
    );
  });

  it("reuses the existing Meta synchronizer and returns a redacted case", async () => {
    mocks.findFirst.mockResolvedValue({ id: "tenant-1" });
    mocks.syncStatus.mockResolvedValue({ accountStatus: "APPROVED" });
    mocks.findUnique.mockResolvedValue(base);

    const service = await fresh();
    const result = await service.syncAdminWhatsAppDisplayNameCase("tenant-1");

    expect(mocks.syncStatus).toHaveBeenCalledWith("tenant-1");
    expect(result.state).toBe("APPROVED");
    expect(JSON.stringify(result)).not.toContain("accessToken");
  });

  it("rejects deleted, reseller, and unknown tenant targets", async () => {
    mocks.findFirst.mockResolvedValue(null);
    const service = await fresh();

    await expect(
      service.syncAdminWhatsAppDisplayNameCase("missing"),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.syncStatus).not.toHaveBeenCalled();
  });
});
