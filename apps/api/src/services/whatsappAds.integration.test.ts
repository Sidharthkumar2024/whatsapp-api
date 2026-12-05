import { randomUUID } from "node:crypto";
import express from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@nexaflow/db";
import { Permissions } from "@nexaflow/shared";
import { stampVerifiedMetaBusinessId } from "../lib/metaDirectBilling";
const fixture = vi.hoisted(() => ({ tenantId: "", userId: "", features: vi.fn(), audit: vi.fn() }));
vi.mock("./features.service", () => ({ getUserFeatures: fixture.features }));
vi.mock("./channelAvailability.service", () => ({ assertConversationHistoryChannelAvailable: vi.fn().mockResolvedValue(undefined) }));
vi.mock("./audit.service", () => ({ logAudit: fixture.audit, extractRequestMeta: () => ({}) }));
vi.mock("../middleware/auth", () => ({
  requireAuth: (req: express.Request & { userId?: string; userRole?: string; tenantId?: string }, res: express.Response, next: express.NextFunction) => {
    const user = req.get("x-fixture-user"); if (!user) return res.status(401).json({ success: false });
    req.userId = user; req.userRole = "BUSINESS_ADMIN"; req.tenantId = fixture.tenantId; next();
  }, requireTenantScope: (_req: express.Request, _res: express.Response, next: express.NextFunction) => next(),
}));
import router from "../routes/whatsapp-ads.routes";
import { errorHandler } from "../middleware/errorHandler";
import { createAdSetupSchema, createWhatsAppAdSetup, getWhatsAppAdSetup, getWhatsAppAdsOptions, listWhatsAppAdSetups, updateWhatsAppAdSetup } from "./whatsappAdsSetup.service";
import { getWhatsAppAdsReport, whatsAppAdsReportCsv } from "./whatsappAdsReport.service";
import * as numbersService from "./wabaNumber.service";

const prefix = `wa-ads-fixture-${randomUUID()}`;
const privateToken = `offline-provider-token-${prefix}`;
const phone = String(Date.now()) + String(Math.floor(Math.random() * 1000)).padStart(3, "0");
const fixtures: { tenantId: string; otherTenantId: string; ownerId: string; leadId: string; roleId: string; primaryId: string; extraId: string; otherNumberId: string; flowId: string; otherFlowId: string } = {} as never;
const scope = () => ({ tenantId: fixtures.tenantId, userId: fixtures.ownerId });
const reports = { from: "2026-12-01T00:00:00.000Z", to: "2026-12-04T00:00:00.000Z", groupBy: "AD" as const, timeZone: "UTC" };
let server: Server | undefined; let origin = "";
let afterScopedConversationRead: (() => Promise<void>) | null = null;
const nativeFetch = globalThis.fetch;

describe.skipIf(process.env.NEXAFLOW_WHATSAPP_ADS_DB_TEST !== "1")("WhatsApp Ads on isolated PostgreSQL and HTTP", () => {
  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (url.hostname !== "127.0.0.1" || !url.port || !/^\/nexaflow_wa_ads_[a-z\d_]+$/.test(url.pathname)) throw new Error("A dedicated local nexaflow_wa_ads_* database is required.");
    prisma.$use(async (params, next) => {
      const result = await next(params);
      if (params.model === "Conversation" && params.action === "findMany" && params.args?.where?.tenantId === fixtures.tenantId && afterScopedConversationRead) {
        const run = afterScopedConversationRead; afterScopedConversationRead = null; await run();
      }
      return result;
    });
    const tenant = await prisma.tenant.create({ data: { name: prefix, type: "BUSINESS", status: "ACTIVE", wabaPhoneNumber: phone, wabaDisplayPhoneNumber: "+1 202 555 0101", wabaAccessToken: privateToken, metaBusinessId: stampVerifiedMetaBusinessId("123456") } });
    fixtures.tenantId = tenant.id; fixture.tenantId = tenant.id;
    fixtures.otherTenantId = (await prisma.tenant.create({ data: { name: prefix + "-other", type: "BUSINESS", status: "ACTIVE" } })).id;
    fixtures.ownerId = (await prisma.user.create({ data: { tenantId: tenant.id, email: `${prefix}@example.test`, name: "Ads owner", password: "fixture-only", role: "BUSINESS_ADMIN", status: "ACTIVE" } })).id;
    fixture.userId = fixtures.ownerId;
    fixtures.roleId = (await prisma.customRole.create({ data: { tenantId: tenant.id, name: prefix + " role", baseRole: "TEAM_LEAD", permissions: [Permissions.META_ADS_VIEW, Permissions.CONVERSATION_READ, Permissions.CONTACT_READ], chatScope: "assigned", numberIds: [], allowExport: true, maskPhone: true } })).id;
    fixtures.leadId = (await prisma.user.create({ data: { tenantId: tenant.id, email: `${prefix}-lead@example.test`, name: "Scoped lead", password: "fixture-only", role: "TEAM_LEAD", status: "ACTIVE", customRoleId: fixtures.roleId } })).id;
    fixtures.primaryId = (await prisma.wabaNumber.create({ data: { tenantId: tenant.id, phoneNumberId: phone, displayPhoneNumber: "+1 202 555 0101", isPrimary: true, status: "ACTIVE" } })).id;
    fixtures.extraId = (await prisma.wabaNumber.create({ data: { tenantId: tenant.id, phoneNumberId: phone + "1", displayPhoneNumber: "+1 202 555 0102", label: "Second line", isPrimary: false, status: "ACTIVE", accessToken: privateToken + "-extra" } })).id;
    fixtures.otherNumberId = (await prisma.wabaNumber.create({ data: { tenantId: fixtures.otherTenantId, phoneNumberId: phone + "2", isPrimary: true, status: "ACTIVE", accessToken: privateToken + "-foreign" } })).id;
    fixtures.flowId = (await prisma.chatbotFlow.create({ data: { tenantId: tenant.id, name: prefix + " published flow", isActive: true, isPublished: true, whatsappEnabled: true, trigger: "keyword", triggerKeywords: ["unchanged"], nodes: "[]", edges: "[]" } })).id;
    fixtures.otherFlowId = (await prisma.chatbotFlow.create({ data: { tenantId: fixtures.otherTenantId, name: prefix + " foreign flow", isActive: true, isPublished: true, trigger: "keyword", triggerKeywords: [], nodes: "[]" } })).id;
    await prisma.customRole.update({ where: { id: fixtures.roleId }, data: { numberIds: [fixtures.extraId] } });
    const app = express(); app.use(express.json()); app.use("/api/v1/whatsapp-ads", router); app.use(errorHandler);
    server = await new Promise<Server>(resolve => { const value = app.listen(0, "127.0.0.1", () => resolve(value)); });
    origin = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/v1/whatsapp-ads`;
    vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      if (new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url).origin !== new URL(origin).origin) throw new Error("External provider I/O is forbidden in this fixture.");
      return nativeFetch(input, init);
    }));
  }, 30_000);
  beforeEach(async () => {
    fixture.features.mockResolvedValue({ adsIntegration: true, channelWhatsApp: true, flows: true, crm: true }); fixture.audit.mockReset(); fixture.audit.mockResolvedValue(undefined);
    await prisma.tenant.update({ where: { id: fixtures.tenantId }, data: { status: "ACTIVE", wabaAccessToken: privateToken } });
    await prisma.user.update({ where: { id: fixtures.ownerId }, data: { status: "ACTIVE", role: "BUSINESS_ADMIN", customRoleId: null } });
    await prisma.wabaNumber.update({ where: { id: fixtures.extraId }, data: { status: "ACTIVE", accessToken: privateToken + "-extra" } });
    await prisma.chatbotFlow.update({ where: { id: fixtures.flowId }, data: { isActive: true, isPublished: true } });
    await prisma.customRole.update({ where: { id: fixtures.roleId }, data: { allowExport: true, maskPhone: true, numberIds: [fixtures.extraId],
      permissions: [Permissions.META_ADS_VIEW, Permissions.CONVERSATION_READ, Permissions.CONTACT_READ] } });
  }, 30_000);
  afterAll(async () => {
    if (server) await new Promise<void>((resolve, reject) => server!.close(error => error ? reject(error) : resolve()));
    const tenants = [fixtures.tenantId, fixtures.otherTenantId].filter(Boolean);
    if (tenants.length) {
      await prisma.conversation.deleteMany({ where: { tenantId: { in: tenants } } });
      await prisma.tenant.deleteMany({ where: { id: { in: tenants } } });
    }
    vi.unstubAllGlobals(); await prisma.$disconnect();
  }, 30_000);
  async function input() {
    const options = await getWhatsAppAdsOptions(scope()); const selected = options.numbers.find(number => number.id === fixtures.extraId)!;
    return createAdSetupSchema.parse({ phoneNumberId: selected.phoneNumberId, prefill: "Hello, please share the next steps.", adName: "Prepared local ad", businessName: "Sample business", flowId: fixtures.flowId, senderRevision: selected.senderRevision, clientRequestKey: randomUUID() });
  }
  const request = (path: string, user = fixtures.ownerId, body?: unknown, method = body ? "POST" : "GET") => fetch(origin + path, { method, headers: { "x-fixture-user": user, ...(body ? { "Content-Type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });

  it("persists an explicit setup, replays one create, and never changes the chosen bot", async () => {
    const value = await input(); const first = await createWhatsAppAdSetup(scope(), value); const replay = await createWhatsAppAdSetup(scope(), value);
    expect(first.changed).toBe(true); expect(replay.changed).toBe(false); expect(replay.value.id).toBe(first.value.id);
    expect(await prisma.whatsAppAdSetup.count({ where: { tenantId: fixtures.tenantId, clientRequestKey: value.clientRequestKey } })).toBe(1);
    expect(await getWhatsAppAdSetup(scope(), first.value.id)).toMatchObject({ prefill: value.prefill, phoneNumberId: value.phoneNumberId, flowId: fixtures.flowId, revision: 1, numberAvailable: true, flowAvailable: true });
    expect(await prisma.chatbotFlow.findUnique({ where: { id: fixtures.flowId }, select: { trigger: true, triggerKeywords: true, isActive: true, isPublished: true } })).toEqual({ trigger: "keyword", triggerKeywords: ["unchanged"], isActive: true, isPublished: true });
    expect(JSON.stringify(await getWhatsAppAdsOptions(scope()))).not.toContain(privateToken);
    await expect(createWhatsAppAdSetup(scope(), { ...value, prefill: "A different intent" })).rejects.toMatchObject({ statusCode: 409 });
  }, 30_000);
  it("serializes concurrent edits and safely recognizes the identical update retry", async () => {
    const value = await input(); const saved = await createWhatsAppAdSetup(scope(), value);
    const { clientRequestKey: _key, ...fields } = value;
    const a = { ...fields, expectedRevision: 1, prefill: "Concurrent edit A" }; const b = { ...fields, expectedRevision: 1, prefill: "Concurrent edit B" };
    const results = await Promise.allSettled([updateWhatsAppAdSetup(scope(), saved.value.id, a), updateWhatsAppAdSetup(scope(), saved.value.id, b)]);
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1); expect(results.filter(result => result.status === "rejected")).toHaveLength(1);
    const latest = await getWhatsAppAdSetup(scope(), saved.value.id); expect(latest.revision).toBe(2);
    const retry = latest.prefill === a.prefill ? a : b; expect((await updateWhatsAppAdSetup(scope(), saved.value.id, retry)).changed).toBe(false);
  }, 30_000);
  it("rolls metadata back if its transaction audit fails", async () => {
    const value = await input(); fixture.audit.mockRejectedValueOnce(new Error("Fixture audit unavailable"));
    await expect(createWhatsAppAdSetup(scope(), value)).rejects.toThrow("Fixture audit unavailable");
    expect(fixture.audit).toHaveBeenCalledWith(expect.objectContaining({ tenantId: fixtures.tenantId, userId: fixtures.ownerId, action: "CREATE", resource: "WhatsAppAdSetup" }), expect.objectContaining({ auditLog: expect.anything() }));
    expect(await prisma.whatsAppAdSetup.count({ where: { tenantId: fixtures.tenantId, clientRequestKey: value.clientRequestKey } })).toBe(0);
  }, 30_000);
  it("rejects foreign, unpublished and rotated sender choices without creating another record", async () => {
    const value = await input();
    await expect(createWhatsAppAdSetup(scope(), { ...value, phoneNumberId: phone + "2" })).rejects.toMatchObject({ statusCode: 404 });
    await expect(createWhatsAppAdSetup(scope(), { ...value, flowId: fixtures.otherFlowId })).rejects.toMatchObject({ statusCode: 404 });
    await prisma.chatbotFlow.update({ where: { id: fixtures.flowId }, data: { isPublished: false } });
    await expect(createWhatsAppAdSetup(scope(), value)).rejects.toMatchObject({ statusCode: 404 });
    await prisma.chatbotFlow.update({ where: { id: fixtures.flowId }, data: { isPublished: true } });
    await prisma.wabaNumber.update({ where: { id: fixtures.extraId }, data: { accessToken: privateToken + "-rotated" } });
    await expect(createWhatsAppAdSetup(scope(), value)).rejects.toMatchObject({ statusCode: 409 });
    expect(await prisma.whatsAppAdSetup.count({ where: { tenantId: fixtures.tenantId, clientRequestKey: value.clientRequestKey } })).toBe(0);
  }, 30_000);
  async function scopedOwner() {
    await prisma.customRole.update({ where: { id: fixtures.roleId }, data: { numberIds: [fixtures.primaryId, fixtures.extraId],
      permissions: [Permissions.META_ADS_VIEW, Permissions.META_ADS_MANAGE, Permissions.CONVERSATION_READ, Permissions.CONTACT_READ, Permissions.FLOW_PUBLISH] } });
    await prisma.user.update({ where: { id: fixtures.ownerId }, data: { customRoleId: fixtures.roleId } });
  }
  const narrowNumbers = () => prisma.customRole.update({ where: { id: fixtures.roleId }, data: { numberIds: [fixtures.primaryId] } });
  it("keeps Ads-only roles away from published chatbot choices while allowing a None-only setup", async () => {
    const value = await input(); await scopedOwner();
    await prisma.customRole.update({ where: { id: fixtures.roleId }, data: { permissions: [Permissions.META_ADS_VIEW, Permissions.META_ADS_MANAGE, Permissions.CONVERSATION_READ] } });
    const options = await getWhatsAppAdsOptions(scope());
    expect(options.canManage).toBe(true); expect(options.canCreateFlow).toBe(false); expect(options.flows).toEqual([]);
    await expect(createWhatsAppAdSetup(scope(), value)).rejects.toMatchObject({ statusCode: 404 });
    expect((await createWhatsAppAdSetup(scope(), { ...value, flowId: null })).value.flowId).toBeNull();
  }, 30_000);
  it("rejects a setup when the current role loses the chosen number during sender resolution", async () => {
    const value = await input(); await scopedOwner();
    const original = numbersService.resolveSendIdentity;
    const spy = vi.spyOn(numbersService, "resolveSendIdentity").mockImplementationOnce(async (...args) => {
      const sender = await original(...args); await narrowNumbers(); return sender;
    });
    try { await expect(createWhatsAppAdSetup(scope(), value)).rejects.toMatchObject({ statusCode: 409 }); }
    finally { spy.mockRestore(); }
    expect(await prisma.whatsAppAdSetup.count({ where: { tenantId: fixtures.tenantId, clientRequestKey: value.clientRequestKey } })).toBe(0);
  }, 30_000);
  it("fails closed for options, saved-list and reports when scope narrows while a lookup is in flight", async () => {
    await createWhatsAppAdSetup(scope(), await input()); await scopedOwner();
    const resolveBatch = numbersService.resolveSendIdentities;
    for (const operation of [() => getWhatsAppAdsOptions(scope()), () => listWhatsAppAdSetups(scope())]) {
      await scopedOwner();
      const spy = vi.spyOn(numbersService, "resolveSendIdentities").mockImplementationOnce(async (...args) => {
        const senders = await resolveBatch(...args); await narrowNumbers(); return senders;
      });
      try { await expect(operation()).rejects.toMatchObject({ statusCode: 409 }); }
      finally { spy.mockRestore(); }
    }
    await scopedOwner();
    afterScopedConversationRead = async () => { await narrowNumbers(); };
    try { await expect(getWhatsAppAdsReport(scope(), reports)).rejects.toMatchObject({ statusCode: 409 }); }
    finally { afterScopedConversationRead = null; }
  }, 30_000);
  it("preserves disconnected setup history for its owner and restricts masked member options", async () => {
    const saved = await createWhatsAppAdSetup(scope(), await input());
    await prisma.wabaNumber.update({ where: { id: fixtures.extraId }, data: { status: "DISABLED" } });
    await prisma.chatbotFlow.update({ where: { id: fixtures.flowId }, data: { isPublished: false } });
    expect(await getWhatsAppAdSetup(scope(), saved.value.id)).toMatchObject({ numberAvailable: false, flowAvailable: false, warnings: expect.any(Array) });
    const options = await getWhatsAppAdsOptions({ tenantId: fixtures.tenantId, userId: fixtures.leadId });
    expect(options.canManage).toBe(false); expect(options.numbers.map(number => number.id)).toEqual([fixtures.extraId]);
    expect(options.flows).toEqual([]);
    expect(options.numbers[0]).toMatchObject({ senderRevision: null, testPhoneNumber: null, available: false });
    expect(options.numbers[0].displayPhoneNumber).not.toContain("2025550102");
    await expect(listWhatsAppAdSetups({ tenantId: fixtures.otherTenantId, userId: fixtures.ownerId })).rejects.toMatchObject({ statusCode: 403 });
    await prisma.chatbotFlow.update({ where: { id: fixtures.flowId }, data: { isPublished: true } });
    fixture.features.mockResolvedValue({ adsIntegration: true, channelWhatsApp: true, flows: false, crm: true });
    expect(await getWhatsAppAdSetup(scope(), saved.value.id)).toMatchObject({ flowAvailable: false });
  }, 30_000);
  it("queries actual report rows with exact dates, number and assigned-member scope and matching CSV", async () => {
    const own = await prisma.contact.create({ data: { tenantId: fixtures.tenantId, name: "Scoped acquired contact", phoneNumber: "+12025550111" } });
    const hidden = await prisma.contact.create({ data: { tenantId: fixtures.tenantId, name: "Other assigned contact", phoneNumber: "+12025550112" } });
    for (const value of [{ contactId: own.id, agentId: fixtures.leadId, wabaNumberId: fixtures.extraId, day: 1 }, { contactId: hidden.id, agentId: fixtures.ownerId, wabaNumberId: fixtures.extraId, day: 1 }, { contactId: own.id, agentId: fixtures.leadId, wabaNumberId: fixtures.primaryId, day: 2 }, { contactId: own.id, agentId: fixtures.leadId, wabaNumberId: fixtures.extraId, day: 4 }]) {
      await prisma.conversation.create({ data: { tenantId: fixtures.tenantId, contactId: value.contactId, agentId: value.agentId, wabaNumberId: value.wabaNumberId, channel: "WHATSAPP", adSourceId: "local-ad", adSourceUrl: "https://instagram.com/p/fixture", ctwaClid: "fixture-click", createdAt: new Date(`2026-12-0${value.day}T00:00:00Z`), lastInboundAt: new Date("2026-12-02T02:00:00Z"), lastOutboundAt: new Date("2026-12-02T01:00:00Z") } });
    }
    await prisma.lead.create({ data: { tenantId: fixtures.tenantId, contactId: own.id, title: "Associated won deal", status: "CLOSED_WON", assigneeId: fixtures.leadId } });
    const member = { tenantId: fixtures.tenantId, userId: fixtures.leadId };
    const report = await getWhatsAppAdsReport(member, { ...reports, wabaNumberId: fixtures.extraId });
    expect(report).toMatchObject({ totalConversations: 1, totalUniqueContacts: 1, rows: [expect.objectContaining({ conversations: 1, businessReplied: 1, latestCustomerResponse: 1, wonContacts: 1, cost: null })] });
    const csvResponse = await request(`/results.csv?${new URLSearchParams({ ...reports, wabaNumberId: fixtures.extraId })}`, fixtures.leadId);
    expect(csvResponse.status).toBe(200); expect(await csvResponse.text()).toBe(whatsAppAdsReportCsv(report));
    const platform = await getWhatsAppAdsReport(member, { ...reports, wabaNumberId: fixtures.extraId, groupBy: "PLATFORM" }); expect(platform.rows[0].label).toBe("Unknown platform");
    await expect(getWhatsAppAdsReport(member, { ...reports, wabaNumberId: fixtures.otherNumberId })).rejects.toMatchObject({ statusCode: 404 });
    await prisma.customRole.update({ where: { id: fixtures.roleId }, data: { allowExport: false } });
    expect((await request(`/results.csv?${new URLSearchParams(reports)}`, fixtures.leadId)).status).toBe(403);
  }, 30_000);
  it("the HTTP API validates input, audits one actual create and denies a freshly demoted actor", async () => {
    expect((await fetch(origin + "/options")).status).toBe(401);
    const value = await input();
    expect((await request("/setups", fixtures.ownerId, { ...value, tenantId: fixtures.otherTenantId })).status).toBe(400);
    const first = await request("/setups", fixtures.ownerId, value); expect(first.status).toBe(201); const saved = (await first.json()).data;
    expect((await request("/setups", fixtures.ownerId, value)).status).toBe(200); expect(fixture.audit).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(saved)).not.toMatch(/requestHash|accessToken|offline-provider-token/);
    await prisma.user.update({ where: { id: fixtures.ownerId }, data: { role: "AGENT" } });
    expect((await request("/options")).status).toBe(403); expect((await request("/setups", fixtures.ownerId, { ...value, clientRequestKey: randomUUID() })).status).toBe(403);
  }, 30_000);
  it("blocks inactive workspaces and disabled Ads access before metadata writes", async () => {
    const value = await input(); fixture.features.mockResolvedValue({ adsIntegration: false, channelWhatsApp: true });
    await expect(createWhatsAppAdSetup(scope(), value)).rejects.toMatchObject({ statusCode: 403 });
    fixture.features.mockResolvedValue({ adsIntegration: true, channelWhatsApp: true }); await prisma.tenant.update({ where: { id: fixtures.tenantId }, data: { status: "SUSPENDED" } });
    await expect(createWhatsAppAdSetup(scope(), value)).rejects.toMatchObject({ statusCode: 403 });
    expect(await prisma.whatsAppAdSetup.count({ where: { tenantId: fixtures.tenantId, clientRequestKey: value.clientRequestKey } })).toBe(0);
  }, 30_000);
});
