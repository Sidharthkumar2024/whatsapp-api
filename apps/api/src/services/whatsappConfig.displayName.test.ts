import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  update: vi.fn(),
  decrypt: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: { tenant: { findUnique: mocks.findUnique, update: mocks.update } },
}));

vi.mock("../lib/tokenCrypto", () => ({
  decryptTokenIfNeeded: mocks.decrypt,
  encryptToken: vi.fn(),
}));

const publicRow = {
  wabaId: "waba-1",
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
      { headers: { Authorization: "Bearer plain-token" } },
    );
  });
});
