import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  tenantFindFirst: vi.fn(),
  configFindUnique: vi.fn(),
  configUpsert: vi.fn(),
  configUpdate: vi.fn(),
  encryptToken: vi.fn((value: string) => `encrypted:${value}`),
  decryptToken: vi.fn((value: string | null) => value?.replace("encrypted:", "") ?? null),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    tenant: { findFirst: mocks.tenantFindFirst },
    whiteLabelInfrastructureConfig: {
      findUnique: mocks.configFindUnique,
      upsert: mocks.configUpsert,
      update: mocks.configUpdate,
    },
  },
  Prisma: {},
  TenantType: { WHITE_LABEL: "WHITE_LABEL" },
  WhiteLabelRemediationStatus: {
    RUNNING: "RUNNING",
    SUCCEEDED: "SUCCEEDED",
    FAILED: "FAILED",
  },
}));
vi.mock("../lib/tokenCrypto", () => ({
  encryptToken: mocks.encryptToken,
  decryptTokenIfNeeded: mocks.decryptToken,
}));
vi.mock("./domain.service", () => ({ checkDomain: vi.fn() }));
vi.mock("./emailDomain.service", () => ({ verifyAndPersistEmailDomain: vi.fn() }));

import {
  __test__,
  testWhiteLabelInfrastructureConnection,
  upsertWhiteLabelInfrastructureConfig,
} from "./whiteLabelInfrastructure.service";

function config(overrides: Record<string, unknown> = {}) {
  return {
    id: "infra_1",
    partnerTenantId: "partner_1",
    dnsProvider: "CLOUDFLARE",
    apiTokenEncrypted: "encrypted:token-1234567890",
    zoneId: "zone_1",
    autoRemediation: true,
    emailSpfInclude: "include:_spf.resend.com",
    emailDkimSelector: "resend",
    emailDkimValue: "v=DKIM1; p=abc",
    emailDmarcPolicy: "none",
    lastTestedAt: null,
    lastError: null,
    updatedById: "owner",
    createdAt: new Date("2026-08-01T00:00:00.000Z"),
    updatedAt: new Date("2026-08-28T00:00:00.000Z"),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.tenantFindFirst.mockResolvedValue({ id: "partner_1" });
  mocks.configFindUnique.mockResolvedValue(null);
  mocks.configUpsert.mockResolvedValue(config());
  mocks.configUpdate.mockResolvedValue(config());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("SPF remediation", () => {
  it("creates a safe SPF record when none exists", () => {
    expect(__test__.mergeSpf(undefined, "include:_spf.resend.com")).toBe(
      "v=spf1 include:_spf.resend.com ~all",
    );
  });

  it("merges before the existing terminal and stays idempotent", () => {
    const merged = __test__.mergeSpf(
      "v=spf1 include:sendgrid.net -all",
      "include:_spf.resend.com",
    );
    expect(merged).toBe(
      "v=spf1 include:sendgrid.net include:_spf.resend.com -all",
    );
    expect(__test__.mergeSpf(merged, "include:_spf.resend.com")).toBe(merged);
  });
});

describe("infrastructure connection", () => {
  it("encrypts credentials and never returns secret material", async () => {
    const result = await upsertWhiteLabelInfrastructureConfig({
      partnerTenantId: "partner_1",
      actorUserId: "owner",
      zoneId: "zone_1",
      apiToken: "token-1234567890",
      autoRemediation: true,
      emailSpfInclude: "include:_spf.resend.com",
      emailDkimSelector: "resend",
      emailDkimValue: "v=DKIM1; p=abc",
      emailDmarcPolicy: "none",
    });
    expect(mocks.encryptToken).toHaveBeenCalledWith("token-1234567890");
    expect(mocks.configUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          apiTokenEncrypted: "encrypted:token-1234567890",
        }),
      }),
    );
    expect(result).toMatchObject({ hasApiToken: true, hasEmailDkimValue: true });
    expect(JSON.stringify(result)).not.toContain("token-1234567890");
    expect(JSON.stringify(result)).not.toContain("v=DKIM1");
  });

  it("tests the fixed Cloudflare zone endpoint with the decrypted token", async () => {
    mocks.configFindUnique.mockResolvedValue(config());
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          result: { id: "zone_1", name: "example.com", status: "active" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      testWhiteLabelInfrastructureConnection("partner_1"),
    ).resolves.toEqual({
      connected: true,
      zone: { id: "zone_1", name: "example.com", status: "active" },
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.cloudflare.com/client/v4/zones/zone_1",
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer token-1234567890",
        }),
      }),
    );
  });
});
