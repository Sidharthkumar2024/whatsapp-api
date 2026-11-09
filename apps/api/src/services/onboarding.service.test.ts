import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  tenantFindUnique: vi.fn(),
  tenantUpdate: vi.fn(),
  contactCount: vi.fn(),
  templateCount: vi.fn(),
  userCount: vi.fn(),
  aiAgentCount: vi.fn(),
  flowCount: vi.fn(),
  campaignCount: vi.fn(),
  messageCount: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    tenant: { findUnique: mocks.tenantFindUnique, update: mocks.tenantUpdate },
    contact: { count: mocks.contactCount },
    whatsAppTemplate: { count: mocks.templateCount },
    user: { count: mocks.userCount },
    aiAgent: { count: mocks.aiAgentCount },
    chatbotFlow: { count: mocks.flowCount },
    campaign: { count: mocks.campaignCount },
    message: { count: mocks.messageCount },
  },
}));

import { getOnboardingStatus, saveOnboardingProfile } from "./onboarding.service";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.templateCount.mockResolvedValue(0);
  mocks.userCount.mockResolvedValue(0);
  mocks.flowCount.mockResolvedValue(0);
  mocks.campaignCount.mockResolvedValue(0);
});

describe("getOnboardingStatus", () => {
  it("returns all-incomplete for a fresh tenant", async () => {
    mocks.tenantFindUnique.mockResolvedValue({
      wabaAccessToken: null,
      wabaPhoneNumber: null,
    });
    mocks.contactCount.mockResolvedValue(0);
    mocks.aiAgentCount.mockResolvedValue(0);
    mocks.messageCount.mockResolvedValue(0);

    const status = await getOnboardingStatus("tenant_1");

    expect(status.totalSteps).toBe(8);
    expect(status.completedSteps).toBe(0);
    expect(status.completed).toBe(false);
    expect(status.steps.map((s) => s.done)).toEqual([
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
    // Each step has a "Connect / Add / Create" CTA in the incomplete state
    expect(status.steps[0].ctaLabel).toBe("Complete profile");
    expect(status.steps[1].ctaLabel).toBe("Connect now");
    expect(status.steps[2].ctaLabel).toBe("Add contacts");
    expect(status.steps[5].ctaLabel).toBe("Build automation");
    // Detail copy doesn't claim things that didn't happen
    expect(status.steps[2].detail).toBeNull();
    expect(status.steps[3].detail).toBeNull();
    expect(status.steps[7].detail).toBeNull();
  });

  it("WhatsApp is done only when BOTH token AND phone number are set", async () => {
    mocks.contactCount.mockResolvedValue(0);
    mocks.aiAgentCount.mockResolvedValue(0);
    mocks.messageCount.mockResolvedValue(0);

    // Token but no phone -> not done
    mocks.tenantFindUnique.mockResolvedValueOnce({
      wabaAccessToken: "tok",
      wabaPhoneNumber: null,
    });
    let status = await getOnboardingStatus("tenant_1");
    expect(status.steps[1].done).toBe(false);

    // Phone but no token -> not done
    mocks.tenantFindUnique.mockResolvedValueOnce({
      wabaAccessToken: null,
      wabaPhoneNumber: "123",
    });
    status = await getOnboardingStatus("tenant_1");
    expect(status.steps[1].done).toBe(false);

    // Both -> done
    mocks.tenantFindUnique.mockResolvedValueOnce({
      wabaAccessToken: "tok",
      wabaPhoneNumber: "123",
    });
    status = await getOnboardingStatus("tenant_1");
    expect(status.steps[1].done).toBe(true);
    expect(status.steps[1].detail).toBe("WhatsApp account linked. Review setup in WhatsApp settings.");
  });

  it("contacts step done with proper pluralization", async () => {
    mocks.tenantFindUnique.mockResolvedValue({
      wabaAccessToken: "tok",
      wabaPhoneNumber: "123",
    });
    mocks.aiAgentCount.mockResolvedValue(0);
    mocks.messageCount.mockResolvedValue(0);

    mocks.contactCount.mockResolvedValueOnce(1);
    let status = await getOnboardingStatus("tenant_1");
    expect(status.steps[2].done).toBe(true);
    expect(status.steps[2].detail).toBe("1 contact in your CRM");

    mocks.contactCount.mockResolvedValueOnce(2_500);
    status = await getOnboardingStatus("tenant_1");
    expect(status.steps[2].detail).toBe("2,500 contacts in your CRM");
  });

  it("agent step counts ACTIVE only — DRAFT/DISABLED/ARCHIVED don't count", async () => {
    mocks.tenantFindUnique.mockResolvedValue({
      wabaAccessToken: "tok",
      wabaPhoneNumber: "123",
    });
    mocks.contactCount.mockResolvedValue(10);
    mocks.messageCount.mockResolvedValue(0);
    mocks.aiAgentCount.mockResolvedValue(2);

    const status = await getOnboardingStatus("tenant_1");

    // Verify the where clause filters to status: ACTIVE
    expect(mocks.aiAgentCount).toHaveBeenCalledWith({
      where: { tenantId: "tenant_1", status: "ACTIVE" },
    });
    expect(status.steps[5].done).toBe(true);
    expect(status.steps[5].detail).toBe("2 active automations");
  });

  it("send_message step counts OUTBOUND messages via the conversation join", async () => {
    mocks.tenantFindUnique.mockResolvedValue({
      wabaAccessToken: "tok",
      wabaPhoneNumber: "123",
    });
    mocks.contactCount.mockResolvedValue(10);
    mocks.aiAgentCount.mockResolvedValue(1);
    mocks.messageCount.mockResolvedValue(42);

    const status = await getOnboardingStatus("tenant_1");

    const whereArg = mocks.messageCount.mock.calls[0][0].where;
    expect(whereArg.conversation).toEqual({ tenantId: "tenant_1" });
    expect(whereArg.direction).toBe("OUTBOUND");
    expect(status.steps[7].done).toBe(true);
    expect(status.steps[7].detail).toBe("42 outbound messages sent");
  });

  it("returns completed=true and all steps done when every check passes", async () => {
    mocks.tenantFindUnique.mockResolvedValue({
      wabaAccessToken: "tok",
      wabaPhoneNumber: "123",
      onboardingProfileAt: new Date(),
    });
    mocks.contactCount.mockResolvedValue(100);
    mocks.templateCount.mockResolvedValue(1);
    mocks.userCount.mockResolvedValue(1);
    mocks.aiAgentCount.mockResolvedValue(1);
    mocks.campaignCount.mockResolvedValue(1);
    mocks.messageCount.mockResolvedValue(50);

    const status = await getOnboardingStatus("tenant_1");

    expect(status.completedSteps).toBe(8);
    expect(status.completed).toBe(true);
    expect(status.steps.every((s) => s.done)).toBe(true);
  });

  it("partial completion counts correctly", async () => {
    mocks.tenantFindUnique.mockResolvedValue({
      wabaAccessToken: "tok",
      wabaPhoneNumber: "123",
      onboardingProfileAt: new Date(),
    });
    mocks.contactCount.mockResolvedValue(10);
    mocks.aiAgentCount.mockResolvedValue(0); // no agent yet
    mocks.messageCount.mockResolvedValue(5); // sent some, no agent

    const status = await getOnboardingStatus("tenant_1");

    expect(status.completedSteps).toBe(4);
    expect(status.completed).toBe(false);
    expect(status.steps[0].done).toBe(true);
    expect(status.steps[1].done).toBe(true);
    expect(status.steps[2].done).toBe(true);
    expect(status.steps[5].done).toBe(false);
    expect(status.steps[7].done).toBe(true);
  });

  it("handles missing tenant gracefully (returns all-not-done)", async () => {
    mocks.tenantFindUnique.mockResolvedValue(null);
    mocks.contactCount.mockResolvedValue(0);
    mocks.aiAgentCount.mockResolvedValue(0);
    mocks.messageCount.mockResolvedValue(0);

    const status = await getOnboardingStatus("nonexistent");
    expect(status.steps[0].done).toBe(false);
    expect(status.steps[1].done).toBe(false);
    expect(status.completed).toBe(false);
  });
});

describe("onboarding profile", () => {
  it("surfaces an incomplete profile by default", async () => {
    mocks.tenantFindUnique.mockResolvedValue({
      wabaAccessToken: null,
      wabaPhoneNumber: null,
      name: "Acme",
      website: null,
      industry: null,
      referralSource: null,
      businessCountry: null,
      onboardingProfileAt: null,
    });
    mocks.contactCount.mockResolvedValue(0);
    mocks.aiAgentCount.mockResolvedValue(0);
    mocks.messageCount.mockResolvedValue(0);

    const status = await getOnboardingStatus("t1");
    expect(status.profile.complete).toBe(false);
    expect(status.profile.name).toBe("Acme");
  });

  it("saveOnboardingProfile writes fields + stamps completion", async () => {
    mocks.tenantUpdate.mockResolvedValue({});
    mocks.tenantFindUnique.mockResolvedValue({
      wabaAccessToken: null,
      wabaPhoneNumber: null,
      name: "Acme Corp",
      website: "https://acme.test",
      industry: "E-Commerce",
      referralSource: "Google search",
      businessCountry: "India",
      onboardingProfileAt: new Date(),
    });
    mocks.contactCount.mockResolvedValue(0);
    mocks.aiAgentCount.mockResolvedValue(0);
    mocks.messageCount.mockResolvedValue(0);

    const status = await saveOnboardingProfile("t1", {
      businessName: "Acme Corp",
      website: "https://acme.test",
      country: "India",
      referralSource: "Google search",
      industry: "E-Commerce",
    });

    expect(mocks.tenantUpdate).toHaveBeenCalledTimes(1);
    const arg = mocks.tenantUpdate.mock.calls[0][0];
    expect(arg.where).toEqual({ id: "t1" });
    expect(arg.data.name).toBe("Acme Corp");
    expect(arg.data.industry).toBe("E-Commerce");
    expect(arg.data.businessCountry).toBe("India");
    expect(arg.data.onboardingProfileAt).toBeInstanceOf(Date);
    expect(status.profile.complete).toBe(true);
    expect(status.profile.industry).toBe("E-Commerce");
  });
});
