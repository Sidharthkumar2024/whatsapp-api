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
    const features = planFeatures(plan({ connectedNumberLimit: 1 }));

    expect(features).toContain("10 users");
    expect(features).toContain("WhatsApp shared team inbox");
    expect(features).toContain("1 connected WhatsApp number");
    expect(features).toContain("Broadcast scheduling and retargeting");
  });

  it("advertises only explicitly configured WhatsApp capacity and preserves prices", () => {
    const legacy = publicPlan(plan({ connectedNumberLimit: null }));
    expect(legacy?.connectedNumberLimit).toBeNull();
    expect(legacy?.features.some((feature) => /\d+ (?:connected )?WhatsApp numbers?/.test(feature))).toBe(false);
    const configured = publicPlan(plan({ connectedNumberLimit: 3 }));
    expect(configured?.connectedNumberLimit).toBe(3);
    expect(configured?.features).toContain("3 connected WhatsApp numbers");
    expect(configured?.priceInPaisa).toBe(legacy?.priceInPaisa);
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
