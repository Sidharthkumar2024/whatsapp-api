import { describe, expect, it } from "vitest";
import { planFeatures, publicPlan, type PlanCatalogRecord } from "./planCatalog.service";

function plan(overrides: Partial<PlanCatalogRecord> = {}): PlanCatalogRecord {
  return {
    id: "plan-1",
    name: "GROWTH",
    displayName: "Starter",
    description: null,
    priceInPaisa: 99_900,
    billingCycle: "monthly",
    messageQuota: 1_000_000,
    contactLimit: 1_000,
    agentLimit: 10,
    aiCreditsPerMonth: 200,
    campaignLimit: 20,
    chatbotEnabled: true,
    adsIntegrationEnabled: false,
    creativeStudioEnabled: true,
    apiAccessEnabled: false,
    ...overrides,
  };
}

describe("public plan catalog", () => {
  it("publishes the Starter WhatsApp feature set from plan limits", () => {
    const features = planFeatures(plan());

    expect(features).toContain("10 users");
    expect(features).toContain("1 WhatsApp number and shared team inbox");
    expect(features).toContain("Broadcast scheduling and retargeting");
  });

  it("uses the managed-services copy for the operational package", () => {
    const result = publicPlan(
      plan({
        name: "ENTERPRISE",
        displayName: "Managed Services",
        priceInPaisa: 1_499_900,
      }),
    );

    expect(result?.description).toContain("Campaign planning");
    expect(result?.features).toContain("Dedicated operating team");
  });
});
