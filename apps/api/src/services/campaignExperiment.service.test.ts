import { describe, expect, it, vi } from "vitest";
import { CampaignStatus, prisma } from "@nexaflow/db";
import {
  buildExperimentResult,
  createCampaignExperiment,
  splitExperimentAudience,
  twoProportionSignificance,
  wilsonInterval,
} from "./campaignExperiment.service";

vi.mock("@nexaflow/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@nexaflow/db")>(),
  prisma: {
    campaign: { create: vi.fn(({ data }) => Promise.resolve(data)) },
    $transaction: (writes: Array<Promise<unknown>>) => Promise.all(writes),
  },
}));

describe("createCampaignExperiment", () => {
  it.each([[false, false], [undefined, true]])("persists the Inbox preference %s for both variants", async (showInInbox, expected) => {
    vi.mocked(prisma.campaign.create).mockClear();
    const result = await createCampaignExperiment({
      tenantId: "tenant-a", name: "Campaign", templateAId: "template-a", templateBId: "template-b",
      contactIds: ["a", "b"], allocationA: 50, scheduledFor: null, showInInbox,
    });
    expect(prisma.campaign.create).toHaveBeenCalledTimes(2);
    expect(result.variants).toMatchObject([
      { tenantId: "tenant-a", variantId: "A", status: CampaignStatus.DRAFT, showInInbox: expected },
      { tenantId: "tenant-a", variantId: "B", status: CampaignStatus.DRAFT, showInInbox: expected },
    ]);
  });

  it("persists a separate location with each scheduled variant", async () => {
    const headerLocationA = { latitude: 0, longitude: -180, name: "West" };
    const headerLocationB = { latitude: 90, longitude: 0, address: "North" };
    const result = await createCampaignExperiment({
      tenantId: "tenant-a", name: "Campaign", templateAId: "template-a", templateBId: "template-b",
      contactIds: ["a", "b"], allocationA: 50, scheduledFor: new Date(), headerLocationA, headerLocationB,
    });
    expect(result.variants.map(({ status, targetContacts }) => ({ status, location: JSON.parse(targetContacts).headerLocation }))).toEqual([
      { status: CampaignStatus.SCHEDULED, location: headerLocationA },
      { status: CampaignStatus.SCHEDULED, location: headerLocationB },
    ]);
  });
});

function variant(
  id: string,
  key: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    id,
    variantId: key,
    status: CampaignStatus.COMPLETED,
    abAllocationPercent: 50,
    abWinner: false,
    abWinnerMetric: null,
    abWinnerSelectedAt: null,
    totalContacts: 100,
    sentCount: 100,
    deliveredCount: 90,
    readCount: 50,
    clickCount: 10,
    conversionCount: 5,
    ...overrides,
  };
}

describe("splitExperimentAudience", () => {
  it("creates deterministic, exact-size, non-overlapping variants", () => {
    const contacts = Array.from(
      { length: 101 },
      (_, index) => `contact_${index}`,
    );
    const first = splitExperimentAudience(contacts, 60, "group_1");
    const replay = splitExperimentAudience(
      [...contacts].reverse(),
      60,
      "group_1",
    );

    expect(first).toEqual(replay);
    expect(first.A).toHaveLength(61);
    expect(first.B).toHaveLength(40);
    expect(new Set([...first.A, ...first.B]).size).toBe(101);
    expect(first.A.some((id) => first.B.includes(id))).toBe(false);
  });

  it("deduplicates contacts before allocation", () => {
    const split = splitExperimentAudience(["a", "a", "b", "c"], 50, "seed");
    expect(new Set([...split.A, ...split.B])).toEqual(new Set(["a", "b", "c"]));
  });
});

describe("experiment statistics", () => {
  it("returns bounded Wilson confidence intervals", () => {
    const interval = wilsonInterval(50, 100);
    expect(interval.low).toBeGreaterThan(0.39);
    expect(interval.high).toBeLessThan(0.61);
    expect(wilsonInterval(0, 0)).toEqual({ low: 0, high: 0 });
  });

  it("detects a statistically significant rate difference", () => {
    const result = twoProportionSignificance(
      { successes: 80, attempts: 100 },
      { successes: 50, attempts: 100 },
    );
    expect(result.statisticallySignificant).toBe(true);
    expect(result.pValue).toBeLessThan(0.05);
  });

  it("recommends the best selected metric and exposes raw evidence", () => {
    const result = buildExperimentResult(
      "group_1",
      [
        variant("campaign_a", "A", { readCount: 45 }),
        variant("campaign_b", "B", { readCount: 68 }),
      ],
      "READ_RATE",
    );
    expect(result.readyForWinner).toBe(true);
    expect(result.recommendedWinnerId).toBe("campaign_b");
    expect(result.variants[1]).toMatchObject({
      variant: "B",
      numerator: 68,
      denominator: 100,
      rate: 0.68,
    });
  });

  it("blocks winner readiness while either variant is unfinished or unsent", () => {
    const result = buildExperimentResult("group_1", [
      variant("campaign_a", "A"),
      variant("campaign_b", "B", {
        status: CampaignStatus.RUNNING,
        sentCount: 0,
      }),
    ]);
    expect(result.readyForWinner).toBe(false);
  });
});
