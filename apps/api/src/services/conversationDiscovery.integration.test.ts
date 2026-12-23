import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma, type Prisma } from "@nexaflow/db";
import { UserRole } from "@nexaflow/shared";
import type { RequestWithAuth } from "../middleware/auth";
import { conversationActivityConditions, conversationSearchCondition, withActiveVisualFlowFilter } from "./conversationDiscovery.service";

// This suite proves actual database predicates, not configured provider access.
// Actor lookup remains real; only the independent global channel switch is isolated.
vi.mock("./channelAvailability.service", () => ({ assertChannelAvailable: async () => undefined }));
vi.hoisted(() => { process.env.JWT_SECRET ??= "isolated-discovery-test-signing-key-only"; });
const key = `discovery-${randomUUID()}`;
const tenantId = `${key}-tenant`, foreignTenantId = `${key}-foreign`;
const agentId = `${key}-agent`, otherAgentId = `${key}-other-agent`;
const numberId = `${key}-number`, otherNumberId = `${key}-other-number`, foreignNumberId = `${key}-foreign-number`;
const conversationIds = Array.from({ length: 61 }, (_, index) => `${key}-chat-${index}`);
const now = new Date();
const actor = { tenantId, userId: agentId, userRole: UserRole.AGENT } as RequestWithAuth;
const base: Prisma.ConversationWhereInput = { tenantId, channel: "WHATSAPP", agentId, wabaNumberId: numberId };

describe.skipIf(process.env.NEXAFLOW_INBOX_DISCOVERY_DB_TEST !== "1")("Inbox discovery on isolated PostgreSQL", () => {
  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (url.hostname !== "127.0.0.1" || !/^\/nexaflow_discovery_[a-z0-9_]+$/.test(url.pathname)) throw new Error("A separate local discovery database is required.");
    for (const override of [process.env.DATABASE_URL_POOLED, process.env.DATABASE_URL_READ]) if (override && new URL(override).href !== url.href) throw new Error("Discovery database overrides must remain isolated.");
    vi.stubEnv("WHATSAPP_CALLING_ENABLED", "true");
    await prisma.tenant.createMany({ data: [{ id: tenantId, name: key, type: "BUSINESS" }, { id: foreignTenantId, name: `${key}-foreign`, type: "BUSINESS" }] });
    await prisma.user.createMany({ data: [agentId, otherAgentId].map((id, index) => ({ id, tenantId, name: `Test agent ${index}`, email: `${id}@example.test`, password: "not-a-login-password", role: "AGENT", status: "ACTIVE" })) });
    await prisma.wabaNumber.createMany({ data: [
      { id: numberId, tenantId, phoneNumberId: `${key}-phone`, wabaId: `${key}-waba`, status: "ACTIVE" },
      { id: otherNumberId, tenantId, phoneNumberId: `${key}-other-phone`, wabaId: `${key}-waba`, status: "ACTIVE" },
      { id: foreignNumberId, tenantId: foreignTenantId, phoneNumberId: `${key}-foreign-phone`, wabaId: `${key}-foreign-waba`, status: "ACTIVE" },
    ] });
    await prisma.contact.createMany({ data: conversationIds.map((_, index) => ({ id: `${key}-contact-${index}`, tenantId, name: index === 60 ? "Older target customer" : `Recent customer ${index}`, phoneNumber: `+1555${String(index).padStart(7, "0")}` })) });
    await prisma.conversation.createMany({ data: conversationIds.map((id, index) => ({ id, tenantId, contactId: `${key}-contact-${index}`, agentId, wabaNumberId: numberId, channel: "WHATSAPP", lastMessageAt: new Date(now.getTime() - index * 1000), lastInboundAt: now })) });
    await prisma.message.createMany({ data: [
      { conversationId: conversationIds[1], direction: "INBOUND", content: "A hidden campaign needle", hiddenInInbox: true },
      { conversationId: conversationIds[60], direction: "INBOUND", content: "A visible historic needle", hiddenInInbox: false },
    ] });
    await prisma.conversation.update({ where: { id: conversationIds[2] }, data: { adSourceId: "stored-ad", adSourceType: "ad" } });
    await prisma.conversation.update({ where: { id: conversationIds[3] }, data: { ctwaClid: "stored-click" } });
    await prisma.conversation.update({ where: { id: conversationIds[4] }, data: { adSourceId: "hidden-assignee-ad", agentId: otherAgentId } });
    await prisma.conversation.update({ where: { id: conversationIds[5] }, data: { adSourceId: "other-number-ad", wabaNumberId: otherNumberId } });
    await prisma.conversation.update({ where: { id: conversationIds[59] }, data: { chatbotPaused: true } });
    await prisma.conversation.update({ where: { id: conversationIds[57] }, data: { chatbotPaused: true, chatbotPausedUntil: new Date(now.getTime() - 60_000) } });
    await prisma.conversation.update({ where: { id: conversationIds[56] }, data: { chatbotPaused: true, chatbotPausedUntil: new Date(now.getTime() + 3_600_000) } });
    await prisma.flowRun.createMany({ data: [
      { tenantId, flowId: `${key}-flow`, conversationId: conversationIds[53], channel: "WHATSAPP", status: "RUNNING" },
      ...[60, 59, 57, 56].map(index => ({ tenantId, flowId: `${key}-flow`, conversationId: conversationIds[index], channel: "WHATSAPP" as const, status: "WAITING" as const })),
      { tenantId, flowId: `${key}-flow`, conversationId: conversationIds[58], channel: "WHATSAPP", status: "COMPLETED" },
      { tenantId, flowId: `${key}-flow`, conversationId: conversationIds[55], channel: "INSTAGRAM", status: "RUNNING" },
      { tenantId: foreignTenantId, flowId: `${key}-foreign-flow`, conversationId: conversationIds[54], channel: "WHATSAPP", status: "RUNNING" },
    ] });
    await prisma.whatsAppCallSession.createMany({ data: [
      ...["MISSED", "REJECTED", "FAILED", "ENDED"].map((status, index) => ({ tenantId, wabaNumberId: numberId, phoneNumberId: `${key}-phone`, wabaId: `${key}-waba`, providerCallId: `${key}-call-${index}`, conversationId: conversationIds[20 + index], status, providerEventAt: now, sdpExpiresAt: now })),
      { tenantId: foreignTenantId, wabaNumberId: foreignNumberId, phoneNumberId: `${key}-foreign-phone`, wabaId: `${key}-foreign-waba`, providerCallId: `${key}-foreign-call`, conversationId: conversationIds[24], status: "MISSED", providerEventAt: now, sdpExpiresAt: now },
    ] });
  }, 20_000);

  afterAll(async () => {
    await prisma.tenant.deleteMany({ where: { id: { in: [tenantId, foreignTenantId] } } });
    vi.unstubAllEnvs(); await prisma.$disconnect();
  });

  it("finds an older name beyond the initial fifty because the predicate precedes pagination", async () => {
    const recent = await prisma.conversation.findMany({ where: base, orderBy: { lastMessageAt: "desc" }, take: 50, select: { id: true } });
    expect(recent.some(row => row.id === conversationIds[60])).toBe(false);
    const found = await prisma.conversation.findMany({ where: { ...base, AND: [conversationSearchCondition("Older target", false)] }, orderBy: { lastMessageAt: "desc" }, take: 50, select: { id: true } });
    expect(found.map(row => row.id)).toEqual([conversationIds[60]]);
  });

  it("supports normalized phone and visible-message search without hidden campaign matches", async () => {
    const phone = await prisma.conversation.findMany({ where: { ...base, AND: [conversationSearchCondition("+1 (555) 000-0060", false)] }, select: { id: true } });
    expect(phone.map(row => row.id)).toEqual([conversationIds[60]]);
    const messages = await prisma.conversation.findMany({ where: { ...base, AND: [conversationSearchCondition("needle", false)] }, select: { id: true } });
    expect(messages.map(row => row.id)).toEqual([conversationIds[60]]);
  });

  it("intersects stored ad/click attribution with assignment and selected number", async () => {
    const activity = await conversationActivityConditions(actor, { fromAdsOnly: "true" });
    const found = await prisma.conversation.findMany({ where: { ...base, AND: activity }, select: { id: true }, orderBy: { id: "asc" } });
    expect(found.map(row => row.id).sort()).toEqual([conversationIds[2], conversationIds[3]].sort());
  });

  it("only returns unpaused active same-tenant and same-channel visual-flow state", async () => {
    const where = await withActiveVisualFlowFilter(base, tenantId, prisma);
    const found = await prisma.conversation.findMany({ where, select: { id: true } });
    expect(found.map(row => row.id).sort()).toEqual([conversationIds[53], conversationIds[57], conversationIds[60]].sort());
    expect(await prisma.conversation.count({ where })).toBe(3);
  });

  it("separates running and waiting saved flows without paused, foreign or wrong-channel rows", async () => {
    const running = await withActiveVisualFlowFilter(base, tenantId, prisma, "running");
    expect((await prisma.conversation.findMany({ where: running, select: { id: true } })).map(row => row.id)).toEqual([conversationIds[53]]);
    const waiting = await withActiveVisualFlowFilter(base, tenantId, prisma, "waiting");
    expect((await prisma.conversation.findMany({ where: waiting, select: { id: true } })).map(row => row.id).sort()).toEqual([conversationIds[57], conversationIds[60]].sort());
  });

  it("separates current indefinite and timed pauses, excluding expired pauses before pagination", async () => {
    for (const [botStatus, indices] of [["paused", [56, 59]], ["timed_pause", [56]], ["paused_until_resumed", [59]]] as const) {
      const activity = await conversationActivityConditions(actor, { botStatus });
      const found = await prisma.conversation.findMany({ where: { ...base, AND: activity }, select: { id: true }, take: 50 });
      expect(found.map(row => row.id).sort()).toEqual(indices.map(index => conversationIds[index]).sort());
      expect(await prisma.conversation.count({ where: { ...base, wabaNumberId: otherNumberId, AND: activity } })).toBe(0);
      expect(await prisma.conversation.count({ where: { ...base, agentId: otherAgentId, AND: activity } })).toBe(0);
    }
  });

  it("uses actual MISSED call status and excludes corrupt cross-tenant call links", async () => {
    const calls = await conversationActivityConditions(actor, { callsOnly: "true" });
    const all = await prisma.conversation.findMany({ where: { ...base, AND: calls }, select: { id: true } });
    expect(all.map(row => row.id).sort()).toEqual([20, 21, 22, 23].map(index => conversationIds[index]).sort());
    const missed = await conversationActivityConditions(actor, { missedCallsOnly: "true" });
    expect((await prisma.conversation.findMany({ where: { ...base, AND: missed }, select: { id: true } })).map(row => row.id)).toEqual([conversationIds[20]]);
  });

  it("intersects all supported predicates rather than unioning the accessible sets", async () => {
    const activity = await conversationActivityConditions(actor, { fromAdsOnly: "true", callsOnly: "true" });
    const where = await withActiveVisualFlowFilter({ ...base, AND: activity }, tenantId, prisma);
    expect(await prisma.conversation.count({ where })).toBe(0);
  });
});
