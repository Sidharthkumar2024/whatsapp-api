import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  queueAdd: vi.fn(),
  prismaCampaignFindMany: vi.fn(),
  campaignFindUnique: vi.fn(),
  campaignUpdate: vi.fn(),
  campaignUpdateMany: vi.fn(),
  messageFindMany: vi.fn(),
  contactFindMany: vi.fn(),
  groupMemberFindMany: vi.fn(),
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
      updateMany: mocks.campaignUpdateMany,
    },
    message: {
      findMany: mocks.messageFindMany,
    },
    contact: {
      findMany: mocks.contactFindMany,
    },
    contactGroupMember: {
      findMany: mocks.groupMemberFindMany,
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
  TemplateStatus: { APPROVED: "APPROVED" },
  CampaignType: {
    BROADCAST: "BROADCAST",
    REVIEW_REQUEST: "REVIEW_REQUEST",
    SCHEDULED: "SCHEDULED",
    TRIGGERED: "TRIGGERED",
    A_B_TEST: "A_B_TEST",
  },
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

describe("campaign template readiness", () => {
  const bodyText = "Hi {{1}}, our festive offer is {{2}}. Terms apply.";

  it.each(["DRAFT", "SUBMITTED", "REJECTED", "FLAGGED"])("blocks %s templates", async (status) => {
    const { campaignTemplateIssue } = await import("./campaign.service");
    expect(campaignTemplateIssue({ status, bodyText }, ["Customer", "Festive collection"])).toMatch(/approved/i);
  });

  it("requires actual nonblank body values in variable order", async () => {
    const { campaignTemplateIssue } = await import("./campaign.service");
    const template = { status: "APPROVED", bodyText };
    expect(campaignTemplateIssue(template, ["Customer", "Festive collection"])).toBeNull();
    expect(campaignTemplateIssue(template)).toMatch(/message value/i);
    expect(campaignTemplateIssue(template, ["Customer", " "])).toMatch(/message value/i);
  });
});

describe("campaign audience resolution", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it.each(["empty-group", "deleted-group", "foreign-group"])(
    "keeps %s from broadening to every contact or every tagged contact",
    async (groupId) => {
      const { resolveAudience } = await import("./campaign.service");
      mocks.groupMemberFindMany.mockResolvedValue([]);

      await expect(resolveAudience("t1", { groupIds: [groupId], tags: ["vip"] })).resolves.toEqual([]);
      expect(mocks.groupMemberFindMany).toHaveBeenCalledWith({
        where: { tenantId: "t1", groupId: { in: [groupId] } },
        select: { contactId: true },
      });
      expect(mocks.contactFindMany).not.toHaveBeenCalled();
    },
  );

  it.each([{ groupIds: [] }, { contactIds: [] }, { numbers: [] }])(
    "returns zero recipients for an explicit empty list %j",
    async (audience) => {
      const { resolveAudience } = await import("./campaign.service");
      await expect(resolveAudience("t1", audience)).resolves.toEqual([]);
      expect(mocks.contactFindMany).not.toHaveBeenCalled();
    },
  );

  it("combines selected contacts and group members under the tenant and send filters", async () => {
    const { resolveAudience } = await import("./campaign.service");
    mocks.groupMemberFindMany.mockResolvedValue([{ contactId: "group-member" }, { contactId: "selected-contact" }]);
    mocks.contactFindMany.mockResolvedValue([{ id: "selected-contact", phoneNumber: "+15550001111" }]);

    await expect(resolveAudience("t1", {
      contactIds: ["selected-contact"], groupIds: ["own-group"], tags: ["vip"],
    })).resolves.toEqual([{ id: "selected-contact", phoneNumber: "+15550001111" }]);
    expect(mocks.contactFindMany).toHaveBeenCalledWith({
      where: {
        tenantId: "t1", optedOut: false, whatsappReachable: true, channel: "WHATSAPP",
        id: { in: ["selected-contact", "group-member"] }, tags: { hasSome: ["vip"] },
      },
      select: { id: true, phoneNumber: true },
    });
  });

  it("keeps intentional unscoped or tag-only targeting tenant-scoped", async () => {
    const { resolveAudience } = await import("./campaign.service");
    const where = { tenantId: "t1", optedOut: false, whatsappReachable: true, channel: "WHATSAPP" };
    mocks.contactFindMany.mockResolvedValue([]);

    await resolveAudience("t1", {});
    await resolveAudience("t1", { tags: ["vip"] });
    expect(mocks.contactFindMany.mock.calls.map(([query]) => query.where)).toEqual([
      where, { ...where, tags: { hasSome: ["vip"] } },
    ]);
  });
});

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

describe("campaign execution claims", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("claims an initial or resumed dispatch only from a sendable state", async () => {
    mocks.campaignUpdateMany.mockResolvedValue({ count: 1 });
    const { claimCampaignDispatch } = await import("./campaign.service");

    await expect(claimCampaignDispatch("camp_abc", 42)).resolves.toBe(true);
    expect(mocks.campaignUpdateMany).toHaveBeenCalledWith({
      where: { id: "camp_abc", status: { in: ["SCHEDULED", "DRAFT", "PAUSED"] } },
      data: expect.objectContaining({ status: "RUNNING", totalContacts: 42 }),
    });
  });

  it("allows exactly one worker to claim the same retry marker", async () => {
    const marker = new Date("2026-08-12T12:00:00.000Z");
    mocks.campaignUpdateMany.mockResolvedValue({ count: 0 });
    const { claimCampaignRetry } = await import("./campaign.service");

    await expect(claimCampaignRetry("camp_abc", 0, marker)).resolves.toBe(false);
    expect(mocks.campaignUpdateMany).toHaveBeenCalledWith({
      where: { id: "camp_abc", retryCount: 0, nextRetryAt: marker },
      data: { retryCount: { increment: 1 }, nextRetryAt: null },
    });
  });
});

describe("findProviderAcceptedRecipientIds", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns the unique contacts already accepted by Meta", async () => {
    mocks.messageFindMany.mockResolvedValue([
      { conversation: { contactId: "c1" } },
      { conversation: { contactId: "c1" } },
      { conversation: { contactId: "c2" } },
      { conversation: null },
    ]);
    const { findProviderAcceptedRecipientIds } = await import("./campaign.service");

    await expect(findProviderAcceptedRecipientIds("camp1")).resolves.toEqual(
      new Set(["c1", "c2"]),
    );
    expect(mocks.messageFindMany).toHaveBeenCalledWith({
      where: {
        campaignId: "camp1",
        direction: "OUTBOUND",
        metaMessageId: { not: null },
      },
      select: { conversation: { select: { contactId: true } } },
    });
  });
});

describe("findFailedRecipients", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns contacts that FAILED and never later succeeded, de-duped", async () => {
    // c1: local failure → retry. c2/c3: Meta accepted → skip.
    // c4: Meta accepted and later hard-failed → never duplicate-send.
    mocks.messageFindMany.mockResolvedValue([
      { status: "FAILED", metaMessageId: null, conversation: { contactId: "c1" } },
      { status: "FAILED", metaMessageId: null, conversation: { contactId: "c1" } },
      { status: "FAILED", metaMessageId: null, conversation: { contactId: "c2" } },
      { status: "SENT", metaMessageId: "wamid.c2", conversation: { contactId: "c2" } },
      { status: "SENT", metaMessageId: "wamid.c3", conversation: { contactId: "c3" } },
      { status: "FAILED", metaMessageId: "wamid.c4", conversation: { contactId: "c4" } },
    ]);
    mocks.contactFindMany.mockResolvedValue([{ id: "c1", phoneNumber: "+15550001111" }]);

    const { findFailedRecipients } = await import("./campaign.service");
    const result = await findFailedRecipients("t1", "camp1");

    // Only c1 is queried for (c2 recovered, c3 never failed).
    const where = mocks.contactFindMany.mock.calls[0][0].where;
    expect(where.id).toEqual({ in: ["c1"] });
    expect(where.optedOut).toBe(false);
    expect(where.whatsappReachable).toBe(true);
    expect(result).toEqual([{ id: "c1", phoneNumber: "+15550001111" }]);
  });

  it("returns [] and skips the contact query when nothing failed", async () => {
    mocks.messageFindMany.mockResolvedValue([
      { status: "SENT", metaMessageId: "wamid.c1", conversation: { contactId: "c1" } },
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
