import { beforeEach, describe, expect, it, vi } from "vitest";
import { stampVerifiedMetaBusinessId } from "../lib/metaDirectBilling";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  update: vi.fn(),
  decrypt: vi.fn(),
  encrypt: vi.fn(),
  transaction: vi.fn(),
  verifyPhone: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: { $transaction: mocks.transaction, tenant: { findUnique: mocks.findUnique, update: mocks.update } },
}));

vi.mock("../lib/tokenCrypto", () => ({
  decryptTokenIfNeeded: mocks.decrypt,
  encryptToken: mocks.encrypt,
}));
vi.mock("./whatsapp/metaPhoneAccess", () => ({ verifyMetaWhatsAppPhone: mocks.verifyPhone }));

const publicRow = {
  wabaId: "waba-1",
  metaBusinessId: stampVerifiedMetaBusinessId("100000000001"),
  wabaPhoneNumber: "phone-1",
  wabaAccessToken: "encrypted-token",
  wabaTokenExpiresAt: null,
  wabaDisplayPhoneNumber: "+919000000000",
  wabaQualityRating: "GREEN",
  wabaMessagingLimitTier: "TIER_1K",
  wabaAccountStatus: "APPROVED",
  wabaLastSyncedAt: new Date("2026-08-30T10:00:00.000Z"),
  wabaLastSyncError: null,
  wabaBusinessName: "Acme Support",
  wabaBusinessVertical: null,
  wabaBusinessAbout: null,
  wabaBusinessProfileSyncedAt: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findUnique.mockResolvedValue({
    wabaPhoneNumber: "phone-1",
    wabaAccessToken: "encrypted-token",
  });
  mocks.decrypt.mockReturnValue("plain-token");
  mocks.update.mockResolvedValue(publicRow);
});

describe("WhatsApp display-name sync", () => {
  it("persists Meta verified_name through the existing status sync", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            display_phone_number: "+919000000000",
            verified_name: "Acme Support",
            name_status: "APPROVED",
            quality_rating: "GREEN",
            messaging_limit_tier: "TIER_1K",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      ),
    );

    const service = await import("./whatsappConfig.service");
    const result = await service.syncWhatsAppBusinessStatus("tenant-1");

    expect(mocks.update.mock.calls[0][0].data).toMatchObject({
      wabaBusinessName: "Acme Support",
      wabaAccountStatus: "APPROVED",
    });
    expect(result).toMatchObject({
      businessName: "Acme Support",
      accountStatus: "APPROVED",
    });
    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining("phone-1?fields="),
      expect.objectContaining({ headers: { Authorization: "Bearer plain-token" } }),
    );
  });
});

describe("WhatsApp direct billing setup", () => {
  it("only exposes verified connections as direct Meta billing", async () => {
    const { getWhatsAppConfig } = await import("./whatsappConfig.service");
    mocks.findUnique.mockResolvedValueOnce(publicRow);
    await expect(getWhatsAppConfig("tenant-1")).resolves.toMatchObject({
      metaBillingDirect: true,
      metaBusinessId: "100000000001",
    });
    mocks.findUnique.mockResolvedValueOnce({ ...publicRow, metaBusinessId: "100000000001" });
    await expect(getWhatsAppConfig("tenant-1")).resolves.toMatchObject({
      metaBillingDirect: false,
      metaBusinessId: null,
    });
  });

  it("keeps the verified connection when the same IDs are submitted, but clears it on manual token replacement", async () => {
    const { updateWhatsAppConfig } = await import("./whatsappConfig.service");
    mocks.findUnique.mockResolvedValue(publicRow);
    mocks.verifyPhone.mockResolvedValue({ id: "phone-1" });
    mocks.encrypt.mockReturnValue("new-encrypted-token");
    mocks.transaction.mockImplementation((callback) => callback({
      tenant: { findUnique: mocks.findUnique, update: mocks.update },
    }));
    mocks.update.mockImplementation(async ({ data }) => ({
      ...publicRow,
      metaBusinessId: data.metaBusinessId === undefined ? publicRow.metaBusinessId : data.metaBusinessId,
    }));

    await expect(updateWhatsAppConfig("tenant-1", { wabaId: "waba-1", phoneNumberId: "phone-1" }))
      .resolves.toMatchObject({ metaBillingDirect: true });
    await expect(updateWhatsAppConfig("tenant-1", { accessToken: "replacement-token" }))
      .resolves.toMatchObject({ metaBillingDirect: false });
    expect(mocks.update).toHaveBeenLastCalledWith(expect.objectContaining({
      data: expect.objectContaining({ metaBusinessId: null, wabaAccessToken: "new-encrypted-token" }),
    }));
  });

  it("does not reserve a new primary phone without proof from Meta", async () => {
    const { updateWhatsAppConfig } = await import("./whatsappConfig.service");
    mocks.findUnique.mockResolvedValue(publicRow);
    mocks.verifyPhone.mockRejectedValue(new Error("Meta could not verify access"));

    await expect(updateWhatsAppConfig("tenant-1", { phoneNumberId: "phone-other" }))
      .rejects.toThrow(/Meta access token/);
    await expect(updateWhatsAppConfig("tenant-1", { phoneNumberId: "phone-other", accessToken: "wrong-token" }))
      .rejects.toThrow(/verify access/);
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });
});
