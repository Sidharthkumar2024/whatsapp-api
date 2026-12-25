import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ tenantFind: vi.fn(), productAccess: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { tenant: { findUnique: m.tenantFind }, platformSetting: { findUnique: async () => null } } }));
vi.mock("./productAccess.service", () => ({ getTenantProductFeatureAccess: m.productAccess }));

import { BASIC_PLAN_DISABLED, getTenantFeatures, isPartnerBasicPlanTenant } from "./features.service";

const tenant = (parentTenantId: string | null, partnerLevel: string | null) => ({
  featuresEnabled: null, parentTenantId, subscriptions: partnerLevel === undefined ? [] : [{ plan: { partnerLevel } }],
});

beforeEach(() => {
  vi.clearAllMocks();
  m.productAccess.mockResolvedValue({});
});

describe("partner basic plans", () => {
  it("only applies to partner customers on a BASIC plan", async () => {
    m.tenantFind.mockResolvedValue(tenant("partner1", "BASIC"));
    expect(await isPartnerBasicPlanTenant("t1")).toBe(true);
    m.tenantFind.mockResolvedValue(tenant(null, "BASIC"));
    expect(await isPartnerBasicPlanTenant("t1")).toBe(false);
    m.tenantFind.mockResolvedValue(tenant("partner1", "FULL"));
    expect(await isPartnerBasicPlanTenant("t1")).toBe(false);
    m.tenantFind.mockResolvedValue(tenant("partner1", null));
    expect(await isPartnerBasicPlanTenant("t1")).toBe(false);
  });

  it("switches off chatbots, CRM, API and integrations but keeps campaigns", async () => {
    m.tenantFind.mockResolvedValue(tenant("partner1", "BASIC"));
    m.productAccess.mockResolvedValue({ flows: true, crm: true });
    const flags = await getTenantFeatures("t1");
    for (const key of BASIC_PLAN_DISABLED) expect(flags[key]).toBe(false);
    expect(flags.campaigns).toBe(true);
    expect(flags.complianceFirewall).toBe(true);
  });

  it("leaves everyone else unchanged, with the new switches on by default", async () => {
    m.tenantFind.mockResolvedValue(tenant("partner1", "FULL"));
    const flags = await getTenantFeatures("t1");
    expect(flags.flows).toBe(true);
    expect(flags.crm).toBe(true);
    expect(flags.integrations).toBe(true);
    expect(flags.channelWhatsApp).toBe(true);
    expect(flags.metaPreview).toBe(false);
    m.tenantFind.mockResolvedValue({ ...tenant("partner1", "FULL"), featuresEnabled: '{"metaPreview":true}' });
    expect((await getTenantFeatures("t1")).metaPreview).toBe(true);
    expect(flags.channelInstagram).toBe(true);
    expect(flags.channelMessenger).toBe(true);
    expect(flags.channelWebchat).toBe(true);
  });
});
