import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { ApiError, UserRole } from "@nexaflow/shared";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import router from "./campaigns.routes";

const mocks = vi.hoisted(() => ({
  templateFind: vi.fn(), createRecurring: vi.fn(), enforceCompliance: vi.fn(),
  campaignFind: vi.fn(), messageFind: vi.fn(), templateList: vi.fn(), createCampaign: vi.fn(),
  messageGroupBy: vi.fn(), queryRaw: vi.fn(),
  assertQuota: vi.fn(), createExperiment: vi.fn(), resolveRetarget: vi.fn(), resolveAudience: vi.fn(),
  contactCount: vi.fn(), contactFind: vi.fn(),
  canUseNativeGifTemplates: vi.fn(),
}));
vi.mock("@nexaflow/shared", async (importOriginal) => {
  const shared = await importOriginal<typeof import("@nexaflow/shared")>();
  return {
    ...shared,
    RolePermissions: { ...shared.RolePermissions, DRAFT_AUTHOR: [shared.Permissions.CAMPAIGN_CREATE] },
  };
});
vi.mock("@nexaflow/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@nexaflow/db")>(),
  prisma: {
    whatsAppTemplate: { findFirst: mocks.templateFind, findMany: mocks.templateList },
    campaign: { findFirst: mocks.campaignFind, create: mocks.createCampaign },
    message: { findMany: mocks.messageFind, groupBy: mocks.messageGroupBy },
    contact: { count: mocks.contactCount, findMany: mocks.contactFind },
    $queryRaw: mocks.queryRaw,
  },
}));
vi.mock("../services/quota.service", () => ({ assertCampaignQuota: mocks.assertQuota }));
vi.mock("../services/whatsapp/metaMarketingMessages", async (importOriginal) => ({
  ...await importOriginal<typeof import("../services/whatsapp/metaMarketingMessages")>(),
  canUseNativeGifTemplates: mocks.canUseNativeGifTemplates,
}));
vi.mock("../services/audit.service", async (importOriginal) => ({
  ...await importOriginal<typeof import("../services/audit.service")>(),
  logAudit: async () => undefined,
}));
vi.mock("../services/campaignExperiment.service", async (importOriginal) => ({
  ...await importOriginal<typeof import("../services/campaignExperiment.service")>(),
  createCampaignExperiment: mocks.createExperiment,
}));
vi.mock("../services/campaignRetarget.service", async (importOriginal) => ({
  ...await importOriginal<typeof import("../services/campaignRetarget.service")>(),
  resolveRetargetAudience: mocks.resolveRetarget,
}));
vi.mock("../services/campaign.service", async (importOriginal) => ({
  ...await importOriginal<typeof import("../services/campaign.service")>(),
  resolveAudience: mocks.resolveAudience,
}));
vi.mock("../middleware/auth", () => ({
  requireAuth: (_req: Request, _res: Response, next: NextFunction) => next(),
  requireTenantScope: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/features.service", () => ({
  requireFeature: () => (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/compliance.service", async (importOriginal) => ({
  ...await importOriginal<typeof import("../services/compliance.service")>(),
  enforceCompliance: mocks.enforceCompliance,
}));
vi.mock("../services/campaignRecurrence.service", async (importOriginal) => ({
  ...await importOriginal<typeof import("../services/campaignRecurrence.service")>(),
  createRecurringCampaign: mocks.createRecurring,
}));

let server: Server;
let url: string;
const ownerHeaders = { "x-test-role": UserRole.BUSINESS_ADMIN, "content-type": "application/json" };
const templateId = "c" + "a".repeat(24);
const groupId = "c" + "b".repeat(24);
const config = { frequency: "DAILY", totalRuns: 2, timeZone: "Asia/Kolkata" };

beforeAll(async () => {
  const app = express();
  app.use(express.json(), (req, _res, next) => {
    const userRole = req.get("x-test-role");
    if (userRole) Object.assign(req, { tenantId: "tenant-a", userId: "owner-a", userRole });
    next();
  });
  app.use("/api/v1/campaigns", router);
  app.use((error: ApiError | ZodError, _req: Request, res: Response, _next: NextFunction) => {
    res.status(error instanceof ZodError ? 400 : error.statusCode ?? 500).json({ error: error.message });
  });
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Campaign HTTP fixture did not start.");
  url = `http://127.0.0.1:${address.port}/api/v1/campaigns`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

function create(scheduledFor: string, headers = ownerHeaders, audience: object = { groupIds: [groupId] }) {
  return fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify({ name: "Weekly briefing", templateId, audience, scheduledFor, recurrence: config }),
  });
}

describe("recurring campaign opt-in", () => {
  it("keeps a filter-only audience and rejects an empty filter", async () => {
    vi.stubEnv("CAMPAIGN_RECURRENCE_ENABLED", "true");
    mocks.templateFind.mockResolvedValue({ id: templateId, status: "APPROVED", bodyText: "Hello" });
    mocks.enforceCompliance.mockResolvedValue({ verdict: "PASS", mode: "AUTOPILOT" });
    mocks.createRecurring.mockResolvedValue({ id: "first", status: "SCHEDULED", runEvery: null });
    const date = new Date(Date.now() + 60_000).toISOString();
    expect((await create(date, ownerHeaders, { filterSpec: {} })).status).toBe(400);
    expect((await create(date, ownerHeaders, { filterSpec: { tagsAny: ["repeat customer"] } })).status).toBe(201);
    expect(mocks.createRecurring).toHaveBeenCalledWith(expect.objectContaining({ targetContacts: '{"filterSpec":{"tagsAny":["repeat customer"]}}' }), expect.any(Array), config, expect.any(Object));
  });
  it("defaults off and rejects a direct create when the feature is disabled", async () => {
    vi.stubEnv("CAMPAIGN_RECURRENCE_ENABLED", "");
    const capabilities = await fetch(`${url}/capabilities`, { headers: ownerHeaders });
    expect(capabilities.headers.get("Cache-Control")).toBe("no-store");
    expect(await capabilities.json()).toEqual({ success: true, data: { recurrenceEnabled: false, messagingLimitTier: null, dailyLimit: null } });
    expect((await create(new Date(Date.now() + 60_000).toISOString())).status).toBe(403);
    expect(mocks.templateFind).not.toHaveBeenCalled();
    expect(mocks.createRecurring).not.toHaveBeenCalled();
  });

  it("denies the capability and create to agents even when enabled", async () => {
    vi.stubEnv("CAMPAIGN_RECURRENCE_ENABLED", "true");
    const headers = { ...ownerHeaders, "x-test-role": UserRole.AGENT };
    expect((await fetch(`${url}/capabilities`, { headers })).status).toBe(403);
    expect((await create(new Date(Date.now() + 60_000).toISOString(), headers)).status).toBe(403);
    expect(mocks.createRecurring).not.toHaveBeenCalled();
  });

  it("passes only the authenticated tenant, normalized request and selected dates into series creation", async () => {
    vi.stubEnv("CAMPAIGN_RECURRENCE_ENABLED", "true");
    const capabilities = await fetch(`${url}/capabilities`, { headers: ownerHeaders });
    expect(await capabilities.json()).toEqual({ success: true, data: { recurrenceEnabled: true, messagingLimitTier: null, dailyLimit: null } });
    const first = new Date(Date.now() + 60_000);
    const { encodeCampaignRecurrence } = await import("../services/campaignRecurrence.service");
    const recurrence = {
      ...config, frequency: "DAILY" as const, seriesId: "a".repeat(24), runNumber: 1, stoppedAt: null, skippedAt: null,
    };
    mocks.templateFind.mockResolvedValue({ id: templateId, status: "APPROVED", bodyText: "Hello" });
    mocks.enforceCompliance.mockResolvedValue({ verdict: "PASS", mode: "AUTOPILOT" });
    mocks.createRecurring.mockResolvedValue({ id: "first", status: "SCHEDULED", runEvery: encodeCampaignRecurrence(recurrence) });
    const response = await create(first.toISOString());
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ success: true, data: { id: "first", recurrence } });
    expect(mocks.templateFind).toHaveBeenCalledWith({ where: { id: templateId, tenantId: "tenant-a" } });
    expect(mocks.createRecurring).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: "tenant-a", templateId, targetContacts: JSON.stringify({ groupIds: [groupId] }) }),
      [first, new Date(first.getTime() + 24 * 60 * 60 * 1000)],
      config,
      expect.objectContaining({ userId: "owner-a" }),
    );
  });
});

describe("campaign schedule permission", () => {
  const nextTemplate = "c" + "d".repeat(24);
  const audience = { groupIds: [groupId] };
  const draftAuthor = { ...ownerHeaders, "x-test-role": "DRAFT_AUTHOR" };
  const scheduler = { ...ownerHeaders, "x-test-role": UserRole.TEAM_LEAD };
  const requests = [
    { path: "/", payload: { name: "Broadcast", templateId, audience } },
    { path: "/experiments", payload: { name: "Experiment", templateAId: templateId, templateBId: nextTemplate, audience } },
    { path: "/source-campaign/retarget", payload: { states: ["not_read"] } },
  ];

  beforeEach(() => {
    const template = { id: templateId, status: "APPROVED", bodyText: "Hello" };
    mocks.templateFind.mockResolvedValue(template);
    mocks.templateList.mockResolvedValue([template, { ...template, id: nextTemplate }]);
    mocks.enforceCompliance.mockResolvedValue({ verdict: "PASS", mode: "AUTOPILOT" });
    mocks.campaignFind.mockResolvedValue({ id: "source-campaign", name: "Original", type: "BROADCAST", templateId, targetContacts: "{}" });
    mocks.resolveRetarget.mockResolvedValue({ contactIds: ["retarget-contact"] });
    mocks.resolveAudience.mockResolvedValue([{ id: "variant-a-contact" }, { id: "variant-b-contact" }]);
    mocks.createCampaign.mockImplementation(async ({ data }) => ({ id: "created", ...data }));
    mocks.createExperiment.mockImplementation(async ({ scheduledFor }) => ({
      groupId: "experiment",
      variants: [{ id: "variant-a", variantId: "A", totalContacts: 1, status: scheduledFor ? "SCHEDULED" : "DRAFT" }],
    }));
  });

  it.each(requests)("allows drafts and protects schedules on $path", async ({ path, payload }) => {
    const future = new Date(Date.now() + 60_000);
    function request(headers: Record<string, string>, scheduledFor?: string) {
      return fetch(url + path, { method: "POST", headers, body: JSON.stringify({ ...payload, scheduledFor }) });
    }

    const forbidden = await request(draftAuthor, future.toISOString());
    expect(forbidden.status).toBe(403);
    expect(await forbidden.json()).toMatchObject({ error: expect.stringContaining("campaign:send") });
    expect(mocks.assertQuota).not.toHaveBeenCalled();
    expect(mocks.createCampaign).not.toHaveBeenCalled();
    expect(mocks.createExperiment).not.toHaveBeenCalled();

    const draft = await request(draftAuthor);
    expect(draft.status).toBe(201);
    const draftData = (await draft.json()).data;
    expect(path === "/experiments" ? draftData.variants[0].status : draftData.status).toBe("DRAFT");

    const scheduled = await request(scheduler, future.toISOString());
    expect(scheduled.status).toBe(201);
    const scheduledData = (await scheduled.json()).data;
    expect(path === "/experiments" ? scheduledData.variants[0].status : scheduledData.status).toBe("SCHEDULED");
    if (path === "/experiments") {
      expect(mocks.createExperiment).toHaveBeenLastCalledWith(expect.objectContaining({ scheduledFor: future }));
    } else {
      expect(mocks.createCampaign).toHaveBeenLastCalledWith({ data: expect.objectContaining({ scheduledFor: future }) });
    }
  });

  it.each([[false, false], [undefined, true]])("passes the Inbox preference %s to the experiment variants", async (showInInbox, expected) => {
    const response = await fetch(`${url}/experiments`, {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({ name: "Experiment", templateAId: templateId, templateBId: nextTemplate, audience, showInInbox }),
    });
    expect(response.status).toBe(201);
    expect(mocks.createExperiment).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "tenant-a", showInInbox: expected }));
  });
});

describe("explicit audiences", () => {
  const source = "c" + "e".repeat(24);
  const retarget = { retarget: { campaignId: source, states: ["read"] } };
  function send(path: string, body: object) {
    return fetch(url + path, { method: "POST", headers: ownerHeaders, body: JSON.stringify(body) });
  }

  beforeEach(() => {
    mocks.templateFind.mockResolvedValue({ id: templateId, status: "APPROVED", bodyText: "Hello" });
    mocks.enforceCompliance.mockResolvedValue({ verdict: "PASS", mode: "AUTOPILOT" });
    mocks.createCampaign.mockImplementation(async ({ data }) => ({ id: "created", ...data }));
  });

  it("counts only opted-in WhatsApp contacts from the signed-in workspace and rejects ambiguous inputs", async () => {
    mocks.contactCount.mockResolvedValueOnce(3).mockResolvedValueOnce(8);
    const response = await send("/audience-preview", { audience: { allContacts: true } });
    expect(await response.json()).toEqual({ success: true, data: { count: 3, excluded: 5 } });
    expect(mocks.contactCount.mock.calls).toEqual([
      [{ where: { tenantId: "tenant-a", optedOut: false, whatsappReachable: true, channel: "WHATSAPP", whatsappBlockedAt: null, optedInAt: { not: null } } }],
      [{ where: { tenantId: "tenant-a" } }],
    ]);
    const invalid = await send("/audience-preview", { audience: { allContacts: true, ...retarget } });
    expect(invalid.status).not.toBe(200);
    expect(mocks.resolveRetarget).not.toHaveBeenCalled();
  });

  it("uses the tenant-scoped retarget resolver and persists a fixed audience requiring consent", async () => {
    mocks.resolveRetarget.mockResolvedValue({ contactIds: ["matched", "opted-out"] });
    mocks.contactFind.mockResolvedValue([{ id: "matched", phoneNumber: "+15551234567" }]);
    mocks.resolveAudience.mockResolvedValue([{ id: "matched", phoneNumber: "+15551234567" }]);
    const preview = await send("/audience-preview", { audience: retarget });
    expect(await preview.json()).toEqual({ success: true, data: { count: 1, excluded: 1 } });
    const draft = await send("", { name: "Follow-up", templateId, showInInbox: false, audience: retarget });
    expect(draft.status).toBe(201);
    const { data } = await draft.json();
    expect(data).toMatchObject({ tenantId: "tenant-a", showInInbox: false, totalContacts: 1 });
    expect(JSON.parse(data.targetContacts)).toEqual({ contactIds: ["matched"], requireRecordedOptIn: true });
    expect(mocks.resolveRetarget).toHaveBeenLastCalledWith({ tenantId: "tenant-a", campaignId: source, states: ["read"] });
    expect(mocks.contactFind).toHaveBeenLastCalledWith({
      where: { tenantId: "tenant-a", optedOut: false, whatsappReachable: true, channel: "WHATSAPP", whatsappBlockedAt: null, optedInAt: { not: null }, id: { in: ["matched", "opted-out"] } },
      select: { id: true, phoneNumber: true },
    });
    expect(mocks.resolveAudience).toHaveBeenLastCalledWith("tenant-a", { contactIds: ["matched", "opted-out"], requireRecordedOptIn: true });
    mocks.resolveAudience.mockResolvedValue([]);
    const empty = await send("", { name: "Follow-up", templateId, audience: retarget });
    expect(empty.status).toBe(400);
    expect(mocks.createCampaign).toHaveBeenCalledTimes(1);
  });

  it("preserves an all-contacts draft marker and rejects a retarget source from another workspace", async () => {
    mocks.contactCount.mockResolvedValueOnce(3).mockResolvedValueOnce(4);
    const draft = await send("", { name: "Opted-in customers", templateId, audience: { allContacts: true } });
    expect(draft.status).toBe(201);
    expect((await draft.json()).data).toMatchObject({ tenantId: "tenant-a", totalContacts: 3, targetContacts: '{"allContacts":true,"contactIds":[]}' });
    mocks.resolveRetarget.mockRejectedValue(new ApiError("NOT_FOUND", 404, "Campaign not found."));
    expect((await send("", { name: "Follow-up", templateId, audience: retarget })).status).toBe(404);
    expect(mocks.createCampaign).toHaveBeenCalledTimes(1);
  });
});

describe("campaign dynamic headers", () => {
  const audience = { numbers: ["+12025550100"] };
  const input = { name: "Location updates", templateId, audience };
  const send = (data: object, path = "") => fetch(`${url}${path}`, {
    method: "POST", headers: ownerHeaders, body: JSON.stringify(data),
  });

  beforeEach(() => {
    mocks.enforceCompliance.mockResolvedValue({ verdict: "PASS", mode: "AUTOPILOT" });
    mocks.createCampaign.mockImplementation(async ({ data }) => ({ id: "created", ...data }));
  });

  it("requires finite coordinates and saves the location with a scheduled campaign", async () => {
    mocks.templateFind.mockResolvedValue({ id: templateId, status: "APPROVED", bodyText: "Hello", headerType: "LOCATION" });
    expect((await send(input)).status).toBe(400);
    expect((await send({ ...input, headerLocation: { latitude: 91, longitude: 0 } })).status).toBe(400);
    expect(mocks.createCampaign).not.toHaveBeenCalled();
    const headerLocation = { latitude: 0, longitude: -180, name: " Main store ", address: "Mumbai" };
    const result = await send({ ...input, scheduledFor: new Date(Date.now() + 60_000).toISOString(), headerLocation });
    expect(result.status).toBe(201);
    const { data } = await result.json();
    expect(data.status).toBe("SCHEDULED");
    expect(JSON.parse(data.targetContacts).headerLocation).toEqual({ ...headerLocation, name: "Main store" });
    mocks.templateFind.mockResolvedValue({ id: templateId, status: "APPROVED", bodyText: "Hello", headerType: "TEXT" });
    expect((await send({ ...input, headerLocation })).status).toBe(400);
    expect(mocks.createCampaign).toHaveBeenCalledTimes(1);
  });

  it("rejects GIF campaigns without Marketing Messages and keeps the validated URL when enabled", async () => {
    const headerMediaUrl = "https://files.example.test/campaign.mp4";
    mocks.templateFind.mockResolvedValue({ id: templateId, status: "APPROVED", bodyText: "Hello", headerType: "GIF", category: "MARKETING" });
    mocks.canUseNativeGifTemplates.mockResolvedValue(false);
    const rejected = await send({ ...input, headerMediaUrl });
    expect(rejected.status).toBe(400);
    expect((await rejected.json()).error).toMatch(/Meta Marketing Messages/);
    expect(mocks.createCampaign).not.toHaveBeenCalled();
    mocks.canUseNativeGifTemplates.mockResolvedValue(true);
    const accepted = await send({ ...input, headerMediaUrl });
    expect(accepted.status).toBe(201);
    expect(JSON.parse((await accepted.json()).data.targetContacts).headerMediaUrl).toBe(headerMediaUrl);
  });
});

describe("campaign delivery reporting", () => {
  it("denies agent reports and rejects an ID outside the signed-in tenant", async () => {
    const agent = { ...ownerHeaders, "x-test-role": UserRole.AGENT };
    expect((await fetch(`${url}/campaign-b/report`, { headers: agent })).status).toBe(403);
    expect((await fetch(`${url}/campaign-b/report.csv`, { headers: agent })).status).toBe(403);
    expect(mocks.campaignFind).not.toHaveBeenCalled();
    mocks.campaignFind.mockResolvedValue(null);
    expect((await fetch(`${url}/campaign-b/report`, { headers: ownerHeaders })).status).toBe(404);
    expect((await fetch(`${url}/campaign-b/report.csv`, { headers: ownerHeaders })).status).toBe(404);
    expect(mocks.campaignFind).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId: "tenant-a", id: "campaign-b" },
    }));
    expect(mocks.messageFind).not.toHaveBeenCalled();
  });

  it("paginates matching attempts and exports a formula-safe CSV in the same scope", async () => {
    mocks.campaignFind.mockResolvedValue({ id: "campaign-a", name: "Report" });
    const attempt = {
      id: "ca00000000000000000000000", status: "FAILED", createdAt: new Date("2026-01-02T01:00:00Z"),
      deliveredAt: null, readAt: null, failureReason: "Bad number, provider rejected it",
      conversation: { contact: { name: "=SUM(1,2)", phoneNumber: "+15550001234" } },
    };
    mocks.messageGroupBy.mockResolvedValue([]);
    mocks.queryRaw.mockImplementation((query) => query.sql.includes("JOIN selected")
      ? [{ id: attempt.id, attempt: 2n }]
      : []);
    const attempts = Array.from({ length: 26 }, (_, index) => ({
      ...attempt, id: `c${String(99 - index).padStart(24, "0")}`,
    }));
    mocks.messageFind.mockResolvedValueOnce(attempts).mockResolvedValueOnce([attempts[25]]).mockResolvedValueOnce([attempt]);
    const headers = { ...ownerHeaders, "x-test-role": UserRole.TEAM_LEAD };
    const reportUrl = `${url}/campaign-a/report`;
    const filters = "search=555&status=FAILED";
    const response = await fetch(`${reportUrl}?${filters}`, { headers });
    const { data } = await response.json();
    expect(response.status).toBe(200);
    expect(data.rows).toHaveLength(25);
    expect(data.next).toBe(attempts[24].id);
    const second = await fetch(`${reportUrl}?${filters}&after=${data.next}`, { headers });
    expect((await second.json()).data).toMatchObject({ rows: [{ id: attempts[25].id }], next: null });
    expect(mocks.messageFind).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: expect.objectContaining({ id: { lt: data.next }, direction: "OUTBOUND", campaign: { tenantId: "tenant-a" } }),
    }));
    const exportResponse = await fetch(`${reportUrl}.csv?${filters}`, { headers });
    expect(exportResponse.status).toBe(200);
    expect(exportResponse.headers.get("Content-Disposition")).toContain("campaign-delivery.csv");
    expect(await exportResponse.text()).toContain(`"'=SUM(1,2)",'+15550001234,FAILED,2026-01-02T01:00:00.000Z,,,"Bad number, provider rejected it",2`);
    expect(mocks.messageFind).toHaveBeenNthCalledWith(3, expect.objectContaining({
      where: expect.objectContaining({
        status: "FAILED", campaignId: "campaign-a", conversation: {
          tenantId: "tenant-a", contact: { tenantId: "tenant-a", OR: [
            { name: { contains: "555", mode: "insensitive" } }, { phoneNumber: { contains: "555" } },
          ] },
        },
      }),
    }));
  });

  it("validates the same positive attempt number on report and CSV endpoints", async () => {
    const reportUrl = `${url}/campaign-a/report`;
    for (const attempt of ["0", "1.5", "-2", "2147483648", "1&attempt=2"]) {
      expect((await fetch(`${reportUrl}?attempt=${attempt}`, { headers: ownerHeaders })).status).toBe(400);
      expect((await fetch(`${reportUrl}.csv?attempt=${attempt}`, { headers: ownerHeaders })).status).toBe(400);
    }
    expect(mocks.campaignFind).not.toHaveBeenCalled();
    mocks.campaignFind.mockResolvedValue({ id: "campaign-a" });
    mocks.messageGroupBy.mockResolvedValue([]);
    mocks.queryRaw.mockResolvedValue([]);
    expect((await fetch(`${reportUrl}?attempt=2&status=FAILED`, { headers: ownerHeaders })).status).toBe(200);
    expect((await fetch(`${reportUrl}.csv?attempt=2&status=FAILED`, { headers: ownerHeaders })).status).toBe(200);
    const filtered = mocks.queryRaw.mock.calls.filter(([query]) => query.sql.includes("WHERE attempt ="));
    expect(filtered).toHaveLength(2);
    for (const [query] of filtered) expect(query.values.slice(0, 6)).toEqual(["tenant-a", "tenant-a", "tenant-a", "campaign-a", 2, "FAILED"]);
  });
});
