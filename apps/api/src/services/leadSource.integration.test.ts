import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";

const m = vi.hoisted(() => ({ send: vi.fn(), agents: vi.fn(), flows: vi.fn(), run: vi.fn(), emit: vi.fn(), turn: 0 }));
vi.mock("./templateSend.service", () => ({ sendTemplateToPhone: m.send }));
vi.mock("./agentWorkforce.service", () => ({ getEligibleRoutingCandidates: m.agents }));
vi.mock("./flow/flowTrigger.service", () => ({ dispatchFlowTriggers: m.flows }));
vi.mock("./flow/engine", () => ({ startFlowRun: m.run }));
vi.mock("./webhook.service", () => ({ emitWebhookEvent: m.emit }));
vi.mock("./pushNotification.service", () => ({ sendToUser: vi.fn().mockResolvedValue(undefined) }));
vi.mock("../lib/redis", () => ({ getRedis: async () => ({ incr: async () => ++m.turn }) }));

import { createLeadSource, findLeadSourceByToken, leadActionsSchema, leadSourceInputSchema, leadSourceSummary, processLead, pullIndiaMart, revealLeadSourceUrl, rotateLeadSourceUrl, setIndiaMartKey, storeLead, sweepLeadSources, updateLeadSource, deleteLeadSource } from "./leadSource.service";

// Needs a local Postgres with the current schema: LEAD_SOURCE_TEST_DATABASE_URL = DATABASE_URL.
const configured = process.env.LEAD_SOURCE_TEST_DATABASE_URL;
const suite = configured ? describe : describe.skip;
const ns = `lead-${randomUUID()}`;
const tenantId = `${ns}-a`; const other = `${ns}-b`; const agentId = `${ns}-agent`; const adminId = `${ns}-admin`;
const templateId = `${ns}-tpl`;
let phoneSeed = 9_100_000_000 + Math.floor(Math.random() * 500_000_000);
const nextPhone = () => String(phoneSeed++);

async function source(actions: Record<string, unknown> = {}, input: Record<string, unknown> = {}, kind: "OTHER" | "INDIAMART" = "OTHER") {
  const made = await createLeadSource(tenantId, adminId, { kind, name: "Portal" });
  await updateLeadSource(tenantId, made.id, leadSourceInputSchema.parse({ name: "Portal", ...input, actions: leadActionsSchema.parse({ notify: false, ...actions }) }));
  return prisma.leadSource.findUniqueOrThrow({ where: { id: made.id } });
}
const event = (id: string | null) => prisma.leadSourceEvent.findUniqueOrThrow({ where: { id: id! } });

suite("lead sources on Postgres", () => {
  beforeAll(async () => {
    if (!["127.0.0.1", "localhost"].includes(new URL(configured!).hostname) || process.env.DATABASE_URL !== configured) throw new Error("Use a local test database.");
    process.env.TENANT_TOKEN_ENCRYPTION_KEY ??= "lead-tests-only-encryption-key-with-32-characters";
    await prisma.tenant.createMany({ data: [tenantId, other].map((id) => ({ id, name: "Lead test", type: "DIRECT" as const, status: "ACTIVE" as const })) });
    await prisma.user.createMany({ data: [{ id: adminId, role: "BUSINESS_ADMIN" as const }, { id: agentId, role: "AGENT" as const }].map((user) => ({ ...user, tenantId, name: user.role, email: `${user.id}@example.test`, password: "not-a-login", status: "ACTIVE" as const })) });
    await prisma.whatsAppTemplate.create({ data: { id: templateId, tenantId, name: "welcome", language: "en", category: "UTILITY", status: "APPROVED", bodyText: "Hi {{1}}, about {{2}}" } });
  });
  beforeEach(() => { vi.clearAllMocks(); m.send.mockResolvedValue({}); m.agents.mockResolvedValue([{ id: agentId }]); m.flows.mockResolvedValue(0); });
  afterAll(async () => {
    await prisma.leadSource.deleteMany({ where: { tenantId } });
    await prisma.conversationNote.deleteMany({ where: { tenantId } });
    await prisma.lead.deleteMany({ where: { tenantId } });
    await prisma.conversation.deleteMany({ where: { tenantId } });
    await prisma.notification.deleteMany({ where: { tenantId } });
    await prisma.whatsAppTemplate.deleteMany({ where: { tenantId } });
    await prisma.user.deleteMany({ where: { tenantId } });
    await prisma.tenant.deleteMany({ where: { id: { in: [tenantId, other] } } });
    await prisma.$disconnect();
  });

  it("runs every action once, even when two workers pick up the lead", async () => {
    const { ensureDefaultPipeline } = await import("./pipeline.service");
    const stage = await prisma.pipelineStage.findFirstOrThrow({ where: { pipelineId: await ensureDefaultPipeline(tenantId), kind: "OPEN" } });
    const from = await source({ tag: "Portal", template: { templateId, params: ["name", "project"] }, agentIds: [agentId], dealStageId: stage.id, notify: true, remindHours: 1 });
    const phone = nextPhone();
    const { eventId } = await storeLead(from, { name: "Asha", mobile: phone, project: "Baner", id: "L1" });
    await Promise.all([processLead(eventId!), processLead(eventId!)]);
    const lead = await event(eventId);
    expect(lead.results).toEqual(expect.arrayContaining(["contact", "chat", "agent", "template", "tag", "deal", "notify"].map((step) => expect.objectContaining({ step, ok: true }))));
    expect(lead).toMatchObject({ status: "DONE", agentId });
    expect(m.send).toHaveBeenCalledTimes(1);
    expect(m.send).toHaveBeenCalledWith(expect.objectContaining({ tenantId, phoneNumber: `+91${phone}`, bodyParams: ["Asha", "Baner"] }));
    expect(await prisma.contact.findFirst({ where: { id: lead.contactId!, tenantId } })).toMatchObject({ name: "Asha", tags: ["Portal"], source: "LEAD_PORTAL", optedInAt: null });
    expect(await prisma.lead.count({ where: { tenantId, contactId: lead.contactId!, stageId: stage.id, assigneeId: agentId } })).toBe(1);

    await prisma.leadSourceEvent.update({ where: { id: lead.id }, data: { remindAt: new Date(0) } });
    await prisma.notification.deleteMany({ where: { tenantId } });
    await sweepLeadSources(); await sweepLeadSources();
    expect(await prisma.notification.count({ where: { tenantId, userId: agentId, title: { startsWith: "No reply yet" } } })).toBe(1);
  });

  it("keeps one of two copies that arrive together", async () => {
    const from = await source();
    const phone = nextPhone();
    const same = await Promise.all([storeLead(from, { phone, id: "x" }), storeLead(from, { phone, id: "x" })]);
    expect(same.map((item) => item.status).sort()).toEqual(["DUPLICATE", "RECEIVED"]);
    expect((await storeLead(from, { phone, id: "y" })).status).toBe("DUPLICATE");
    expect((await storeLead(from, { name: "No phone" })).status).toBe("UNUSABLE");
    const { sources } = await leadSourceSummary(tenantId);
    expect(sources.find((row) => row.sourceId === from.id)).toMatchObject({ today: 1, month: 1, duplicates: 1, unusable: 1 });
  });

  it("does not opt a contact back in, and frees the daily slot when a send fails", async () => {
    const from = await source({ template: { templateId, params: ["name", "city"], dailyLimit: 1 } }, { consent: true });
    const phone = nextPhone();
    await prisma.contact.create({ data: { tenantId, phoneNumber: `+91${phone}`, name: "Kept name", tags: [], optedOut: true } });
    m.send.mockRejectedValueOnce(new ApiError(ErrorCodes.OPTED_OUT, 403, "Contact has opted out; cannot send."));
    const first = await storeLead(from, { name: "New name", phone }); await processLead(first.eventId!);
    expect(await event(first.eventId)).toMatchObject({ status: "PARTIAL", detail: "Contact has opted out; cannot send.", templateSentAt: null });
    expect(await prisma.contact.findFirst({ where: { tenantId, phoneNumber: `+91${phone}` } })).toMatchObject({ name: "Kept name", optedOut: true, optedInAt: null });
    const second = await storeLead(from, { phone: nextPhone() }); await processLead(second.eventId!);
    const third = await storeLead(from, { phone: nextPhone() }); await processLead(third.eventId!);
    expect((await event(second.eventId)).status).toBe("DONE");
    expect((await event(third.eventId)).detail).toMatch(/24-hour message limit/);
    expect(m.send).toHaveBeenCalledTimes(2);
  });

  it("refuses marketing without consent and anything from another account", async () => {
    await prisma.whatsAppTemplate.create({ data: { id: `${ns}-mkt`, tenantId, name: "offer", language: "en", category: "MARKETING", status: "APPROVED", bodyText: "Sale" } });
    await expect(source({ template: { templateId: `${ns}-mkt`, params: [] } })).rejects.toThrow(/Marketing/);
    await expect(source({ template: { templateId, params: ["name"] } })).rejects.toThrow(/2 variables/);
    const from = await source();
    const input = leadSourceInputSchema.parse({ name: "Taken", actions: leadActionsSchema.parse({}) });
    const attempts = await Promise.allSettled([updateLeadSource(other, from.id, input), revealLeadSourceUrl(other, from.id, "x"), rotateLeadSourceUrl(other, from.id, "x"), deleteLeadSource(other, from.id), setIndiaMartKey(other, from.id, null)]);
    for (const attempt of attempts) expect(attempt).toMatchObject({ status: "rejected", reason: { statusCode: 404 } });
    await expect(updateLeadSource(tenantId, from.id, leadSourceInputSchema.parse({ name: "P", actions: leadActionsSchema.parse({ agentIds: ["someone-else"] }) }))).rejects.toThrow(/no longer available/);
  });

  it("stops the old URL when a new one is made or the source is off", async () => {
    const from = await source();
    const token = async () => (await revealLeadSourceUrl(tenantId, from.id, "https://api.test")).url.split("/").pop()!;
    const old = await token();
    expect((await findLeadSourceByToken(old))?.id).toBe(from.id);
    await rotateLeadSourceUrl(tenantId, from.id, "https://api.test");
    expect(await findLeadSourceByToken(old)).toBeNull();
    const fresh = await token();
    await prisma.leadSource.update({ where: { id: from.id }, data: { enabled: false } });
    expect(await findLeadSourceByToken(fresh)).toBeNull();
  });

  it("fetches IndiaMART leads once per slot and stops on a rejected key", async () => {
    const from = await source({}, {}, "INDIAMART");
    await setIndiaMartKey(tenantId, from.id, "indiamart-test-key");
    const lead = { UNIQUE_QUERY_ID: "77", SENDER_NAME: "Ravi", SENDER_MOBILE: `+91-${nextPhone()}` };
    await storeLead(from, { RESPONSE: lead }); // the push already delivered it
    const reply = (body: unknown) => vi.fn().mockImplementation(async () => new Response(JSON.stringify(body)));
    const fetchMock = reply({ CODE: 200, RESPONSE: [lead, { ...lead, UNIQUE_QUERY_ID: "78", SENDER_MOBILE: nextPhone() }] });
    vi.stubGlobal("fetch", fetchMock);
    expect((await Promise.all([pullIndiaMart(from.id), pullIndiaMart(from.id)])).sort()).toEqual([0, 1]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.stubGlobal("fetch", reply({ CODE: 401 }));
    await pullIndiaMart(from.id, new Date(Date.now() + 600_000));
    expect(await prisma.leadSource.findUnique({ where: { id: from.id } })).toMatchObject({ pullStatus: "KEY_REJECTED", pullNextAt: null });
    vi.unstubAllGlobals();
  });
});
