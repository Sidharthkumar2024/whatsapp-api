import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  queueAdd: vi.fn(),
  prismaCampaignFindMany: vi.fn(),
  campaignFindUnique: vi.fn(),
  campaignFindFirst: vi.fn(),
  campaignUpdate: vi.fn(),
  campaignUpdateMany: vi.fn(),
  auditLogCreate: vi.fn(),
  campaignComplianceCheck: vi.fn(),
  canSendNow: vi.fn(),
  recordSend: vi.fn(),
  sendTemplate: vi.fn(),
  resolveReviewCampaignSender: vi.fn(),
  getNativeGifSender: vi.fn(),
  canAfford: vi.fn(),
  debit: vi.fn(),
  messageFindMany: vi.fn(),
  messageCount: vi.fn(),
  messageFindFirst: vi.fn(),
  messageCreate: vi.fn(),
  contactCreateMany: vi.fn(),
  contactFindMany: vi.fn(),
  contactFindFirst: vi.fn(),
  campaignSkipCreateMany: vi.fn(),
  conversationFindFirst: vi.fn(),
  conversationUpdate: vi.fn(),
  groupMemberFindMany: vi.fn(),
  complianceEscalationFindUnique: vi.fn(),
  getTenantFeatures: vi.fn(),
  tenantFindFirst: vi.fn(),
}));

vi.mock("../lib/queue", () => ({
  getCampaignQueue: () => ({ add: mocks.queueAdd, name: "campaign-dispatch" }),
  getQueueConnection: () => ({ url: "redis://test" }),
  QueueNames: { CAMPAIGN_DISPATCH: "campaign-dispatch" },
  trackWorker: () => undefined,
  makeBullJobId: (...parts: Array<string | number>) =>
    parts.map((p) => String(p).replace(/:/g, "_")).join("-"),
}));

vi.mock("./compliance.service", async (importOriginal) => ({
  ...await importOriginal<typeof import("./compliance.service")>(),
  runComplianceCheck: mocks.campaignComplianceCheck,
}));

vi.mock("./sendThrottle.service", async (importOriginal) => ({
  ...await importOriginal<typeof import("./sendThrottle.service")>(),
  canSendNow: mocks.canSendNow,
  recordSend: mocks.recordSend,
}));

vi.mock("./whatsapp.service", () => ({ sendWhatsAppTemplate: mocks.sendTemplate }));
vi.mock("./reviewRequest.service", async (importOriginal) => ({
  ...await importOriginal<typeof import("./reviewRequest.service")>(),
  resolveReviewCampaignSender: mocks.resolveReviewCampaignSender,
}));
vi.mock("./whatsapp/metaMarketingMessages", () => ({ getNativeGifSender: mocks.getNativeGifSender }));
vi.mock("./billing.service", async (importOriginal) => ({
  ...await importOriginal<typeof import("./billing.service")>(),
  assertCanAffordMessage: mocks.canAfford,
  debitMessage: mocks.debit,
}));
vi.mock("./whatsapp/metaBilling", () => ({
  resolveWhatsAppMessageBilling: async () => ({ metaBillingDirect: true }),
}));

vi.mock("./features.service", () => ({ getTenantFeatures: mocks.getTenantFeatures }));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    campaign: {
      findMany: mocks.prismaCampaignFindMany,
      findFirst: mocks.campaignFindFirst,
      findUnique: mocks.campaignFindUnique,
      update: mocks.campaignUpdate,
      updateMany: mocks.campaignUpdateMany,
    },
    message: {
      findMany: mocks.messageFindMany,
      create: mocks.messageCreate,
      count: mocks.messageCount,
      findFirst: mocks.messageFindFirst,
    },
    contact: {
      createMany: mocks.contactCreateMany,
      findMany: mocks.contactFindMany,
      findFirst: mocks.contactFindFirst,
    },
    conversation: { findFirst: mocks.conversationFindFirst, update: mocks.conversationUpdate },
    campaignSkip: { createMany: mocks.campaignSkipCreateMany },
    contactGroupMember: {
      findMany: mocks.groupMemberFindMany,
    },
    providerRoute: {
      findFirst: vi.fn().mockResolvedValue(null),
    },
    complianceEscalation: {
      findUnique: mocks.complianceEscalationFindUnique,
    },
    tenant: {
      findUnique: vi.fn().mockResolvedValue(null),
      findFirst: mocks.tenantFindFirst,
    },
    $transaction: (fn: (tx: unknown) => unknown) => fn({
      campaign: {
        updateMany: mocks.campaignUpdateMany,
        findFirst: mocks.campaignFindFirst,
        findMany: mocks.prismaCampaignFindMany,
      },
      auditLog: { create: mocks.auditLogCreate },
    }),
  },
  ConversationChannel: { WHATSAPP: "WHATSAPP", WEBCHAT: "WEBCHAT", INSTAGRAM: "INSTAGRAM", FACEBOOK: "FACEBOOK" },
  ComplianceEscalationStage: { NONE: "NONE", WARN: "WARN", THROTTLE: "THROTTLE", BLOCK: "BLOCK", SUSPEND: "SUSPEND" },
  TemplateStatus: { APPROVED: "APPROVED" },
  TenantStatus: { ACTIVE: "ACTIVE" },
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

function allowCampaignWorkspace() {
  mocks.tenantFindFirst.mockResolvedValue({ id: "active-workspace" });
  mocks.getTenantFeatures.mockResolvedValue({ campaigns: true });
}

beforeEach(allowCampaignWorkspace);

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

  it("uses the campaign's HTTPS media override and rejects missing media and unexpected overrides", async () => {
    const { campaignMediaHeader } = await import("./campaign.service");
    const template = { headerType: "IMAGE", headerMediaUrl: "https://files.example.test/sample.jpg" };
    expect(campaignMediaHeader(template, "https://files.example.test/campaign.jpg")).toEqual({
      type: "header", parameters: [{ type: "image", image: { link: "https://files.example.test/campaign.jpg" } }],
    });
    expect(() => campaignMediaHeader({ headerType: "IMAGE" })).toThrow(/public HTTPS/);
    expect(() => campaignMediaHeader(template, "http://files.example.test/image.jpg")).toThrow(/public HTTPS/);
    expect(() => campaignMediaHeader({ headerType: "NONE" }, template.headerMediaUrl)).toThrow(/does not use/);
  });

  it("validates location headers and preserves zero and optional labels", async () => {
    const { campaignLocationHeader } = await import("./campaign.service");
    const template = { headerType: "LOCATION" };
    expect(campaignLocationHeader(template, { latitude: 0, longitude: -180, name: " Main store ", address: " " })).toEqual({
      type: "header", parameters: [{ type: "location", location: { latitude: "0", longitude: "-180", name: "Main store" } }],
    });
    for (const input of [undefined, { latitude: 91, longitude: 10 }, { latitude: "0", longitude: 10 }, { latitude: 0, longitude: Infinity }]) {
      expect(() => campaignLocationHeader(template, input)).toThrow(/valid latitude and longitude/);
    }
    expect(() => campaignLocationHeader({ headerType: "IMAGE" }, { latitude: 0, longitude: 0 })).toThrow(/does not use/);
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
        tenantId: "t1", optedOut: false, whatsappReachable: true, channel: "WHATSAPP", whatsappBlockedAt: null,
        id: { in: ["selected-contact", "group-member"] }, tags: { hasSome: ["vip"] },
      },
      select: { id: true, phoneNumber: true },
    });
  });

  it("keeps intentional unscoped or tag-only targeting tenant-scoped", async () => {
    const { resolveAudience } = await import("./campaign.service");
    const where = { tenantId: "t1", optedOut: false, whatsappReachable: true, channel: "WHATSAPP", whatsappBlockedAt: null };
    mocks.contactFindMany.mockResolvedValue([]);

    await resolveAudience("t1", {});
    await resolveAudience("t1", { tags: ["vip"] });
    expect(mocks.contactFindMany.mock.calls.map(([query]) => query.where)).toEqual([
      where, { ...where, tags: { hasSome: ["vip"] } },
    ]);
  });

  it("requires recorded opt-in for the explicit all-contacts audience and for a saved retarget audience", async () => {
    const { resolveAudience } = await import("./campaign.service");
    mocks.contactFindMany.mockResolvedValue([]);
    const consentWhere = { tenantId: "t1", optedOut: false, whatsappReachable: true, channel: "WHATSAPP", whatsappBlockedAt: null, optedInAt: { not: null } };
    await resolveAudience("t1", { allContacts: true }, []);
    await resolveAudience("t1", { requireRecordedOptIn: true, contactIds: ["retargeted"] }, []);
    await expect(resolveAudience("t1", { requireRecordedOptIn: true, contactIds: [] })).resolves.toEqual([]);
    expect(mocks.contactFindMany.mock.calls.map(([query]) => query.where)).toEqual([
      consentWhere, { ...consentWhere, id: { in: ["retargeted"] } },
    ]);
  });

  it("rechecks opted-out, unreachable and other-channel contacts when resolving CSV recipients", async () => {
    const { resolveAudience } = await import("./campaign.service");
    mocks.contactFindMany.mockResolvedValue([]);
    await resolveAudience("t1", { numbers: ["+12025550101", "+12025550101"] });
    expect(mocks.contactFindMany).toHaveBeenCalledWith({
      where: {
        tenantId: "t1", phoneNumber: { in: ["+12025550101"] }, optedOut: false, whatsappReachable: true, channel: "WHATSAPP", whatsappBlockedAt: null,
      },
      select: { id: true, phoneNumber: true },
    });
  });

  it("does not recreate an opted-out contact with the alternate international phone format", async () => {
    const { resolveAudience } = await import("./campaign.service");
    mocks.contactFindMany.mockResolvedValueOnce([{ id: "existing", phoneNumber: "919876543210", name: "Existing", optedOut: true, whatsappReachable: true, channel: "WHATSAPP" }]);
    const skips: Parameters<typeof resolveAudience>[2] = [];
    expect(await resolveAudience("t1", { numbers: ["+919876543210"] }, skips)).toEqual([]);
    expect(mocks.contactCreateMany).not.toHaveBeenCalled();
    expect(skips).toEqual([{ contactId: "existing", phone: "919876543210", name: "Existing", reason: "opted_out" }]);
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

  it("claims only the exact tenant campaign snapshot that passed preflight", async () => {
    mocks.campaignUpdateMany.mockResolvedValue({ count: 1 });
    const { claimCampaignDispatch } = await import("./campaign.service");

    const snapshot = { id: "camp_abc", tenantId: "t1", status: "SCHEDULED" as const, updatedAt: new Date("2026-08-12T12:00:00.000Z") };
    await expect(claimCampaignDispatch(snapshot, 42)).resolves.toBe(true);
    expect(mocks.campaignUpdateMany).toHaveBeenCalledWith({
      where: snapshot,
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

describe("recurring broadcast dispatch", () => {
  const seriesId = "a".repeat(24);
  const actor = { campaignId: "run-1", tenantId: "tenant-a", userId: "owner-a", ipAddress: "127.0.0.1", userAgent: "test" };
  const recurrence = { seriesId, frequency: "DAILY" as const, totalRuns: 3, runNumber: 1, timeZone: "Asia/Kolkata", stoppedAt: null, skippedAt: null };

  beforeEach(() => { vi.resetAllMocks(); allowCampaignWorkspace(); });

  it("scopes stopping to scheduled siblings, preserving original send times and allowing a claimed run to finish", async () => {
    const { stopCampaignSchedule } = await import("./campaign.service");
    const { encodeCampaignRecurrence, readCampaignRecurrence } = await import("./campaignRecurrence.service");
    const run2 = encodeCampaignRecurrence({ ...recurrence, runNumber: 2 });
    const run3 = encodeCampaignRecurrence({ ...recurrence, runNumber: 3 });
    mocks.campaignFindFirst.mockResolvedValue({ runEvery: encodeCampaignRecurrence(recurrence) });
    mocks.prismaCampaignFindMany.mockResolvedValue([{ id: "run-2", runEvery: run2 }, { id: "run-3", runEvery: run3 }]);
    mocks.campaignUpdateMany.mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 1 });

    await stopCampaignSchedule(actor);

    expect(mocks.prismaCampaignFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId: actor.tenantId, runEvery: { startsWith: `recurring:v1:${seriesId}:` }, status: "SCHEDULED" },
    }));
    expect(mocks.campaignUpdateMany).toHaveBeenCalledTimes(2);
    const [{ data, where }] = mocks.campaignUpdateMany.mock.calls[1];
    expect(where).toEqual({ id: "run-3", tenantId: actor.tenantId, status: "SCHEDULED", runEvery: run3 });
    expect(data).toEqual({ status: "PAUSED", runEvery: expect.any(String) });
    const stopped = readCampaignRecurrence(data.runEvery);
    expect(stopped).toMatchObject({ runNumber: 3, stoppedAt: expect.any(String) });
    expect(mocks.auditLogCreate).toHaveBeenCalledWith({ data: expect.objectContaining({
      newValues: JSON.stringify({ seriesId, stoppedAt: stopped?.stoppedAt, stoppedRuns: 1 }),
    }) });
  });

  it("requeues pre-claim failures through the scanner without retrying the same worker job", async () => {
    const { scanScheduledCampaigns } = await import("./campaign.service");
    const { encodeCampaignRecurrence } = await import("./campaignRecurrence.service");
    const scheduledFor = new Date(Date.now() - 1);
    mocks.prismaCampaignFindMany
      .mockResolvedValueOnce([{ id: "run-1", scheduledFor, runEvery: encodeCampaignRecurrence(recurrence) }])
      .mockResolvedValueOnce([{ id: "one-time", scheduledFor, runEvery: null }]);

    await scanScheduledCampaigns();

    const recurring = { runEvery: { startsWith: "recurring:v1:" } };
    expect(mocks.prismaCampaignFindMany).toHaveBeenNthCalledWith(1, expect.objectContaining({
      where: expect.objectContaining(recurring),
    }));
    expect(mocks.prismaCampaignFindMany).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: expect.objectContaining({ OR: [{ runEvery: null }, { NOT: recurring }] }),
    }));
    expect(mocks.queueAdd).toHaveBeenNthCalledWith(1, "dispatch",
      { campaignId: "run-1", kind: "scheduled", scheduledFor: scheduledFor.getTime() },
      { jobId: `scheduled-run-1-${scheduledFor.getTime()}`, attempts: 1, removeOnComplete: true, removeOnFail: true },
    );
    expect(mocks.queueAdd).toHaveBeenNthCalledWith(2, "dispatch",
      { campaignId: "one-time", kind: "scheduled", scheduledFor: scheduledFor.getTime() },
      { jobId: `scheduled-one-time-${scheduledFor.getTime()}` },
    );
  });

  it("ignores stale and manual jobs and records an overdue occurrence without starting any provider work", async () => {
    const { dispatchCampaign } = await import("./campaign.service");
    const { encodeCampaignRecurrence, readCampaignRecurrence, RECURRING_CAMPAIGN_GRACE_MS } = await import("./campaignRecurrence.service");
    const due = Date.now() - RECURRING_CAMPAIGN_GRACE_MS - 1;
    const snapshot = { id: "run-1", tenantId: actor.tenantId, status: "SCHEDULED", updatedAt: new Date(due) };
    mocks.campaignFindUnique.mockResolvedValue({ ...snapshot, scheduledFor: new Date(due), runEvery: encodeCampaignRecurrence(recurrence) });

    await dispatchCampaign(snapshot.id, { kind: "manual" });
    await dispatchCampaign(snapshot.id, { kind: "resume" });
    await dispatchCampaign(snapshot.id, { kind: "scheduled", scheduledFor: due - 1 });
    expect(mocks.campaignUpdateMany).not.toHaveBeenCalled();
    await dispatchCampaign(snapshot.id, { kind: "scheduled", scheduledFor: due });

    expect(mocks.campaignUpdateMany).toHaveBeenCalledWith({
      where: snapshot,
      data: { status: "FAILED", runEvery: expect.any(String) },
    });
    const skipped = readCampaignRecurrence(mocks.campaignUpdateMany.mock.calls[0][0].data.runEvery);
    expect(skipped).toMatchObject({ runNumber: 1, skippedAt: expect.any(String), stoppedAt: null });
    expect(mocks.complianceEscalationFindUnique).not.toHaveBeenCalled();
    expect(mocks.canSendNow).not.toHaveBeenCalled();
  });

  it("resolves group membership again for each separate run and claims only its own snapshot", async () => {
    const { dispatchCampaign } = await import("./campaign.service");
    const { encodeCampaignRecurrence } = await import("./campaignRecurrence.service");
    const due = Date.now() - 60_000;
    const first = { id: "run-1", tenantId: actor.tenantId, status: "SCHEDULED", updatedAt: new Date(due) };
    const next = { ...first, id: "run-2" };
    const campaign = {
      scheduledFor: new Date(due), type: "BROADCAST", targetContacts: '{"groupIds":["group-1"]}',
      template: { id: "template-1", status: "APPROVED", bodyText: "hello" },
      tenant: { status: "ACTIVE", wabaPhoneNumber: "mock-sender", wabaAccessToken: "mock-token" },
    };
    mocks.campaignFindUnique
      .mockResolvedValueOnce({ ...campaign, ...first, runEvery: encodeCampaignRecurrence(recurrence) })
      .mockResolvedValueOnce({ ...campaign, ...next, runEvery: encodeCampaignRecurrence({ ...recurrence, runNumber: 2 }) });
    mocks.campaignFindFirst.mockResolvedValue(null);
    mocks.getTenantFeatures.mockResolvedValue({ campaigns: true });
    mocks.complianceEscalationFindUnique.mockResolvedValue(null);
    mocks.campaignComplianceCheck.mockResolvedValue({ decision: { allowed: true } });
    mocks.groupMemberFindMany
      .mockResolvedValueOnce([{ contactId: "contact-1" }])
      .mockResolvedValueOnce([{ contactId: "contact-2" }]);
    mocks.contactFindMany
      .mockResolvedValueOnce([{ id: "contact-1", phoneNumber: "+12025550101" }])
      .mockResolvedValueOnce([{ id: "contact-2", phoneNumber: "+12025550102" }]);
    mocks.messageFindMany.mockResolvedValue([]);
    mocks.campaignUpdateMany.mockResolvedValue({ count: 0 });

    await dispatchCampaign(first.id, { kind: "scheduled", scheduledFor: due });
    await dispatchCampaign(next.id, { kind: "scheduled", scheduledFor: due });

    expect(mocks.contactFindMany.mock.calls.map(([query]) => query.where.id.in)).toEqual([["contact-1"], ["contact-2"]]);
    expect(mocks.messageFindMany.mock.calls.map(([query]) => query.where.campaignId)).toEqual([first.id, next.id]);
    expect(mocks.campaignUpdateMany.mock.calls.map(([query]) => query.where)).toEqual([first, next]);
    expect(mocks.canSendNow).not.toHaveBeenCalled();
  });
});

describe("stopping a scheduled campaign", () => {
  const actor = { campaignId: "campaign-1", tenantId: "workspace-a", userId: "owner-a", ipAddress: "127.0.0.1", userAgent: "test" };

  beforeEach(() => { vi.resetAllMocks(); allowCampaignWorkspace(); });

  it("pauses only a still-scheduled campaign and audits the change", async () => {
    const { stopCampaignSchedule } = await import("./campaign.service");
    mocks.campaignFindFirst.mockResolvedValueOnce({ runEvery: null });
    mocks.campaignUpdateMany.mockResolvedValueOnce({ count: 1 });

    await stopCampaignSchedule(actor);

    expect(mocks.campaignUpdateMany).toHaveBeenCalledWith({
      where: { id: actor.campaignId, tenantId: actor.tenantId, status: "SCHEDULED" },
      data: { status: "PAUSED", scheduledFor: null },
    });
    expect(mocks.auditLogCreate).toHaveBeenCalledWith({ data: expect.objectContaining({
      tenantId: actor.tenantId, userId: actor.userId, action: "UPDATE", resource: "Campaign", resourceId: actor.campaignId,
    }) });
  });

  it.each([["already started", { runEvery: null }, 409], ["another tenant", null, 404]])(
    "refuses a stop when the campaign is %s",
    async (_reason, current, statusCode) => {
      const { stopCampaignSchedule } = await import("./campaign.service");
      mocks.campaignUpdateMany.mockResolvedValueOnce({ count: 0 });
      mocks.campaignFindFirst.mockResolvedValueOnce(current);

      await expect(stopCampaignSchedule(actor)).rejects.toMatchObject({ statusCode });
      expect(mocks.campaignFindFirst).toHaveBeenCalledWith({ where: { id: actor.campaignId, tenantId: actor.tenantId }, select: { runEvery: true } });
      expect(mocks.auditLogCreate).not.toHaveBeenCalled();
    },
  );

  it("drops both a stale scheduled job and an old unmarked dispatch after a stop", async () => {
    const { dispatchCampaign } = await import("./campaign.service");
    mocks.campaignFindUnique.mockResolvedValue({ id: actor.campaignId, tenantId: actor.tenantId, status: "PAUSED", scheduledFor: null });

    await dispatchCampaign(actor.campaignId, { kind: "scheduled", scheduledFor: Date.now() - 1 });
    await dispatchCampaign(actor.campaignId);

    expect(mocks.complianceEscalationFindUnique).not.toHaveBeenCalled();
    expect(mocks.campaignUpdateMany).not.toHaveBeenCalled();
  });

  it("ignores scheduled jobs for an old timestamp or a future time", async () => {
    const { dispatchCampaign } = await import("./campaign.service");
    const nextTime = Date.now() + 60_000;
    mocks.campaignFindUnique.mockResolvedValue({ id: actor.campaignId, tenantId: actor.tenantId, status: "SCHEDULED", scheduledFor: new Date(nextTime) });

    await dispatchCampaign(actor.campaignId, { kind: "scheduled", scheduledFor: nextTime - 90_000 });
    await dispatchCampaign(actor.campaignId, { kind: "scheduled", scheduledFor: nextTime });

    expect(mocks.complianceEscalationFindUnique).not.toHaveBeenCalled();
    expect(mocks.campaignUpdateMany).not.toHaveBeenCalled();
  });

  it("does not start sending if a stop wins the claim during dispatch preflight", async () => {
    const { dispatchCampaign } = await import("./campaign.service");
    const due = Date.now() - 30_000;
    const snapshot = { id: actor.campaignId, tenantId: actor.tenantId, status: "SCHEDULED", updatedAt: new Date(due) };
    mocks.campaignFindUnique.mockResolvedValue({
      ...snapshot, scheduledFor: new Date(due), type: "BROADCAST", targetContacts: "{}",
      template: { id: "template-1", status: "APPROVED", bodyText: "hello" },
      tenant: { wabaPhoneNumber: "mock-sender", wabaAccessToken: "mock-token" },
    });
    mocks.complianceEscalationFindUnique.mockResolvedValue(null);
    mocks.campaignComplianceCheck.mockResolvedValue({ decision: { allowed: true } });
    mocks.contactFindMany.mockResolvedValue([{ id: "contact-1", phoneNumber: "+12025550101" }]);
    mocks.messageFindMany.mockResolvedValue([]);
    mocks.campaignUpdateMany.mockResolvedValueOnce({ count: 0 });

    await dispatchCampaign(actor.campaignId, { kind: "scheduled", scheduledFor: due });

    expect(mocks.campaignUpdateMany).toHaveBeenCalledWith({ where: snapshot, data: expect.objectContaining({ status: "RUNNING" }) });
    expect(mocks.canSendNow).not.toHaveBeenCalled();
    expect(mocks.campaignUpdate).not.toHaveBeenCalled();
  });

  it("allows the operator to explicitly resume a paused campaign", async () => {
    const { dispatchCampaign } = await import("./campaign.service");
    const snapshot = { id: actor.campaignId, tenantId: actor.tenantId, status: "PAUSED", updatedAt: new Date() };
    mocks.campaignFindUnique.mockResolvedValue({ ...snapshot, scheduledFor: null });
    mocks.complianceEscalationFindUnique.mockResolvedValue({ stage: "BLOCK", reason: "test signal" });

    await dispatchCampaign(actor.campaignId, { kind: "resume" });

    expect(mocks.complianceEscalationFindUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: actor.tenantId } }));
    expect(mocks.campaignUpdateMany).toHaveBeenCalledWith({ where: snapshot, data: { status: "FAILED" } });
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

describe("campaign recipient eligibility at send", () => {
  const changed = { id: "opted-out-during-preflight", phoneNumber: "+15550001111" };
  const eligible = { id: "still-eligible", phoneNumber: "+15550002222" };
  const campaign = {
    id: "campaign-1",
    tenantId: "tenant-1",
    type: "BROADCAST",
    status: "DRAFT",
    updatedAt: new Date(),
    templateId: "template-1",
    template: { id: "template-1", status: "APPROVED", name: "greeting", bodyText: "Hello" },
    tenant: { wabaPhoneNumber: "phone-1", wabaAccessToken: "fixture-token" },
    targetContacts: JSON.stringify({ contactIds: [changed.id, eligible.id] }),
    retryCount: 0,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.campaignFindUnique.mockResolvedValue(campaign);
    mocks.complianceEscalationFindUnique.mockResolvedValue(null);
    mocks.campaignComplianceCheck.mockResolvedValue({ decision: { allowed: true } });
    mocks.contactFindMany.mockResolvedValue([changed, eligible]);
    mocks.messageFindMany.mockResolvedValue([]);
    mocks.campaignUpdateMany.mockResolvedValue({ count: 1 });
    mocks.canSendNow.mockResolvedValue({ allowed: true });
    mocks.sendTemplate.mockResolvedValue("wamid.fixture");
    mocks.conversationFindFirst.mockResolvedValue({ id: "thread" });
    mocks.conversationUpdate.mockResolvedValue({ id: "thread" });
    let recheckReady = false;
    mocks.canAfford.mockImplementation(async () => {
      // The contact can opt out while the worker is waiting for billing.
      recheckReady = true;
    });
    mocks.contactFindFirst.mockImplementation(async ({ where }) => {
      expect(recheckReady).toBe(true);
      recheckReady = false;
      return where.id === changed.id ? null : { id: eligible.id };
    });
  });

  function verifySendBoundary() {
    expect(mocks.contactFindFirst.mock.calls.map(([query]) => query)).toEqual(
      [changed, eligible].map((contact) => ({
        where: { ...contact, tenantId: campaign.tenantId, optedOut: false, whatsappReachable: true, channel: "WHATSAPP", whatsappBlockedAt: null },
        select: { id: true },
      })),
    );
    expect(mocks.sendTemplate).toHaveBeenCalledTimes(1);
    expect(mocks.sendTemplate).toHaveBeenCalledWith(expect.objectContaining({ to: eligible.phoneNumber.slice(1) }));
    expect(mocks.recordSend).toHaveBeenCalledTimes(1);
    expect(mocks.debit).toHaveBeenCalledTimes(1);
    expect(mocks.messageCreate).toHaveBeenCalledTimes(1);
    expect(mocks.messageCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "SENT" }) }));
  }

  it.each([
    { category: "MARKETING", received: 2, sent: 0 },
    { category: "MARKETING", received: 1, sent: 1 },
    { category: "UTILITY", received: 9, sent: 1 },
  ])("applies the weekly marketing limit: $category after $received", async ({ category, received, sent }) => {
    mocks.campaignFindUnique.mockResolvedValue({ ...campaign, template: { ...campaign.template, category }, tenant: { ...campaign.tenant, marketingWeeklyLimit: 2 } });
    mocks.messageCount.mockResolvedValue(received);
    const { dispatchCampaign } = await import("./campaign.service");
    await dispatchCampaign(campaign.id);
    expect(mocks.sendTemplate).toHaveBeenCalledTimes(sent);
    if (category === "MARKETING") {
      expect(mocks.messageCount.mock.calls[0][0].where.conversation).toEqual({ tenantId: campaign.tenantId, contactId: eligible.id });
    } else expect(mocks.messageCount).not.toHaveBeenCalled();
    if (!sent) expect(mocks.campaignSkipCreateMany.mock.calls.flatMap(([query]) => query.data)).toContainEqual(expect.objectContaining({ contactId: eligible.id, reason: "marketing_limit" }));
  });

  it("skips a recipient who opted out after audience selection without creating a failed attempt", async () => {
    const { dispatchCampaign } = await import("./campaign.service");
    await dispatchCampaign(campaign.id);

    verifySendBoundary();
    expect(mocks.campaignUpdate).toHaveBeenLastCalledWith({
      where: { id: campaign.id },
      data: expect.objectContaining({ status: "COMPLETED", sentCount: 1, failedCount: 0, nextRetryAt: null }),
    });
  });

  it("checks the rendered personalized message before sending and on retry", async () => {
    const { dispatchCampaign, retryCampaign } = await import("./campaign.service");
    const personal = {
      ...campaign,
      template: { ...campaign.template, bodyText: "Hello {{1}}" },
      targetContacts: JSON.stringify({ contactIds: [changed.id, eligible.id], bodyParams: ["friend"], recipientParams: {
        [changed.phoneNumber.slice(1)]: ["blocked text"], [eligible.phoneNumber.slice(1)]: ["Asha"],
      } }),
    };
    mocks.campaignFindUnique.mockResolvedValue({ ...personal, nextRetryAt: new Date() });
    mocks.contactFindFirst.mockImplementation(async ({ where }) => ({ id: where.id }));
    mocks.campaignComplianceCheck.mockImplementation(async ({ content }) => ({ decision: { allowed: content !== "Hello blocked text" } }));
    await dispatchCampaign(campaign.id);
    mocks.messageFindMany.mockResolvedValue([changed, eligible].map(({ id }) => ({ status: "FAILED", metaMessageId: null, conversation: { contactId: id } })));
    await retryCampaign(campaign.id);
    expect(mocks.campaignComplianceCheck).toHaveBeenCalledWith(expect.objectContaining({ content: "Hello blocked text", useAi: false }));
    expect(mocks.campaignSkipCreateMany).toHaveBeenCalledWith(expect.objectContaining({ data: [expect.objectContaining({ contactId: changed.id, reason: "personalized_compliance" })] }));
    expect(mocks.sendTemplate).toHaveBeenCalledTimes(2);
    expect(mocks.sendTemplate.mock.calls.every(([send]) => send.to === eligible.phoneNumber.slice(1))).toBe(true);
  });

  it("does the same fresh check for the automatic retry", async () => {
    const { retryCampaign } = await import("./campaign.service");
    mocks.campaignFindUnique.mockResolvedValue({ ...campaign, nextRetryAt: new Date() });
    mocks.complianceEscalationFindUnique.mockResolvedValue({ stage: "THROTTLE", reason: "test signal" });
    mocks.messageFindMany.mockResolvedValue([changed, eligible].map(({ id }) => ({
      status: "FAILED", metaMessageId: null, conversation: { contactId: id },
    })));

    await retryCampaign(campaign.id);

    verifySendBoundary();
    expect(mocks.campaignUpdate).toHaveBeenLastCalledWith({
      where: { id: campaign.id },
      data: { sentCount: { increment: 1 }, failedCount: { decrement: 1 } },
    });
  });

  it("dispatches and retries customer reviews with the verified Meta sender and no wallet access", async () => {
    const { dispatchCampaign, retryCampaign } = await import("./campaign.service");
    const review = {
      ...campaign, type: "REVIEW_REQUEST", description: "[review-request]{}",
      nextRetryAt: new Date(),
    };
    const sender = { phoneNumberId: "verified-review-number", accessToken: "meta-fixture-token" };
    mocks.campaignFindUnique.mockResolvedValue(review);
    mocks.resolveReviewCampaignSender.mockResolvedValue(sender);
    mocks.contactFindFirst.mockImplementation(async ({ where }) => where.id === eligible.id ? { id: eligible.id } : null);

    await dispatchCampaign(review.id);
    mocks.messageFindMany.mockResolvedValue([{ status: "FAILED", metaMessageId: null, conversation: { contactId: eligible.id } }]);
    await retryCampaign(review.id);

    expect(mocks.resolveReviewCampaignSender).toHaveBeenCalledTimes(2);
    expect(mocks.sendTemplate).toHaveBeenCalledTimes(2);
    expect(mocks.sendTemplate).toHaveBeenCalledWith(expect.objectContaining({
      ...sender, tenantId: review.tenantId, metaBillingDirect: true, deliveryFee: undefined,
    }));
    expect(mocks.canAfford).not.toHaveBeenCalled();
    expect(mocks.debit).not.toHaveBeenCalled();
    expect(mocks.messageCreate).toHaveBeenCalledTimes(2);
  });

  it("sends the saved location with the exact same header on initial send and retry", async () => {
    const { dispatchCampaign, retryCampaign } = await import("./campaign.service");
    const headerLocation = { latitude: 19.076, longitude: 72.8777, name: "Main store", address: "Mumbai" };
    const locationCampaign = {
      ...campaign, template: { ...campaign.template, headerType: "LOCATION" },
      targetContacts: JSON.stringify({ contactIds: [changed.id, eligible.id], headerLocation }), nextRetryAt: new Date(),
    };
    mocks.campaignFindUnique.mockResolvedValue(locationCampaign);
    await dispatchCampaign(campaign.id);
    mocks.messageFindMany.mockResolvedValue([changed, eligible].map(({ id }) => ({ status: "FAILED", metaMessageId: null, conversation: { contactId: id } })));
    await retryCampaign(campaign.id);
    expect(mocks.sendTemplate).toHaveBeenCalledTimes(2);
    for (const [args] of mocks.sendTemplate.mock.calls) {
      expect(args.extraComponents).toEqual([{ type: "header", parameters: [{ type: "location", location: { ...headerLocation, latitude: "19.076", longitude: "72.8777" } }] }]);
    }
  });

  it("requires exact native GIF sender proof before both dispatch and retry", async () => {
    const { dispatchCampaign, retryCampaign } = await import("./campaign.service");
    const headerMediaUrl = "https://example.test/campaign.mp4";
    const gifCampaign = {
      ...campaign, template: { ...campaign.template, headerType: "GIF", category: "MARKETING" },
      targetContacts: JSON.stringify({ contactIds: [changed.id, eligible.id], headerMediaUrl }), nextRetryAt: new Date(),
    };
    mocks.campaignFindUnique.mockResolvedValue(gifCampaign);
    mocks.getNativeGifSender.mockResolvedValue(null);
    await dispatchCampaign(campaign.id);
    await retryCampaign(campaign.id);
    expect(mocks.sendTemplate).not.toHaveBeenCalled();
    expect(mocks.getNativeGifSender).toHaveBeenNthCalledWith(1, campaign.tenantId, { phoneNumberId: "phone-1", accessToken: "fixture-token" });
    expect(mocks.getNativeGifSender).toHaveBeenNthCalledWith(2, campaign.tenantId, { phoneNumberId: "phone-1", accessToken: "fixture-token" });
    const proof = { phoneNumberId: "phone-1", accessToken: "fixture-token" };
    mocks.getNativeGifSender.mockResolvedValue(proof);
    await dispatchCampaign(campaign.id);
    expect(mocks.sendTemplate).toHaveBeenCalledWith(expect.objectContaining({
      marketingMessages: proof,
      extraComponents: [{ type: "header", parameters: [{ type: "gif", gif: { link: headerMediaUrl } }] }],
    }));
  });

  it.each([0, 4, 6, 12, 24, 48])("persists the retry time using the configured %s hour delay", async (retryAfterHours) => {
    const { dispatchCampaign } = await import("./campaign.service");
    mocks.campaignFindUnique.mockResolvedValue({
      ...campaign,
      targetContacts: JSON.stringify({ contactIds: [changed.id, eligible.id], retryAfterHours }),
    });
    mocks.sendTemplate.mockRejectedValueOnce(new Error("provider fixture failure"));
    const before = Date.now();
    await dispatchCampaign(campaign.id);
    const result = mocks.campaignUpdate.mock.calls.at(-1)?.[0].data;
    expect(result.failedCount).toBe(1);
    if (retryAfterHours === 0) {
      expect(result.nextRetryAt).toBeNull();
    } else {
      expect(result.nextRetryAt.getTime() - before).toBeGreaterThanOrEqual(retryAfterHours * 3_600_000);
      expect(result.nextRetryAt.getTime()).toBeLessThanOrEqual(Date.now() + retryAfterHours * 3_600_000);
    }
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
    expect(result).toEqual([{ id: "c1", phoneNumber: "+15550001111", withheld: false }]);
  });

  it("retries messages Meta withheld only after a day, and never after a delivery", async () => {
    const at = (hours: number) => new Date(Date.now() - hours * 3_600_000);
    const withheld = { status: "FAILED", failureReason: "Meta 131049: not delivered" };
    mocks.messageFindMany.mockResolvedValue([
      { ...withheld, metaMessageId: "w1", createdAt: at(25), conversation: { contactId: "ready" } },
      { ...withheld, metaMessageId: "w2", createdAt: at(50), conversation: { contactId: "recent" } },
      { ...withheld, metaMessageId: "w3", createdAt: at(2), conversation: { contactId: "recent" } },
      { ...withheld, metaMessageId: "w4", createdAt: at(50), conversation: { contactId: "delivered" } },
      { status: "DELIVERED", metaMessageId: "w5", createdAt: at(1), conversation: { contactId: "delivered" } },
      { status: "FAILED", metaMessageId: null, createdAt: at(50), conversation: { contactId: "local" } },
    ]);
    mocks.contactFindMany.mockResolvedValue([{ id: "ready", phoneNumber: "+15550001111" }]);
    const { findFailedRecipients } = await import("./campaign.service");
    const result = await findFailedRecipients("t1", "camp1", { local: false });
    expect(mocks.contactFindMany.mock.calls[0][0].where.id).toEqual({ in: ["ready"] });
    expect(result).toEqual([{ id: "ready", phoneNumber: "+15550001111", withheld: true }]);
  });

  it.each([
    { name: "plans one", change: {}, planned: true },
    { name: "keeps a planned pass", change: { nextRetryAt: new Date() }, planned: false },
    { name: "stops after three", change: { retryCount: 3 }, planned: false },
    { name: "respects retry off", change: { targetContacts: JSON.stringify({ contactIds: ["c"], retryAfterHours: 0 }) }, planned: false },
    { name: "waits for the broadcast to finish", change: { status: "RUNNING" }, planned: false },
  ])("withheld retry: $name", async ({ change, planned }) => {
    mocks.campaignFindUnique.mockResolvedValue({ tenantId: "t1", type: "BROADCAST", status: "COMPLETED", runEvery: null, retryCount: 0, nextRetryAt: null, targetContacts: JSON.stringify({ contactIds: ["c"], retryAfterHours: 4 }), ...change });
    mocks.messageFindFirst.mockResolvedValue({ createdAt: new Date() });
    const { scheduleLimitRetry } = await import("./campaign.service");
    await scheduleLimitRetry("camp1");
    expect(mocks.campaignUpdateMany).toHaveBeenCalledTimes(planned ? 1 : 0);
    if (planned) expect(mocks.campaignUpdateMany.mock.calls[0][0].data.nextRetryAt.getTime()).toBeGreaterThan(Date.now() + 24 * 3_600_000);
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

describe("campaign dispatch workspace authorization", () => {
  const marker = new Date("2026-08-12T14:00:00.000Z");
  const snapshot = { id: "guarded-campaign", tenantId: "workspace-a", status: "DRAFT", updatedAt: new Date("2026-08-12T12:00:00.000Z") };
  const contacts = [{ id: "first", phoneNumber: "+15550001111" }, { id: "second", phoneNumber: "+15550002222" }];
  const campaign = {
    ...snapshot, type: "BROADCAST", retryCount: 0,
    template: { id: "template-1", status: "APPROVED", name: "greeting", bodyText: "Hello" },
    tenant: { status: "ACTIVE", wabaPhoneNumber: "phone-1", wabaAccessToken: "fixture-token" },
    targetContacts: JSON.stringify({ contactIds: contacts.map(({ id }) => id) }),
  };

  beforeEach(() => {
    vi.resetAllMocks();
    allowCampaignWorkspace();
    mocks.campaignFindUnique.mockResolvedValue(campaign);
    mocks.complianceEscalationFindUnique.mockResolvedValue(null);
    mocks.campaignComplianceCheck.mockResolvedValue({ decision: { allowed: true } });
    mocks.contactFindMany.mockResolvedValue(contacts);
    mocks.contactFindFirst.mockResolvedValue({ id: "eligible" });
    mocks.messageFindMany.mockResolvedValue([]);
    mocks.campaignUpdateMany.mockResolvedValue({ count: 1 });
    mocks.canSendNow.mockResolvedValue({ allowed: true });
    mocks.sendTemplate.mockResolvedValue("wamid.fixture");
    mocks.conversationFindFirst.mockResolvedValue({ id: "thread" });
    mocks.conversationUpdate.mockResolvedValue({ id: "thread" });
  });

  function revoke(reason: string) {
    if (reason === "campaign access removed") mocks.getTenantFeatures.mockResolvedValue({ campaigns: false });
    else mocks.tenantFindFirst.mockResolvedValue(null);
  }

  it.each(["workspace suspended", "partner suspended", "campaign access removed"])("blocks one-time dispatch when %s", async (reason) => {
    revoke(reason);
    const { dispatchCampaign } = await import("./campaign.service");
    await dispatchCampaign(campaign.id);
    expect(mocks.sendTemplate).not.toHaveBeenCalled();
    expect(mocks.contactFindMany).not.toHaveBeenCalled();
    expect(mocks.campaignUpdateMany).toHaveBeenCalledExactlyOnceWith({ where: snapshot, data: { status: "FAILED" } });
  });

  it("checks the tenant and its partner before sending an ordinary approved campaign", async () => {
    const { dispatchCampaign } = await import("./campaign.service");
    await dispatchCampaign(campaign.id);
    expect(mocks.tenantFindFirst).toHaveBeenCalledWith({
      where: { id: snapshot.tenantId, status: "ACTIVE", OR: [{ parentTenantId: null }, { parentTenant: { status: "ACTIVE" } }] },
      select: { id: true },
    });
    expect(mocks.sendTemplate).toHaveBeenCalledTimes(2);
  });

  it.each(["workspace suspended", "partner suspended", "campaign access removed"])("clears the exact retry marker without consuming its claim when %s", async (reason) => {
    mocks.campaignFindUnique.mockResolvedValue({ ...campaign, status: "COMPLETED", nextRetryAt: marker });
    revoke(reason);
    const { retryCampaign } = await import("./campaign.service");
    await retryCampaign(campaign.id);
    expect(mocks.campaignUpdateMany).toHaveBeenCalledExactlyOnceWith({
      where: { id: campaign.id, tenantId: campaign.tenantId, retryCount: 0, nextRetryAt: marker },
      data: { nextRetryAt: null },
    });
    expect(mocks.messageFindMany).not.toHaveBeenCalled();
    expect(mocks.sendTemplate).not.toHaveBeenCalled();
  });

  it("pauses after a billing wait revokes access without inventing a failed recipient", async () => {
    mocks.canAfford.mockImplementation(async () => revoke("workspace suspended"));
    const { dispatchCampaign } = await import("./campaign.service");
    await dispatchCampaign(campaign.id);
    expect(mocks.sendTemplate).not.toHaveBeenCalled();
    expect(mocks.messageCreate).not.toHaveBeenCalled();
    expect(mocks.campaignUpdate).toHaveBeenCalledWith({ where: { id: campaign.id }, data: expect.objectContaining({
      status: "PAUSED", sentCount: 0, failedCount: 0, nextRetryAt: null,
    }) });
  });

  it("keeps the first accepted send and pauses before the next recipient loses campaign access", async () => {
    let waits = 0;
    mocks.canAfford.mockImplementation(async () => { if (++waits === 2) revoke("campaign access removed"); });
    const { dispatchCampaign } = await import("./campaign.service");
    await dispatchCampaign(campaign.id);
    expect(mocks.sendTemplate).toHaveBeenCalledTimes(1);
    expect(mocks.messageCreate).toHaveBeenCalledTimes(1);
    expect(mocks.campaignUpdate).toHaveBeenCalledWith({ where: { id: campaign.id }, data: expect.objectContaining({
      status: "PAUSED", sentCount: 1, failedCount: 0, nextRetryAt: null,
    }) });
  });

  it("stops a claimed retry when access is revoked during its billing wait", async () => {
    mocks.campaignFindUnique.mockResolvedValue({ ...campaign, status: "COMPLETED", nextRetryAt: marker });
    mocks.messageFindMany.mockResolvedValue(contacts.map(({ id }) => ({ status: "FAILED", metaMessageId: null, conversation: { contactId: id } })));
    mocks.canAfford.mockImplementation(async () => revoke("campaign access removed"));
    const { retryCampaign } = await import("./campaign.service");
    await retryCampaign(campaign.id);
    expect(mocks.campaignUpdateMany).toHaveBeenCalledExactlyOnceWith({
      where: { id: campaign.id, retryCount: 0, nextRetryAt: marker },
      data: { retryCount: { increment: 1 }, nextRetryAt: null },
    });
    expect(mocks.sendTemplate).not.toHaveBeenCalled();
    expect(mocks.messageCreate).not.toHaveBeenCalled();
    expect(mocks.campaignUpdate).toHaveBeenCalledWith({ where: { id: campaign.id }, data: { sentCount: { increment: 0 }, failedCount: undefined } });
  });

  it("also rechecks access after a personalized compliance check", async () => {
    mocks.campaignFindUnique.mockResolvedValue({ ...campaign,
      template: { ...campaign.template, bodyText: "Hello {{1}}" },
      targetContacts: JSON.stringify({ contactIds: contacts.map(({ id }) => id), bodyParams: ["Customer"], recipientParams: {
        [contacts[0].phoneNumber.slice(1)]: ["First"], [contacts[1].phoneNumber.slice(1)]: ["Second"],
      } }),
    });
    mocks.campaignComplianceCheck.mockImplementation(async ({ useAi }) => {
      if (useAi === false) revoke("campaign access removed");
      return { decision: { allowed: true } };
    });
    const { dispatchCampaign } = await import("./campaign.service");
    await dispatchCampaign(campaign.id);
    expect(mocks.sendTemplate).not.toHaveBeenCalled();
    expect(mocks.campaignUpdate).toHaveBeenCalledWith({ where: { id: campaign.id }, data: expect.objectContaining({ status: "PAUSED", sentCount: 0, failedCount: 0 }) });
  });
});

describe("campaign send compliance escalation gate", () => {
  const snapshot = { id: "camp1", tenantId: "t1", status: "SCHEDULED", updatedAt: new Date("2026-08-12T12:00:00.000Z") };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each(["BLOCK", "SUSPEND"] as const)(
    "refuses dispatch and marks the campaign FAILED when stage is %s",
    async (stage) => {
      mocks.campaignFindUnique.mockResolvedValue({
        ...snapshot,
        template: { bodyText: "hello" },
        tenant: { wabaPhoneNumber: "+1555", wabaAccessToken: "enc-token" },
      });
      mocks.complianceEscalationFindUnique.mockResolvedValue({
        stage,
        reason: "test signal",
      });

      const { dispatchCampaign } = await import("./campaign.service");
      await dispatchCampaign("camp1");

      expect(mocks.campaignUpdateMany).toHaveBeenCalledWith({
        where: snapshot,
        data: { status: "FAILED" },
      });
      // The gate must short-circuit before any WABA/template/throttle work.
      expect(mocks.campaignUpdateMany).toHaveBeenCalledTimes(1);
    },
  );

  it.each(["BLOCK", "SUSPEND"] as const)(
    "clears the exact retry schedule without sending when stage changes to %s",
    async (stage) => {
      const nextRetryAt = new Date("2026-08-12T14:00:00.000Z");
      mocks.campaignFindUnique.mockResolvedValue({
        ...snapshot, status: "COMPLETED", nextRetryAt, retryCount: 0, targetContacts: "{}",
      });
      mocks.complianceEscalationFindUnique.mockResolvedValue({ stage, reason: "test signal" });
      mocks.campaignUpdateMany.mockResolvedValue({ count: 1 });

      const { retryCampaign } = await import("./campaign.service");
      await retryCampaign(snapshot.id);

      expect(mocks.campaignUpdateMany).toHaveBeenCalledExactlyOnceWith({
        where: { id: snapshot.id, tenantId: snapshot.tenantId, retryCount: 0, nextRetryAt },
        data: { nextRetryAt: null },
      });
      expect(mocks.messageFindMany).not.toHaveBeenCalled();
      expect(mocks.canSendNow).not.toHaveBeenCalled();
      expect(mocks.sendTemplate).not.toHaveBeenCalled();
    },
  );

  it("does not block dispatch when stage is THROTTLE or NONE (only BLOCK/SUSPEND gate)", async () => {
    mocks.campaignFindUnique.mockResolvedValue({
      ...snapshot,
      template: { status: "APPROVED", bodyText: "hello" },
      targetContacts: "{}",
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

    expect(mocks.campaignUpdateMany).toHaveBeenCalledWith({
      where: snapshot,
      data: { status: "FAILED" },
    });
  });
});

describe("skipped recipients (ADR-086)", () => {
  it("names why a contact is skipped", async () => {
    const { skipReason, isEligibleRecipient } = await import("./campaign.service");
    expect(skipReason({ optedOut: true, whatsappReachable: true, channel: "WHATSAPP" })).toBe("opted_out");
    expect(skipReason({ optedOut: false, whatsappReachable: true, channel: "INSTAGRAM" })).toBe("not_whatsapp_contact");
    expect(skipReason({ optedOut: false, whatsappReachable: false, channel: "WHATSAPP" })).toBe("not_on_whatsapp");
    expect(isEligibleRecipient({ optedOut: false, whatsappReachable: true, channel: "WHATSAPP" })).toBe(true);
    expect(isEligibleRecipient({ optedOut: null, whatsappReachable: null, channel: null })).toBe(true);
    expect(isEligibleRecipient({ optedOut: true })).toBe(false);
  });

  it("lists each repeated upload number once", async () => {
    const { duplicateNumbers } = await import("./campaign.service");
    expect(duplicateNumbers(["+911", " +911", "+912", "+913", "+912", "+912", ""])).toEqual(["+911", "+912"]);
  });
});
