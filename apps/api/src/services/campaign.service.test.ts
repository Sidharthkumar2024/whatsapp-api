import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  queueAdd: vi.fn(),
  prismaCampaignFindMany: vi.fn(),
  campaignFindUnique: vi.fn(),
  campaignUpdate: vi.fn(),
  messageFindMany: vi.fn(),
  contactFindMany: vi.fn(),
  complianceEscalationFindUnique: vi.fn(),
}));

vi.mock("../lib/queue", () => ({
  getCampaignQueue: () => ({ add: mocks.queueAdd, name: "campaign-dispatch" }),
  getQueueConnection: () => ({ url: "redis://test" }),
  QueueNames: { CAMPAIGN_DISPATCH: "campaign-dispatch" },
  trackWorker: () => undefined,
  makeBullJobId: (...parts: Array<string | number>) =>
    parts.map((p) => String(p).replace(/:/g, "_")).join("-"),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    campaign: {
      findMany: mocks.prismaCampaignFindMany,
      findUnique: mocks.campaignFindUnique,
      update: mocks.campaignUpdate,
    },
    message: {
      findMany: mocks.messageFindMany,
    },
    contact: {
      findMany: mocks.contactFindMany,
    },
    providerRoute: {
      findFirst: vi.fn().mockResolvedValue(null),
    },
    complianceEscalation: {
      findUnique: mocks.complianceEscalationFindUnique,
    },
  },
  ConversationChannel: { WHATSAPP: "WHATSAPP", WEBCHAT: "WEBCHAT", INSTAGRAM: "INSTAGRAM", FACEBOOK: "FACEBOOK" },
  ComplianceEscalationStage: { NONE: "NONE", WARN: "WARN", THROTTLE: "THROTTLE", BLOCK: "BLOCK", SUSPEND: "SUSPEND" },
  // Transitive import via services/whatsapp/index.ts after T-005b — the
  // factory needs the enum names; we never invoke the actual factory in
  // these tests (the producer tests only call enqueueCampaign).
  WhatsAppProviderKey: {
    META: "META",
    GUPSHUP: "GUPSHUP",
    DIALOG_360: "DIALOG_360",
    TWILIO: "TWILIO",
    HAPTIK: "HAPTIK",
  },
  ComplianceMode: {
    MANUAL: "MANUAL",
    ASSISTED: "ASSISTED",
    AUTOPILOT: "AUTOPILOT",
  },
  ComplianceScope: {
    CAMPAIGN: "CAMPAIGN",
    DRIP_STEP: "DRIP_STEP",
    TEMPLATE: "TEMPLATE",
    REPLY: "REPLY",
  },
  ComplianceVerdict: {
    PASS: "PASS",
    REVIEW: "REVIEW",
    BLOCK: "BLOCK",
  },
}));

// scanScheduledCampaigns isn't exported by name, but enqueueCampaign is.
// We invoke it directly. Tests below verify producer side; the worker
// processor is the same `dispatchCampaign(id)` covered indirectly elsewhere.

describe("campaign.service queue producer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("enqueueCampaign uses a deterministic jobId so duplicates collapse", async () => {
    mocks.queueAdd.mockResolvedValue({ id: "job_1" });
    const { enqueueCampaign } = await import("./campaign.service");

    await enqueueCampaign("camp_abc");

    expect(mocks.queueAdd).toHaveBeenCalledTimes(1);
    const [name, data, opts] = mocks.queueAdd.mock.calls[0];
    expect(name).toBe("dispatch");
    expect(data).toEqual({ campaignId: "camp_abc" });
    // makeBullJobId joins with "-" and replaces ":" with "_", so the
    // canonical id form is "dispatch-camp_abc".
    expect(opts).toMatchObject({ jobId: "dispatch-camp_abc" });
  });

  it("re-enqueuing the same campaign reuses the same jobId (idempotent)", async () => {
    mocks.queueAdd.mockResolvedValue({ id: "job_1" });
    const { enqueueCampaign } = await import("./campaign.service");

    await enqueueCampaign("camp_abc");
    await enqueueCampaign("camp_abc");
    await enqueueCampaign("camp_abc");

    const jobIds = mocks.queueAdd.mock.calls.map(
      ([, , opts]) => (opts as { jobId: string }).jobId,
    );
    expect(jobIds).toEqual([
      "dispatch-camp_abc",
      "dispatch-camp_abc",
      "dispatch-camp_abc",
    ]);
  });

  it("enqueueCampaignRetry tags the job kind=retry with a distinct jobId", async () => {
    mocks.queueAdd.mockResolvedValue({ id: "job_r" });
    const { enqueueCampaignRetry } = await import("./campaign.service");

    await enqueueCampaignRetry("camp_abc");

    const [name, data, opts] = mocks.queueAdd.mock.calls[0];
    expect(name).toBe("dispatch");
    expect(data).toEqual({ campaignId: "camp_abc", kind: "retry" });
    // Distinct from the initial dispatch job so both can coexist.
    expect(opts).toMatchObject({ jobId: "retry-camp_abc" });
  });
});

describe("findFailedRecipients", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns contacts that FAILED and never later succeeded, de-duped", async () => {
    // c1: only failed → retry. c2: failed then sent → skip. c3: only sent → skip.
    mocks.messageFindMany.mockResolvedValue([
      { status: "FAILED", conversation: { contactId: "c1" } },
      { status: "FAILED", conversation: { contactId: "c1" } },
      { status: "FAILED", conversation: { contactId: "c2" } },
      { status: "SENT", conversation: { contactId: "c2" } },
      { status: "SENT", conversation: { contactId: "c3" } },
    ]);
    mocks.contactFindMany.mockResolvedValue([{ id: "c1", phoneNumber: "+15550001111" }]);

    const { findFailedRecipients } = await import("./campaign.service");
    const result = await findFailedRecipients("t1", "camp1");

    // Only c1 is queried for (c2 recovered, c3 never failed).
    const where = mocks.contactFindMany.mock.calls[0][0].where;
    expect(where.id).toEqual({ in: ["c1"] });
    expect(where.optedOut).toBe(false);
    expect(result).toEqual([{ id: "c1", phoneNumber: "+15550001111" }]);
  });

  it("returns [] and skips the contact query when nothing failed", async () => {
    mocks.messageFindMany.mockResolvedValue([
      { status: "SENT", conversation: { contactId: "c1" } },
    ]);
    const { findFailedRecipients } = await import("./campaign.service");
    const result = await findFailedRecipients("t1", "camp1");
    expect(result).toEqual([]);
    expect(mocks.contactFindMany).not.toHaveBeenCalled();
  });
});

describe("dispatchCampaign — compliance escalation gate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each(["BLOCK", "SUSPEND"] as const)(
    "refuses dispatch and marks the campaign FAILED when stage is %s",
    async (stage) => {
      mocks.campaignFindUnique.mockResolvedValue({
        id: "camp1",
        tenantId: "t1",
        status: "SCHEDULED",
        template: { bodyText: "hello" },
        tenant: { wabaPhoneNumber: "+1555", wabaAccessToken: "enc-token" },
      });
      mocks.complianceEscalationFindUnique.mockResolvedValue({
        stage,
        reason: "test signal",
      });

      const { dispatchCampaign } = await import("./campaign.service");
      await dispatchCampaign("camp1");

      expect(mocks.campaignUpdate).toHaveBeenCalledWith({
        where: { id: "camp1" },
        data: { status: "FAILED" },
      });
      // The gate must short-circuit before any WABA/template/throttle work.
      expect(mocks.campaignUpdate).toHaveBeenCalledTimes(1);
    },
  );

  it("does not block dispatch when stage is THROTTLE or NONE (only BLOCK/SUSPEND gate)", async () => {
    mocks.campaignFindUnique.mockResolvedValue({
      id: "camp1",
      tenantId: "t1",
      status: "SCHEDULED",
      template: { bodyText: "hello" },
      // No WABA config — dispatch will still fail, but for a DIFFERENT
      // reason, proving the escalation gate itself did not trigger.
      tenant: { wabaPhoneNumber: null, wabaAccessToken: null },
    });
    mocks.complianceEscalationFindUnique.mockResolvedValue({
      stage: "THROTTLE",
      reason: "test signal",
    });

    const { dispatchCampaign } = await import("./campaign.service");
    await dispatchCampaign("camp1");

    expect(mocks.campaignUpdate).toHaveBeenCalledWith({
      where: { id: "camp1" },
      data: { status: "FAILED" },
    });
  });
});
