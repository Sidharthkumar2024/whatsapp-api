// Phase 2a: retarget audience resolution — delivery-state bucketing and
// reply detection against an in-memory message fixture.

import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  campaignFindFirst: vi.fn(),
  messageFindMany: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    campaign: { findFirst: mocks.campaignFindFirst },
    message: { findMany: mocks.messageFindMany },
  },
}));

import { resolveRetargetAudience } from "./campaignRetarget.service";

const campaignRow = {
  id: "camp-1",
  startedAt: new Date("2026-07-01T10:00:00Z"),
  createdAt: new Date("2026-07-01T09:00:00Z"),
};

// Four recipients: read+replied, delivered-not-read, failed, read-no-reply.
const outboundRows = [
  {
    status: "READ",
    deliveredAt: new Date(),
    readAt: new Date(),
    conversationId: "conv-1",
    conversation: { contactId: "c-read-replied" },
  },
  {
    status: "DELIVERED",
    deliveredAt: new Date(),
    readAt: null,
    conversationId: "conv-2",
    conversation: { contactId: "c-delivered" },
  },
  {
    status: "FAILED",
    deliveredAt: null,
    readAt: null,
    conversationId: "conv-3",
    conversation: { contactId: "c-failed" },
  },
  {
    status: "READ",
    deliveredAt: new Date(),
    readAt: new Date(),
    conversationId: "conv-4",
    conversation: { contactId: "c-read-quiet" },
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  mocks.campaignFindFirst.mockResolvedValue(campaignRow);
  mocks.messageFindMany.mockImplementation(
    ({ where }: { where: Record<string, unknown> }) => {
      if (where.direction === "OUTBOUND") return Promise.resolve(outboundRows);
      // Inbound (reply) query: only conv-1 replied after the campaign.
      return Promise.resolve([{ conversationId: "conv-1" }]);
    },
  );
});

describe("resolveRetargetAudience", () => {
  it("buckets recipients by delivery state", async () => {
    const audience = await resolveRetargetAudience({
      tenantId: "t1",
      campaignId: "camp-1",
      states: ["read"],
    });

    expect(audience.sourceRecipients).toBe(4);
    expect(audience.counts.delivered).toBe(3); // read counts as delivered
    expect(audience.counts.read).toBe(2);
    expect(audience.counts.not_read).toBe(1);
    expect(audience.counts.failed).toBe(1);
    expect(audience.contactIds.sort()).toEqual(["c-read-quiet", "c-read-replied"]);
  });

  it("detects replies and their complement", async () => {
    const audience = await resolveRetargetAudience({
      tenantId: "t1",
      campaignId: "camp-1",
      states: ["not_replied"],
    });

    expect(audience.counts.replied).toBe(1);
    // Delivered recipients who never replied.
    expect(audience.contactIds.sort()).toEqual(["c-delivered", "c-read-quiet"]);
  });

  it("skips the inbound query when no reply state is requested", async () => {
    await resolveRetargetAudience({
      tenantId: "t1",
      campaignId: "camp-1",
      states: ["failed"],
    });

    // Only the outbound query ran.
    expect(mocks.messageFindMany).toHaveBeenCalledTimes(1);
  });

  it("unions multiple states without duplicates", async () => {
    const audience = await resolveRetargetAudience({
      tenantId: "t1",
      campaignId: "camp-1",
      states: ["read", "failed", "replied"],
    });

    expect(audience.contactIds.sort()).toEqual([
      "c-failed",
      "c-read-quiet",
      "c-read-replied",
    ]);
  });

  it("404s on a campaign outside the tenant", async () => {
    mocks.campaignFindFirst.mockResolvedValue(null);
    await expect(
      resolveRetargetAudience({
        tenantId: "t-other",
        campaignId: "camp-1",
        states: ["read"],
      }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });
});
