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
  it("describes one Starter agent seat and one configured number", () => {
    const features = planFeatures(plan({ name: "STARTER", agentLimit: 1, connectedNumberLimit: 1 }));

    expect(features).toContain("1 agent seat");
    expect(features).toContain("WhatsApp shared inbox");
    expect(features).toContain("1 connected WhatsApp number");
  });

  it.each([
    { name: "GROWTH", connectedNumberLimit: 5, agentLimit: 3, contactLimit: 5_000, priceInPaisa: 399_900 },
    { name: "PRO", connectedNumberLimit: 10, agentLimit: 8, contactLimit: 20_000, priceInPaisa: 499_900 },
  ])("publishes accurate annual $name pricing and configured capacities", (limits) => {
    const result = publicPlan(plan({ ...limits, billingCycle: "annual" }));

    expect(result).toMatchObject({ ...limits, billingCycle: "annual" });
    expect(result?.features).toEqual(expect.arrayContaining([
      `${limits.connectedNumberLimit} connected WhatsApp numbers`,
      `${limits.agentLimit} agent seats`,
      `${limits.contactLimit.toLocaleString("en-IN")} contacts`,
      "WhatsApp shared team inbox",
      "Conversation assignment and CRM",
      "WhatsApp templates and scheduled broadcasts",
      "Visual workflow builder and automations",
    ]));
    expect(result?.features.join(" ")).not.toMatch(/\/ month|per month|landing pages|retargeting|unlimited|\d+ users/i);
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

    expect(result?.description).toContain("campaign planning");
    expect(result?.features).toContain("Campaign planning and broadcast support");
    expect(result?.features).not.toContain("Dedicated operating team");
  });

  it("keeps Custom portal options without offering a shared credit line", () => {
    const result = publicPlan(plan({
      name: "CUSTOM",
      description: "Configured custom description",
      apiAccessEnabled: true,
    }));

    expect(result).toMatchObject({ description: "Configured custom description", apiAccessEnabled: true });
    expect(result?.features).toContain("White-label portal and branding options");
    expect(result?.features).toContain("Scoped API keys and webhook tools");
    expect(result?.features.join(" ")).not.toMatch(/credit line|provider rates|\bSLA\b/i);
  });

  it.each([
    ["STARTER", "Start with a free workspace for your contacts and team inbox. No card is required at signup."],
    ["GROWTH", "Run WhatsApp conversations, customer follow-ups, and scheduled broadcasts from a shared team workspace."],
    ["PRO", "Organize WhatsApp conversations, campaigns, and workflows for your team in one workspace."],
  ])("refreshes the saved default description for %s", (name, description) => {
    const result = publicPlan(plan({ name, description }));

    expect(result?.description).toBeTruthy();
    expect(result?.description).not.toMatch(/workspace/i);
  });
});
