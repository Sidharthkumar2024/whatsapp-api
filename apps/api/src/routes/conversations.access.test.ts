import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { ApiError, UserRole } from "@nexaflow/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { conversationViewers } from "../services/conversationAccess";
import { logAudit } from "../services/audit.service";
import { emitToConversation, emitToTenant } from "../lib/realtime";
import { sendToConversationViewers } from "../services/pushNotification.service";
import * as conversationTemplates from "../services/conversationTemplate.service";
import { assertChannelAvailable, assertConversationHistoryChannelAvailable, getConversationHistoryChannelAvailability, getEffectiveChannelAvailability, isChannelAvailable } from "../services/channelAvailability.service";
import conversations from "./conversations.routes";

vi.hoisted(() => {
  process.env.JWT_SECRET ??= "local-conversation-access-test-signing-secret";
});

const setTypingThrottle = vi.hoisted(() => vi.fn());
vi.mock("../lib/redis", async (importOriginal) => ({
  ...await importOriginal<typeof import("../lib/redis")>(),
  getRedis: async () => ({ set: setTypingThrottle }),
}));

const resolveNumberCredentials = vi.hoisted(() => vi.fn());
vi.mock("../services/wabaNumber.service", async (importOriginal) => ({
  ...await importOriginal<typeof import("../services/wabaNumber.service")>(),
  resolveNumberCredentials,
}));

const mocks = vi.hoisted(() => ({
  findConversation: vi.fn(),
  listConversations: vi.fn(),
  listAgentConversations: vi.fn(),
  countConversations: vi.fn(),
  updateConversation: vi.fn(),
  findNumber: vi.fn(),
  findUsers: vi.fn(),
  findAssignee: vi.fn(),
  findDevices: vi.fn(),
  send: vi.fn(),
  listForms: vi.fn(),
  sendForm: vi.fn(),
  findLatestInbound: vi.fn(),
  markRead: vi.fn(),
  listOrders: vi.fn(),
  listAppointments: vi.fn(),
  listDeals: vi.fn(),
  updateChatbotPause: vi.fn(),
  abortChatbotRuns: vi.fn(),
  groupActiveRuns: vi.fn(),
  findNote: vi.fn(),
  deleteNote: vi.fn(),
}));

vi.mock("@nexaflow/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@nexaflow/db")>(),
  prisma: {
    $transaction: (callback: (tx: unknown) => unknown) => callback({
      conversation: { update: mocks.updateChatbotPause },
      flowRun: { updateMany: mocks.abortChatbotRuns },
    }),
    conversation: {
      findFirst: mocks.findConversation,
      findMany: mocks.listAgentConversations,
      count: mocks.countConversations,
      update: mocks.updateConversation,
    },
    flowRun: { groupBy: mocks.groupActiveRuns },
    conversationNote: { findFirst: mocks.findNote, deleteMany: mocks.deleteNote },
    message: { findFirst: mocks.findLatestInbound, updateMany: mocks.markRead },
    whatsAppForm: { findMany: mocks.listForms },
    wabaNumber: { findFirst: mocks.findNumber },
    user: { findMany: mocks.findUsers, findFirst: mocks.findAssignee },
    userDevice: { findMany: mocks.findDevices },
    order: { findMany: mocks.listOrders },
    appointment: { findMany: mocks.listAppointments },
    lead: { findMany: mocks.listDeals },
  },
  prismaRead: {
    conversation: {
      findMany: mocks.listConversations,
      count: vi.fn().mockResolvedValue(0),
    },
    flowRun: { groupBy: mocks.groupActiveRuns },
  },
}));
vi.mock("../middleware/auth", () => ({
  requireAuth: (_req: Request, _res: Response, next: NextFunction) => next(),
  requireTenantScope: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/conversationSend.service", () => ({ sendConversationReply: mocks.send }));
vi.mock("../services/whatsappFormSend.service", () => ({ sendFormMessage: mocks.sendForm }));
vi.mock("../services/webchatStream.service", () => ({}));
vi.mock("../services/paymentInChat.service", () => ({}));
vi.mock("../services/audit.service", () => ({ logAudit: vi.fn(), extractRequestMeta: () => ({}) }));
vi.mock("../services/ai.service", () => ({}));
vi.mock("../services/agentRouter.service", () => ({}));
vi.mock("../lib/realtime", () => ({ emitToConversation: vi.fn(), emitToTenant: vi.fn() }));
vi.mock("../services/webhook.service", () => ({ emitWebhookEvent: vi.fn() }));

const rows = [
  { id: "owned", tenantId: "tenant-a", agentId: "agent-a" },
  { id: "other-agent", tenantId: "tenant-a", agentId: "agent-b" },
  { id: "unassigned", tenantId: "tenant-a", agentId: null },
  { id: "other-tenant", tenantId: "tenant-b", agentId: "agent-a" },
  { id: "webchat", tenantId: "tenant-a", agentId: "agent-a" },
];

let server: Server;
let base: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, {
      tenantId: "tenant-a",
      userId: "agent-a",
      userRole: req.get("x-test-role") ?? UserRole.AGENT,
      customRole: req.get("x-test-scope") ? {
        chatScope: req.get("x-test-scope"),
        permissions: req.get("x-test-read-only") ? ["conversation:read"] : ["conversation:read", "conversation:reply"],
        maskPhone: req.get("x-test-mask") === "true",
        allowExport: true,
        signReplies: req.get("x-test-signature") === "required",
      } : null,
    });
    next();
  });
  app.use("/conversations", conversations);
  app.use((error: ApiError, _req: Request, res: Response, _next: NextFunction) => {
    res.status(error.statusCode ?? 500).json({ code: error.code });
  });
  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("HTTP fixture failed to start.");
  base = `http://127.0.0.1:${address.port}/conversations`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

it.each(["ai-summary", "ai-reply-suggest", "ai-sentiment", "ai-extract-lead", "ai-route-agent"])("keeps paid %s away from read-only members", async (path) => {
  const response = await fetch(`${base}/owned/${path}`, {
    method: "POST", headers: { "content-type": "application/json", "x-test-scope": "ALL", "x-test-read-only": "1" }, body: "{}",
  });
  expect(response.status).toBe(403);
});

describe("Inbox approved-template availability diagnostics", () => {
  it.each([
    ["", false],
    ["?explainUnavailable=1", true],
    ["?explainUnavailable=true", false],
  ])("keeps array responses and opts into connection guidance only explicitly (%s)", async (query, explainUnavailable) => {
    const list = vi.spyOn(conversationTemplates, "listInboxApprovedTemplates").mockResolvedValueOnce([]);
    try {
      const response = await fetch(`${base}/owned/approved-templates${query}`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ success: true, data: [] });
      expect(list).toHaveBeenCalledWith(expect.objectContaining({
        tenantId: "tenant-a", conversationId: "owned", actorUserId: "agent-a", actorRole: UserRole.AGENT,
      }), { explainUnavailable });
    } finally {
      list.mockRestore();
    }
  });

  it("keeps connection diagnostics behind the conversation assignment boundary", async () => {
    const list = vi.spyOn(conversationTemplates, "listInboxApprovedTemplates");
    try {
      expect((await fetch(`${base}/other-agent/approved-templates?explainUnavailable=1`)).status).toBe(404);
      expect(list).not.toHaveBeenCalled();
    } finally {
      list.mockRestore();
    }
  });
});

describe("server Inbox search and activity filters", () => {
  it("intersects search/ad/unread/status/number before pagination and cannot widen an Agent assignment", async () => {
    mocks.findNumber.mockResolvedValue({ isPrimary: false });
    const response = await fetch(`${base}?search=Asha&fromAdsOnly=true&unreadOnly=true&status=open&wabaNumberId=secondary&includePrimaryFallback=true&assignment=all&assignedAgentId=other-agent&limit=1`);
    expect(response.status).toBe(200);
    const query = mocks.listAgentConversations.mock.calls[0][0];
    expect(query).toMatchObject({ take: 2, where: { tenantId: "tenant-a", channel: "WHATSAPP", wabaNumberId: "secondary", isActive: true, pendingSince: null, messages: { some: { direction: "INBOUND", readAt: null } } } });
    expect(query.where.AND).toContainEqual({ agentId: "agent-a" });
    expect(query.where.AND).not.toContainEqual(expect.objectContaining({ agentId: "other-agent" }));
    expect(query.where.AND).toContainEqual({ channel: "WHATSAPP", OR: [{ adSourceId: { not: null } }, { ctwaClid: { not: null } }] });
    expect(query.where.AND).toContainEqual({ OR: [
      { contact: { name: { contains: "Asha", mode: "insensitive" } } },
      { contact: { phoneNumber: { contains: "Asha", mode: "insensitive" } } },
      { messages: { some: { hiddenInInbox: false, content: { contains: "Asha", mode: "insensitive" } } } },
    ] });
  });

  it("does not turn a hidden-number search into a phone inference channel", async () => {
    const headers = { "x-test-scope": "assigned", "x-test-mask": "true" };
    expect((await fetch(`${base}?search=9876543210`, { headers })).status).toBe(403);
    expect(mocks.listAgentConversations).not.toHaveBeenCalled();
    expect((await fetch(`${base}?search=Asha`, { headers })).status).toBe(200);
    expect(JSON.stringify(mocks.listAgentConversations.mock.calls[0][0].where)).not.toContain("phoneNumber");
  });

  it("refuses an unavailable call-history feature even with a forged filter parameter", async () => {
    vi.stubEnv("WHATSAPP_CALLING_ENABLED", "false");
    try {
      const response = await fetch(`${base}?missedCallsOnly=true`);
      expect(response.status).toBe(403);
      expect(mocks.listAgentConversations).not.toHaveBeenCalled();
    } finally { vi.unstubAllEnvs(); }
  });

  it("bounds Bot eligibility under every base access condition before selecting final rows", async () => {
    mocks.findNumber.mockResolvedValue({ isPrimary: false });
    mocks.listAgentConversations.mockResolvedValueOnce([{ id: "owned", channel: "WHATSAPP" }]).mockResolvedValueOnce([]);
    mocks.groupActiveRuns.mockResolvedValue([{ conversationId: "owned", channel: "WHATSAPP" }, { conversationId: "other-tenant", channel: "WHATSAPP" }]);
    const response = await fetch(`${base}?search=Asha&botActiveOnly=true&unreadOnly=true&wabaNumberId=secondary&includePrimaryFallback=true&limit=1`);
    expect(response.status).toBe(200);
    const eligible = mocks.listAgentConversations.mock.calls[0][0];
    expect(eligible).toMatchObject({ take: 5001, select: { id: true, channel: true }, where: { tenantId: "tenant-a", channel: "WHATSAPP", wabaNumberId: "secondary", messages: { some: { direction: "INBOUND", readAt: null } } } });
    expect(eligible.where.AND).toContainEqual({ agentId: "agent-a" });
    expect(mocks.groupActiveRuns).toHaveBeenCalledWith({ by: ["conversationId", "channel"], where: { tenantId: "tenant-a", conversationId: { in: ["owned"] }, status: { in: ["RUNNING", "WAITING"] } } });
    expect(mocks.listAgentConversations.mock.calls[1][0]).toMatchObject({ take: 2, where: { tenantId: "tenant-a", AND: expect.arrayContaining([{ agentId: "agent-a" }, { id: { in: ["owned"] } }]) } });
  });

  it("does not silently present a partial Bot result on overflow", async () => {
    mocks.listAgentConversations.mockResolvedValue(Array.from({ length: 5001 }, (_, index) => ({ id: `eligible-${index}`, channel: "WHATSAPP" })));
    const response = await fetch(`${base}?botActiveOnly=true&limit=1`);
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ code: "FILTER_TOO_BROAD" });
    expect(mocks.listAgentConversations).toHaveBeenCalledTimes(1);
    expect(mocks.groupActiveRuns).not.toHaveBeenCalled();
    expect(mocks.countConversations).not.toHaveBeenCalled();
  });
  it("rejects conflicting legacy and selected bot filters instead of broadening them", async () => {
    const response = await fetch(`${base}?botActiveOnly=true&botStatus=paused`);
    expect(response.status).toBe(400);
    expect(mocks.listAgentConversations).not.toHaveBeenCalled();
    expect(mocks.groupActiveRuns).not.toHaveBeenCalled();
  });
  it.each(["running", "waiting"])("keeps Agent access and pre-pagination boundaries for %s visual flows", async status => {
    mocks.listAgentConversations.mockResolvedValueOnce([{ id: "owned", channel: "WHATSAPP" }]).mockResolvedValueOnce([]);
    mocks.groupActiveRuns.mockResolvedValue([{ conversationId: "owned", channel: "WHATSAPP" }]);
    const response = await fetch(`${base}?botStatus=${status}&assignment=all&limit=1`);
    expect(response.status).toBe(200);
    expect(mocks.listAgentConversations.mock.calls[0][0].where.AND).toContainEqual({ agentId: "agent-a" });
    expect(mocks.groupActiveRuns.mock.calls[0][0].where.status).toEqual({ in: [status.toUpperCase()] });
    expect(mocks.listAgentConversations.mock.calls[1][0]).toMatchObject({ take: 2, where: { tenantId: "tenant-a", AND: expect.arrayContaining([{ agentId: "agent-a" }, { id: { in: ["owned"] } }]) } });
  });
  it.each(["paused", "timed_pause", "paused_until_resumed"])("applies %s within the original Agent boundary before page reads", async status => {
    const response = await fetch(`${base}?botStatus=${status}&assignment=all&limit=1`);
    expect(response.status).toBe(200);
    const read = mocks.listAgentConversations.mock.calls[0][0];
    expect(read).toMatchObject({ take: 2, where: { tenantId: "tenant-a", AND: expect.arrayContaining([{ agentId: "agent-a" }, expect.objectContaining({ chatbotPaused: true })]) } });
    expect(mocks.groupActiveRuns).not.toHaveBeenCalled();
  });
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listConversations.mockResolvedValue([]);
  mocks.listAgentConversations.mockResolvedValue([]);
  mocks.countConversations.mockResolvedValue(0);
  mocks.findNumber.mockResolvedValue(null);
  mocks.findLatestInbound.mockResolvedValue(null);
  mocks.markRead.mockResolvedValue({ count: 0 });
  mocks.groupActiveRuns.mockResolvedValue([]);
  mocks.findConversation.mockImplementation(async ({ where }) => {
    const row = rows.find((candidate) => (
      candidate.id === where.id && candidate.tenantId === where.tenantId &&
      (where.channel === undefined || where.channel === (candidate.id === "webchat" ? "WEBCHAT" : "WHATSAPP")) &&
      (where.agentId === undefined || candidate.agentId === where.agentId)
    ));
    return row ? { ...row, messages: [] } : null;
  });
});

describe("channel rollout restrictions", () => {
  it("suppresses disabled-channel push and realtime audiences without deleting inbound history", async () => {
    vi.mocked(isChannelAvailable).mockResolvedValueOnce(false);
    expect(await conversationViewers("tenant-a", "owned")).toEqual([]); expect(mocks.findUsers).not.toHaveBeenCalled();
  });
  it("refuses bulk read changes on a disabled WhatsApp channel", async () => {
    vi.mocked(assertChannelAvailable).mockRejectedValueOnce(new ApiError("FORBIDDEN", 403, "Channel disabled"));
    expect((await fetch(`${base}/read-all`, { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"wabaNumberId":"num1"}' })).status).toBe(403);
    expect(mocks.markRead).not.toHaveBeenCalled();
    vi.mocked(getConversationHistoryChannelAvailability).mockResolvedValueOnce({ channels: {} } as never);
    expect((await fetch(`${base}/read-all`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })).status).toBe(403);
    expect(mocks.markRead).not.toHaveBeenCalled();
  });
  it("refuses an unavailable direct conversation before sending or changing it", async () => {
    vi.mocked(assertConversationHistoryChannelAvailable).mockRejectedValueOnce(new ApiError("FORBIDDEN", 403, "Channel disabled"));
    expect((await fetch(`${base}/owned`)).status).toBe(403);
    expect(mocks.updateConversation).not.toHaveBeenCalled(); expect(mocks.send).not.toHaveBeenCalled();
  });
  it("keeps disabled channels out of all-channel queries and refuses a forced channel filter", async () => {
    vi.mocked(getConversationHistoryChannelAvailability).mockResolvedValueOnce({ channels: { WHATSAPP: true, INSTAGRAM: false, FACEBOOK: false, WEBCHAT: true, TELEGRAM: false }, updatedAt: null });
    expect((await fetch(base)).status).toBe(200);
    expect(mocks.listAgentConversations.mock.calls[0][0].where.AND).toContainEqual({ channel: { in: ["WHATSAPP", "WEBCHAT"] } });
    vi.mocked(getConversationHistoryChannelAvailability).mockResolvedValueOnce({ channels: { WHATSAPP: true, INSTAGRAM: false, FACEBOOK: true, WEBCHAT: true, TELEGRAM: false }, updatedAt: null });
    expect((await fetch(`${base}?channel=INSTAGRAM`)).status).toBe(403);
  });
});

describe("plan-excluded saved history", () => {
  it("returns history/send capabilities separately and lets the assigned Agent read saved thread/list", async () => {
    vi.mocked(getEffectiveChannelAvailability).mockResolvedValueOnce({ channels: { WHATSAPP: false, INSTAGRAM: false, FACEBOOK: false, WEBCHAT: false, TELEGRAM: false }, updatedAt: null });
    const capability = await fetch(`${base}/channels`);
    expect(capability.status).toBe(200);
    expect(await capability.json()).toMatchObject({ data: { history: { WHATSAPP: true }, sending: { WHATSAPP: false } } });
    expect((await fetch(`${base}?channel=WHATSAPP`)).status).toBe(200);
    expect((await fetch(`${base}/owned`)).status).toBe(200);
    expect((await fetch(`${base}/other-agent`)).status).toBe(404);
    vi.mocked(assertChannelAvailable).mockRejectedValueOnce(new ApiError("FORBIDDEN", 403, "Channel excluded by plan"));
    expect((await fetch(`${base}/owned/reply`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content: "Do not send" }) })).status).toBe(403);
    expect(mocks.send).not.toHaveBeenCalled();
  });
});

describe("manual reply signatures", () => {
  beforeEach(() => {
    const createdAt = new Date();
    mocks.findAssignee.mockResolvedValue({ name: "*Asha*" });
    mocks.send.mockResolvedValue({
      message: { id: "outbound", content: "Hello", createdAt },
      metaMessageId: "provider-message",
      conversation: { id: "owned", agentId: "agent-a", contactId: "contact", firstResponseSeconds: null, lastInboundAt: null },
    });
    mocks.updateConversation.mockResolvedValue({ id: "owned", agentId: "agent-a" });
  });

  it.each(["messages", "reply"])("adds the scoped author's signature to %s on opt-in", async (route) => {
    const response = await fetch(`${base}/owned/${route}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body: "Hello", includeSignature: true, authorName: "Another person" }),
    });
    expect(response.ok).toBe(true);
    expect(mocks.findAssignee).toHaveBeenCalledWith({
      where: { id: "agent-a", tenantId: "tenant-a" },
      select: { name: true },
    });
    expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({ body: "*Asha*\nHello" }));
  });

  it("keeps role-required signing on even when the Mobile client opts out", async () => {
    const role = { "x-test-scope": "assigned", "x-test-signature": "required" };
    const detail = await fetch(`${base}/owned`, { headers: role });
    expect((await detail.json()).data.signatureRequired).toBe(true);
    const reply = await fetch(`${base}/owned/messages`, {
      method: "POST",
      headers: { ...role, "Content-Type": "application/json" },
      body: JSON.stringify({ body: "Hello", includeSignature: false }),
    });
    expect(reply.status).toBe(201);
    expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({ body: "*Asha*\nHello" }));
  });

  it("does not add an optional signature to a media caption", async () => {
    const response = await fetch(`${base}/owned/reply`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body: "Caption", mediaUrl: "https://example.com/photo.jpg", mediaType: "image", includeSignature: true }),
    });
    expect(response.ok).toBe(true);
    expect(mocks.findAssignee).not.toHaveBeenCalled();
    expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({ body: "Caption" }));
  });
});

describe("number inbox routing", () => {
  it("adds WhatsApp fallback chats for the current primary while retaining tenant and agent filters", async () => {
    mocks.findNumber.mockResolvedValue({ isPrimary: true });
    const response = await fetch(`${base}?wabaNumberId=primary&includePrimaryFallback=true`);
    expect(response.status).toBe(200);
    expect(mocks.findNumber).toHaveBeenCalledWith({
      where: { id: "primary", tenantId: "tenant-a" },
      select: { isPrimary: true },
    });
    expect(mocks.listAgentConversations).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        tenantId: "tenant-a",
        channel: "WHATSAPP",
        AND: expect.arrayContaining([{ agentId: "agent-a" }, {
          OR: [
            { wabaNumberId: "primary" },
            { wabaNumberId: null, tenant: { wabaNumbers: { some: { id: "primary", isPrimary: true } } } },
          ],
        }]),
      }),
    }));
  });

  it("filters a secondary view by its exact WhatsApp number", async () => {
    mocks.findNumber.mockResolvedValue({ isPrimary: false });
    const response = await fetch(`${base}?wabaNumberId=secondary&includePrimaryFallback=true`);
    expect(response.status).toBe(200);
    expect(mocks.listAgentConversations).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: "tenant-a", channel: "WHATSAPP", wabaNumberId: "secondary" }),
    }));
  });

  it("rejects a missing or foreign number instead of showing all chats", async () => {
    const response = await fetch(`${base}?wabaNumberId=foreign&includePrimaryFallback=true`);
    expect(response.status).toBe(404);
    expect(mocks.listAgentConversations).not.toHaveBeenCalled();
  });

  it("filters unread conversations before pagination and retains number and Agent restrictions", async () => {
    mocks.findNumber.mockResolvedValue({ isPrimary: false });
    const response = await fetch(`${base}?wabaNumberId=secondary&includePrimaryFallback=true&status=open&unreadOnly=true&limit=50`);
    expect(response.status).toBe(200);
    expect(mocks.listAgentConversations).toHaveBeenCalledWith(expect.objectContaining({
      take: 51,
      where: expect.objectContaining({
        tenantId: "tenant-a",
        channel: "WHATSAPP",
        wabaNumberId: "secondary",
        isActive: true,
        pendingSince: null,
        messages: { some: { direction: "INBOUND", readAt: null } },
        AND: expect.arrayContaining([{ agentId: "agent-a" }]),
      }),
    }));
  });

  it("preserves the existing exact filter without the inbox fallback option", async () => {
    const response = await fetch(`${base}?wabaNumberId=primary`);
    expect(response.status).toBe(200);
    expect(mocks.findNumber).not.toHaveBeenCalled();
    expect(mocks.listAgentConversations).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ wabaNumberId: "primary", tenantId: "tenant-a" }),
    }));
  });
});

describe("older conversation messages", () => {
  it("preserves the access scope and orders messages with the same timestamp without skipping or leaking rows", async () => {
    const createdAt = new Date("2026-11-13T06:30:00.000Z");
    const rows = Array.from({ length: 201 }, (_, index) => ({ id: `msg-${String(201 - index).padStart(3, "0")}`, createdAt }));
    mocks.findConversation.mockResolvedValueOnce({ id: "owned" }).mockResolvedValueOnce({ id: "owned", messages: rows });
    const detail = await (await fetch(`${base}/owned`)).json();
    expect(detail.data.messages).toHaveLength(200);
    expect(detail.data.messages[0].id).toBe("msg-002");

    mocks.findConversation.mockResolvedValueOnce({ id: "owned" }).mockResolvedValueOnce({ messages: rows.slice(-1) });
    const older = await fetch(`${base}/owned/messages?before=${detail.data.olderMessagesCursor}`);
    expect(older.status).toBe(200);
    expect(await older.json()).toMatchObject({ data: { messages: [{ id: "msg-001" }], olderMessagesCursor: null } });
    expect(mocks.findConversation).toHaveBeenLastCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: "owned", tenantId: "tenant-a", agentId: "agent-a" }),
      select: { messages: expect.objectContaining({
        where: { hiddenInInbox: false, OR: [{ createdAt: { lt: createdAt } }, { createdAt, id: { lt: "msg-002" } }] },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 51,
      }) },
    }));
    expect((await fetch(`${base}/other-agent/messages?before=${detail.data.olderMessagesCursor}`)).status).toBe(404);
    expect((await fetch(`${base}/other-tenant/messages?before=${detail.data.olderMessagesCursor}`)).status).toBe(404);
    expect((await fetch(`${base}/owned/messages?before=invalid`)).status).toBe(400);
  });
});

describe("inbox assignment and status filters", () => {
  it("scopes Inbox badge totals to the tenant, current number and assigned chats", async () => {
    mocks.findNumber.mockResolvedValue({ isPrimary: true });
    mocks.countConversations.mockResolvedValueOnce(959).mockResolvedValueOnce(0).mockResolvedValueOnce(959).mockResolvedValueOnce(14);
    const response = await fetch(`${base}/counts?inbox=1&wabaNumberId=primary`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, data: { mine: 959, assigned: 959, unassigned: 0, all: 959, unread: 14 } });
    for (const [query] of mocks.countConversations.mock.calls) {
      expect(query.where).toMatchObject({
        tenantId: "tenant-a",
        channel: "WHATSAPP",
        AND: expect.arrayContaining([
          { agentId: "agent-a" },
          { OR: [{ snoozedUntil: null }, { snoozedUntil: { lte: expect.any(Date) } }] },
          { OR: [{ wabaNumberId: "primary" }, { wabaNumberId: null, tenant: { wabaNumbers: { some: { id: "primary", isPrimary: true } } } }] },
        ]),
      });
    }
    expect((await fetch(`${base}/counts?inbox=1&wabaNumberId=`)).status).toBe(400);
    mocks.findNumber.mockResolvedValue(null);
    expect((await fetch(`${base}/counts?inbox=1&wabaNumberId=foreign`)).status).toBe(404);
    expect(mocks.countConversations).toHaveBeenCalledTimes(4);
  });

  it("counts every open channel when the inbox shows all channels, and only WhatsApp for one number", async () => {
    mocks.countConversations.mockResolvedValue(1);
    expect((await fetch(`${base}/counts?inbox=1&channels=all`)).status).toBe(200);
    for (const [query] of mocks.countConversations.mock.calls) {
      expect(query.where).toMatchObject({ tenantId: "tenant-a", channel: { in: expect.arrayContaining(["WHATSAPP", "WEBCHAT"]) } });
    }
    mocks.countConversations.mockClear();
    mocks.findNumber.mockResolvedValue({ isPrimary: true });
    expect((await fetch(`${base}/counts?inbox=1&channels=all&wabaNumberId=primary`)).status).toBe(200);
    for (const [query] of mocks.countConversations.mock.calls) expect(query.where.channel).toBe("WHATSAPP");
  });

  it.each([UserRole.BUSINESS_ADMIN, UserRole.AGENT])("counts unread WhatsApp chats in the %s scope", async (role) => {
    mocks.countConversations.mockResolvedValueOnce(3);
    const response = await fetch(`${base}/unread-count`, { headers: { "x-test-role": role } });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, data: { count: 3 } });
    const [query] = mocks.countConversations.mock.calls[0]!;
    expect(query.where).toEqual({
      tenantId: "tenant-a",
      ...(role === UserRole.AGENT && { agentId: "agent-a" }),
      channel: "WHATSAPP",
      OR: [{ snoozedUntil: null }, { snoozedUntil: { lte: expect.any(Date) } }],
      messages: { some: { direction: "INBOUND", readAt: null } },
    });
  });

  it.each([["true", true], ["false", false]])("filters assigned chats with isActive=%s before taking the page", async (status, isActive) => {
    const response = await fetch(`${base}?assignment=assigned&isActive=${status}&limit=50`, {
      headers: { "x-test-role": UserRole.BUSINESS_ADMIN },
    });
    expect(response.status).toBe(200);
    expect(mocks.listConversations).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: "tenant-a", agentId: { not: null }, isActive }),
      take: 51,
    }));
  });

  it.each(["assigned", "unassigned"])("keeps the Agent's own scope when requesting %s", async (assignment) => {
    const response = await fetch(`${base}?assignment=${assignment}&isActive=false`);
    expect(response.status).toBe(200);
    expect(mocks.listConversations).not.toHaveBeenCalled();
    expect(mocks.listAgentConversations).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: "tenant-a", isActive: false, AND: expect.arrayContaining([{ agentId: "agent-a" }]) }),
    }));
    // The assignment filter may not replace the Agent's own scope.
    expect(mocks.listAgentConversations.mock.calls[0][0].where.agentId).not.toBeNull();
  });

  it("combines the selected member with number, tenant and custom chat scope before pagination", async () => {
    mocks.findNumber.mockResolvedValue({ isPrimary: false });
    const response = await fetch(`${base}?assignment=assigned&assignedAgentId=agent-b&wabaNumberId=line-b&includePrimaryFallback=true`, {
      headers: { "x-test-role": UserRole.TEAM_LEAD, "x-test-scope": "assigned" },
    });
    expect(response.status).toBe(200);
    expect(mocks.listConversations).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        tenantId: "tenant-a", agentId: { not: null }, channel: "WHATSAPP", wabaNumberId: "line-b",
        AND: expect.arrayContaining([{ agentId: "agent-a" }, { agentId: "agent-b", agent: { tenantId: "tenant-a" } }]),
      }),
      take: 26,
    }));
  });

  it("does not let an Agent use a named member filter", async () => {
    const response = await fetch(`${base}?assignedAgentId=agent-b`);
    expect(response.status).toBe(200);
    expect(mocks.listConversations).not.toHaveBeenCalled();
    expect(mocks.listAgentConversations.mock.calls[0][0].where.AND).toEqual(expect.arrayContaining([{ agentId: "agent-a" }]));
    expect(JSON.stringify(mocks.listAgentConversations.mock.calls[0][0].where)).not.toContain("agent-b");
  });
});

describe("direct conversation authorization", () => {
  it.each(["other-agent", "unassigned", "other-tenant"])("hides %s from an agent", async (id) => {
    expect((await fetch(`${base}/${id}`)).status).toBe(404);
    expect((await fetch(`${base}/${id}/notes`)).status).toBe(404);
    expect((await fetch(`${base}/${id}/messages`, { method: "POST", body: "{}" })).status).toBe(404);
    expect((await fetch(`${base}/${id}/published-forms`)).status).toBe(404);
    expect((await fetch(`${base}/${id}/send-form`, { method: "POST", body: "{}" })).status).toBe(404);
    expect((await fetch(`${base}/${id}/read`, { method: "POST" })).status).toBe(404);
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.listForms).not.toHaveBeenCalled();
    expect(mocks.sendForm).not.toHaveBeenCalled();
    expect(mocks.markRead).not.toHaveBeenCalled();
  });

  it("lets an agent view and send to an assigned conversation", async () => {
    const sentAt = new Date();
    mocks.send.mockResolvedValue({ message: { id: "outbound", createdAt: sentAt },
      conversation: { firstResponseSeconds: null, lastInboundAt: new Date(sentAt.getTime() - 90_000) } });
    expect((await fetch(`${base}/owned`)).status).toBe(200);
    expect((await fetch(`${base}/owned/messages`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ body: "Hello" }),
    })).status).toBe(201);
    expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({ conversationId: "owned", tenantId: "tenant-a" }));
    // A text reply stops the response timer and clears the breach.
    expect(mocks.updateConversation).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ firstResponseSeconds: 90, slaBreachedAt: null, lastOutboundAt: sentAt }),
    }));
  });

  it.each([UserRole.AGENT, UserRole.TEAM_LEAD])("lets %s pick and send a published form from the open WhatsApp conversation", async (role) => {
    const forms = [{ id: "form-a", name: "Service feedback" }];
    mocks.listForms.mockResolvedValue(forms);
    mocks.sendForm.mockResolvedValue({ message: { id: "form-message" } });
    const headers = { "x-test-role": role, "content-type": "application/json" };
    const list = await fetch(`${base}/owned/published-forms`, { headers });
    expect(list.status).toBe(200);
    expect((await list.json()).data).toEqual(forms);
    expect(mocks.listForms).toHaveBeenCalledWith({
      where: { tenantId: "tenant-a", status: "PUBLISHED", metaFlowId: { not: null } },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    });

    const sent = await fetch(`${base}/owned/send-form`, {
      headers, method: "POST", body: JSON.stringify({ formId: "form-a" }),
    });
    expect(sent.status).toBe(201);
    expect(mocks.sendForm).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: "tenant-a", conversationId: "owned", formId: "form-a", actorUserId: "agent-a",
    }));
  });

  it("hides published form choices on a non-WhatsApp conversation", async () => {
    expect((await fetch(`${base}/webchat/published-forms`)).status).toBe(404);
    expect(mocks.listForms).not.toHaveBeenCalled();
  });

  it("preserves in-tenant supervisor visibility including unassigned threads", async () => {
    const options = { headers: { "x-test-role": UserRole.TEAM_LEAD } };
    expect((await fetch(`${base}/other-agent`, options)).status).toBe(200);
    expect((await fetch(`${base}/unassigned`, options)).status).toBe(200);
    expect((await fetch(`${base}/other-tenant`, options)).status).toBe(404);
  });

  it("does not let an agent assign their own conversation to a foreign tenant user", async () => {
    const agentId = `c${"a".repeat(24)}`;
    mocks.findAssignee.mockResolvedValue(null);
    const response = await fetch(`${base}/owned/assign`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ agentId }),
    });
    expect(response.status).toBe(404);
    expect(mocks.findAssignee).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: agentId, tenantId: "tenant-a" }),
    }));
    expect(emitToTenant).not.toHaveBeenCalled();
  });

  it.each([`c${"b".repeat(24)}`, null])("refreshes the tenant inbox after changing the assignee to %s", async (agentId) => {
    mocks.findAssignee.mockResolvedValue({ id: agentId });
    mocks.updateConversation.mockResolvedValueOnce({ id: "owned", tenantId: "tenant-a", agentId });

    const response = await fetch(`${base}/owned/assign`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-test-role": UserRole.BUSINESS_ADMIN },
      body: JSON.stringify({ agentId }),
    });

    expect(response.status).toBe(200);
    expect(mocks.updateConversation).toHaveBeenCalledWith({
      where: { id: "owned", tenantId: "tenant-a" },
      data: { agentId },
    });
    expect(emitToTenant).toHaveBeenCalledTimes(1);
    expect(emitToTenant).toHaveBeenCalledWith("tenant-a", "conversation:assigned", {});
  });
});

describe("customer activity", () => {
  it("scopes all three record types to the selected conversation's contact and tenant", async () => {
    mocks.findConversation.mockResolvedValue({ contactId: "contact-a" });
    mocks.listOrders.mockResolvedValue([{ id: "order-a" }]);
    mocks.listAppointments.mockResolvedValue([{ id: "appointment-a" }]);
    mocks.listDeals.mockResolvedValue([{ id: "deal-a" }]);
    const response = await fetch(`${base}/owned/customer-activity`, { headers: { "x-test-role": UserRole.BUSINESS_ADMIN } });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, data: { orders: [{ id: "order-a" }], appointments: [{ id: "appointment-a" }], deals: [{ id: "deal-a" }] } });
    expect(mocks.findConversation).toHaveBeenCalledWith({ where: { id: "owned", tenantId: "tenant-a" }, select: { contactId: true } });
    for (const list of [mocks.listOrders, mocks.listAppointments, mocks.listDeals]) {
      expect(list).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: "tenant-a", contactId: "contact-a" }, take: 3 }));
    }
  });

  it("withholds orders from a team lead and denies the endpoint to an agent", async () => {
    const agent = await fetch(`${base}/owned/customer-activity`);
    expect(agent.status).toBe(403);
    expect(mocks.listAppointments).not.toHaveBeenCalled();
    mocks.findConversation.mockResolvedValue({ contactId: "contact-a" });
    mocks.listAppointments.mockResolvedValue([]);
    mocks.listDeals.mockResolvedValue([]);
    const lead = await fetch(`${base}/owned/customer-activity`, { headers: { "x-test-role": UserRole.TEAM_LEAD } });
    expect(await lead.json()).toEqual({ success: true, data: { orders: null, appointments: [], deals: [] } });
    expect(mocks.listOrders).not.toHaveBeenCalled();
  });
});

describe("WhatsApp conversation chatbot pause", () => {
  function updatePause(id: string, paused: boolean, role = UserRole.AGENT, forMinutes?: number) {
    return fetch(`${base}/${id}/chatbot-pause`, {
      method: "PATCH", headers: { "content-type": "application/json", "x-test-role": role },
      body: JSON.stringify({ paused, forMinutes }),
    });
  }

  it("pauses for a set time when asked, so the pause ends on its own", async () => {
    const until = new Date(Date.now() + 120 * 60_000);
    mocks.updateChatbotPause.mockResolvedValueOnce({
      id: "owned", channel: "WHATSAPP", chatbotPaused: true, chatbotPausedUntil: until, contactId: "contact-a", isActive: true, wabaNumberId: null, wabaNumber: null,
    });
    const res = await updatePause("owned", true, UserRole.AGENT, 120);
    expect(res.status).toBe(200);
    const data = mocks.updateChatbotPause.mock.calls[0][0].data;
    expect(data.chatbotPaused).toBe(true);
    expect(Math.abs(data.chatbotPausedUntil.getTime() - until.getTime())).toBeLessThan(5_000);
    // Under five minutes is refused before anything is written.
    expect((await updatePause("owned", true, UserRole.AGENT, 1)).status).not.toBe(200);
    expect(mocks.updateChatbotPause).toHaveBeenCalledTimes(1);
  });

  it("lets the assigned agent pause and resume with scoped writes and cancels only pending runs on pause", async () => {
    const chat = { id: "owned", channel: "WHATSAPP", contactId: "contact-a", isActive: true, wabaNumberId: null, wabaNumber: null };
    mocks.updateChatbotPause.mockResolvedValueOnce({ ...chat, chatbotPaused: true })
      .mockResolvedValueOnce({ ...chat, chatbotPaused: false });
    const paused = await updatePause("owned", true);
    expect(paused.status).toBe(200);
    expect((await paused.json()).data).toEqual({ id: "owned", chatbotPaused: true });
    expect(mocks.updateChatbotPause).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "owned", tenantId: "tenant-a", contact: { tenantId: "tenant-a" }, channel: { in: ["WHATSAPP", "INSTAGRAM", "FACEBOOK", "WEBCHAT"] }, agentId: "agent-a" },
      data: { chatbotPaused: true, chatbotPausedUntil: null },
    }));
    expect(mocks.abortChatbotRuns).toHaveBeenCalledWith({
      where: {
        tenantId: "tenant-a", status: { in: ["RUNNING", "WAITING"] },
        OR: [{ conversationId: "owned" }, { conversationId: null, contactId: "contact-a" }],
      },
      data: expect.objectContaining({ status: "ABORTED", resumeAt: null, completedAt: expect.any(Date) }),
    });
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({ newValues: { chatbotPaused: true } }));
    expect(emitToConversation).toHaveBeenCalledWith("tenant-a", "owned", "conversation:updated", { conversationId: "owned", chatbotPaused: true });
    const resumed = await updatePause("owned", false);
    expect(resumed.status).toBe(200);
    expect((await resumed.json()).data).toEqual({ id: "owned", chatbotPaused: false });
    expect(mocks.abortChatbotRuns).toHaveBeenCalledTimes(1);
  });

  it("rejects other assignments, other tenants and a reassignment during the guarded write", async () => {
    for (const id of ["other-agent", "unassigned", "other-tenant"]) {
      expect((await updatePause(id, true)).status).toBe(404);
    }
    expect(mocks.updateChatbotPause).not.toHaveBeenCalled();
    mocks.updateChatbotPause.mockRejectedValueOnce(Object.assign(new Error("Record disappeared"), { code: "P2025" }));
    expect((await updatePause("owned", true)).status).toBe(404);
    expect(mocks.abortChatbotRuns).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
  });

  it("keeps a secondary-number pause limited to runs for that conversation", async () => {
    mocks.updateChatbotPause.mockResolvedValueOnce({
      id: "owned", channel: "WHATSAPP", chatbotPaused: true, contactId: "contact-a", isActive: true,
      wabaNumberId: "secondary", wabaNumber: { tenantId: "tenant-a", isPrimary: false },
    });
    expect((await updatePause("owned", true)).status).toBe(200);
    expect(mocks.abortChatbotRuns).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ OR: [{ conversationId: "owned" }] }),
    }));
  });

  it.each(["INSTAGRAM", "FACEBOOK", "WEBCHAT"])("lets an assigned agent pause %s without aborting WhatsApp flows", async channel => {
    mocks.updateChatbotPause.mockResolvedValueOnce({ id: "owned", channel, chatbotPaused: true, chatbotPausedUntil: null, contactId: "contact-a", isActive: true, wabaNumberId: null, wabaNumber: null });
    expect((await updatePause("owned", true)).status).toBe(200);
    expect(mocks.updateChatbotPause).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: "tenant-a", agentId: "agent-a", contact: { tenantId: "tenant-a" } }) }));
    expect(mocks.abortChatbotRuns).toHaveBeenCalledExactlyOnceWith({
      where: { tenantId: "tenant-a", conversationId: "owned", channel, status: { in: ["RUNNING", "WAITING"] } },
      data: expect.objectContaining({ status: "ABORTED", nativeExecutionToken: null, resumeAt: null }),
    });
  });
});

describe("app-local conversation read state", () => {
  it("selects the newest message window and returns it in display order", async () => {
    const latest = [{ id: "later" }, { id: "earlier" }];
    mocks.findConversation.mockResolvedValueOnce({ id: "owned" }).mockResolvedValueOnce({ id: "owned", messages: latest });
    const response = await fetch(`${base}/owned`);
    expect(response.status).toBe(200);
    expect((await response.json()).data.messages).toEqual([{ id: "earlier" }, { id: "later" }]);
    expect(mocks.findConversation).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { id: "owned", tenantId: "tenant-a", agentId: "agent-a" },
      include: expect.objectContaining({ messages: expect.objectContaining({
        take: 201, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      }) }),
    }));
  });

  it("limits a bulk read to assigned chats on an authorized number before the request cutoff", async () => {
    mocks.findNumber.mockResolvedValueOnce({ isPrimary: false });
    mocks.markRead.mockResolvedValueOnce({ count: 3 });
    const readAll = (wabaNumberId: string) => fetch(`${base}/read-all`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ wabaNumberId }),
    });
    const response = await readAll("secondary");
    expect(response.status).toBe(200);
    expect((await response.json()).data).toEqual({ markedRead: 3 });
    expect(mocks.markRead).toHaveBeenCalledWith({
      where: {
        direction: "INBOUND", readAt: null, createdAt: { lte: expect.any(Date) },
        conversation: {
          tenantId: "tenant-a", channel: "WHATSAPP", wabaNumberId: "secondary",
          AND: [{ OR: [{ snoozedUntil: null }, { snoozedUntil: { lte: expect.any(Date) } }] }, { agentId: "agent-a" }],
        },
      },
      data: { readAt: expect.any(Date) },
    });
    expect(emitToTenant).toHaveBeenCalledWith("tenant-a", "conversation:updated", {});
    expect((await readAll("foreign")).status).toBe(404);
    expect(mocks.markRead).toHaveBeenCalledOnce();
  });

  it("sends an opt-in read receipt using the receiving number", async () => {
    mocks.findConversation.mockReset();
    mocks.findLatestInbound.mockReset();
    mocks.markRead.mockReset();
    mocks.findConversation.mockResolvedValueOnce({ id: "owned" }).mockResolvedValueOnce({
      id: "owned", channel: "WHATSAPP", wabaNumber: { id: "number-b", readReceiptsOnOpen: true },
    });
    mocks.findLatestInbound.mockResolvedValueOnce({ metaMessageId: "wamid.fixture" });
    mocks.markRead.mockResolvedValueOnce({ count: 1 });
    resolveNumberCredentials.mockResolvedValueOnce({ status: "ACTIVE", phoneNumberId: "456", accessToken: "fixture" });
    const originalFetch = globalThis.fetch;
    const provider = vi.fn(async () => Response.json({ success: true }));
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation((input, options) =>
      String(input).startsWith(base) ? originalFetch(input, options) : provider());
    try {
      expect((await fetch(`${base}/owned/read`, { method: "POST" })).status).toBe(200);
      await vi.waitFor(() => expect(provider).toHaveBeenCalledOnce());
      expect(resolveNumberCredentials).toHaveBeenCalledWith("tenant-a", "number-b");
      expect(fetchSpy).toHaveBeenCalledWith(expect.stringMatching(/456\/messages$/), expect.objectContaining({
        body: JSON.stringify({ messaging_product: "whatsapp", status: "read", message_id: "wamid.fixture" }),
      }));
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("sends a typing indicator from the receiving number and throttles a repeat", async () => {
    const chat = { channel: "WHATSAPP", lastInboundAt: new Date(),
      wabaNumber: { id: "number-b", readReceiptsOnOpen: true, typingIndicatorEnabled: true } };
    mocks.findConversation.mockReset();
    mocks.findConversation.mockResolvedValueOnce({ id: "owned" }).mockResolvedValueOnce(chat)
      .mockResolvedValueOnce({ id: "owned" }).mockResolvedValueOnce(chat);
    mocks.findLatestInbound.mockResolvedValueOnce({ metaMessageId: "wamid.fixture" });
    setTypingThrottle.mockResolvedValueOnce("OK").mockResolvedValueOnce(null);
    resolveNumberCredentials.mockResolvedValueOnce({ status: "ACTIVE", phoneNumberId: "456", accessToken: "fixture" });
    const originalFetch = globalThis.fetch;
    const provider = vi.fn(async (_input: unknown, _options: unknown) => Response.json({ success: true }));
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation((input, options) =>
      String(input).startsWith(base) ? originalFetch(input, options) : provider(input, options));
    try {
      expect((await fetch(`${base}/owned/typing`, { method: "POST" })).status).toBe(204);
      await vi.waitFor(() => expect(provider).toHaveBeenCalledWith(
        expect.stringMatching(/456\/messages$/), expect.objectContaining({
          body: JSON.stringify({ messaging_product: "whatsapp", status: "read", message_id: "wamid.fixture", typing_indicator: { type: "text" } }),
        }),
      ));
      expect((await fetch(`${base}/owned/typing`, { method: "POST" })).status).toBe(204);
      expect(setTypingThrottle).toHaveBeenCalledTimes(2);
      expect(provider).toHaveBeenCalledOnce();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("marks only unread inbound messages within the Agent assignment and tenant", async () => {
    mocks.markRead.mockResolvedValue({ count: 2 });
    const response = await fetch(`${base}/owned/read`, { method: "POST" });

    expect(response.status).toBe(200);
    expect((await response.json()).data).toEqual({ conversationId: "owned", markedRead: 2 });
    expect(mocks.markRead).toHaveBeenCalledWith({
      where: {
        conversationId: "owned", direction: "INBOUND", readAt: null,
        createdAt: { lte: expect.any(Date) },
        conversation: { tenantId: "tenant-a", agentId: "agent-a" },
      },
      data: { readAt: expect.any(Date) },
    });
    expect(logAudit).toHaveBeenCalledOnce();
    expect(emitToConversation).toHaveBeenCalledOnce();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("keeps the write from touching a chat reassigned after the access checks", async () => {
    mocks.markRead.mockImplementationOnce(async ({ where }) => ({
      count: where.conversation?.agentId === "agent-a" ? 0 : 1,
    }));
    const response = await fetch(`${base}/owned/read`, { method: "POST" });

    expect(response.status).toBe(200);
    expect((await response.json()).data.markedRead).toBe(0);
    expect(logAudit).not.toHaveBeenCalled();
    expect(emitToConversation).not.toHaveBeenCalled();
  });

  it("marks only the newest inbound message unread for the assigned Agent", async () => {
    const readAt = new Date("2026-11-10T01:00:00Z");
    mocks.findLatestInbound.mockResolvedValue({ id: "inbound", readAt });
    mocks.markRead.mockResolvedValue({ count: 1 });
    const scope = { conversationId: "owned", direction: "INBOUND", conversation: { tenantId: "tenant-a", agentId: "agent-a" } };

    expect((await fetch(`${base}/owned/unread`, { method: "POST" })).status).toBe(200);
    expect(mocks.findLatestInbound).toHaveBeenCalledWith(expect.objectContaining({
      where: scope, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    }));
    expect(mocks.markRead).toHaveBeenCalledWith({ where: { ...scope, id: "inbound", readAt }, data: { readAt: null } });
    expect(logAudit).toHaveBeenCalledOnce();
    expect(emitToConversation).toHaveBeenCalledWith("tenant-a", "owned", "conversation:updated", { conversationId: "owned" });

    mocks.findLatestInbound.mockResolvedValue({ id: "inbound", readAt: null });
    expect((await fetch(`${base}/owned/unread`, { method: "POST" })).status).toBe(200);
    expect((await fetch(`${base}/other-agent/unread`, { method: "POST" })).status).toBe(404);
    expect((await fetch(`${base}/other-tenant/unread`, { method: "POST" })).status).toBe(404);
    expect(mocks.markRead).toHaveBeenCalledOnce();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("returns a conflict when the Agent loses the chat before marking it unread", async () => {
    mocks.findLatestInbound.mockResolvedValue({ id: "inbound", readAt: new Date("2026-11-10T01:00:00Z") });
    expect((await fetch(`${base}/owned/unread`, { method: "POST" })).status).toBe(409);
    expect(logAudit).not.toHaveBeenCalled();
    expect(emitToConversation).not.toHaveBeenCalled();
  });
});

describe("conversation notifications", () => {
  it("selects active supervisors and the assigned agent within the tenant", async () => {
    mocks.findUsers.mockResolvedValue([{ id: "lead" }, { id: "agent-a" }]);
    expect(await conversationViewers("tenant-a", "owned")).toEqual([{ id: "lead", maskPhone: false }, { id: "agent-a", maskPhone: false }]);
    expect(mocks.findUsers).toHaveBeenCalledWith({
      where: {
        tenantId: "tenant-a",
        status: "ACTIVE",
        OR: [
          { role: { in: [UserRole.SUPER_ADMIN, UserRole.BUSINESS_ADMIN, UserRole.TEAM_LEAD] } },
          { id: "agent-a", role: UserRole.AGENT },
        ],
      },
      select: { id: true, role: true, assignedTeamId: true, customRole: { select: { tenantId: true, permissions: true, chatScope: true, numberIds: true, maskPhone: true } } },
    });
  });

  it("excludes roles without chat read permission and records phone masking for permitted members", async () => {
    const customRole = { tenantId: "tenant-a", permissions: ["conversation:read"], chatScope: "all", numberIds: [], maskPhone: true };
    mocks.findUsers.mockResolvedValue([
      { id: "no-read", role: UserRole.TEAM_LEAD, customRole: { ...customRole, permissions: [] } },
      { id: "other-tenant", role: UserRole.TEAM_LEAD, customRole: { ...customRole, tenantId: "tenant-b" } },
      { id: "lead", role: UserRole.TEAM_LEAD, customRole },
      { id: "owner", role: UserRole.BUSINESS_ADMIN, customRole: null },
    ]);
    expect(await conversationViewers("tenant-a", "owned")).toEqual([{ id: "lead", maskPhone: true }, { id: "owner", maskPhone: false }]);
  });

  it("uses only supervisor devices for unassigned threads and rejects foreign conversation IDs", async () => {
    mocks.findUsers.mockResolvedValue([{ id: "lead" }]);
    mocks.findDevices.mockResolvedValue([]);
    vi.stubEnv("FIREBASE_SERVICE_ACCOUNT_JSON", "");
    try {
      await sendToConversationViewers("tenant-a", "unassigned", { title: "Message", body: "Text" });
      expect(mocks.findUsers.mock.calls[0][0].where.OR).toHaveLength(1);
      expect(mocks.findDevices).toHaveBeenCalledWith({
        where: { tenantId: "tenant-a", userId: { in: ["lead"] } },
        select: { id: true, fcmToken: true, platform: true, userId: true, platformSessionId: true },
      });
      await sendToConversationViewers("tenant-a", "other-tenant", { title: "Message", body: "Text" });
      expect(mocks.findDevices).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("team lead with a custom role limited to assigned chats (ADR-073/087)", () => {
  const lead = { "x-test-role": UserRole.TEAM_LEAD, "x-test-scope": "assigned" };
  it("can't open another member's chat by id", async () => {
    expect((await fetch(`${base}/other-agent`, { headers: lead })).status).toBe(404);
    expect((await fetch(`${base}/other-agent/notes`, { headers: lead })).status).toBe(404);
  });
  it("keeps own-chat scope when the list asks for unassigned chats", async () => {
    expect((await fetch(`${base}?assignment=unassigned`, { headers: lead })).status).toBe(200);
    const where = mocks.listConversations.mock.calls[0]?.[0].where ?? mocks.listAgentConversations.mock.calls[0][0].where;
    expect(where.agentId).toBeNull();
    expect(where.AND).toEqual(expect.arrayContaining([{ agentId: "agent-a" }]));
  });
});

// These regression fixtures model an enabled channel rollout; dedicated rollout tests cover denial.
vi.mock("../services/channelAvailability.service", () => ({
  SUPPORTED_INBOX_CHANNELS: ["WHATSAPP", "INSTAGRAM", "FACEBOOK", "WEBCHAT"],
  assertConversationHistoryChannelAvailable: vi.fn(async () => {}),
  getConversationHistoryChannelAvailability: vi.fn(async () => ({ channels: { WHATSAPP: true, INSTAGRAM: true, FACEBOOK: true, WEBCHAT: true, TELEGRAM: false }, updatedAt: null })),
  assertChannelAvailable: vi.fn(async () => {}), isChannelAvailable: vi.fn(async () => true),
  getEffectiveChannelAvailability: vi.fn(async () => ({ channels: { WHATSAPP: true, INSTAGRAM: true, FACEBOOK: true, WEBCHAT: true, TELEGRAM: false }, updatedAt: null })),
}));

describe("deleting an internal note", () => {
  const remove = (role: UserRole) => fetch(`${base}/owned/notes/note-1`, { method: "DELETE", headers: { "x-test-role": role } });

  it("lets an agent delete only their own notes, and records it", async () => {
    mocks.findNote.mockResolvedValue({ id: "note-1", conversationId: "owned", authorId: "agent-b" });
    expect((await remove(UserRole.AGENT)).status).toBe(403);
    expect(mocks.deleteNote).not.toHaveBeenCalled();
    mocks.findNote.mockResolvedValue({ id: "note-1", conversationId: "owned", authorId: "agent-a" });
    expect((await remove(UserRole.AGENT)).status).toBe(200);
    expect(mocks.deleteNote).toHaveBeenCalledWith({ where: { id: "note-1", tenantId: "tenant-a" } });
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({ action: "DELETE", resource: "ConversationNote" }));
  });

  it("lets an admin delete a teammate's note", async () => {
    mocks.findNote.mockResolvedValue({ id: "note-1", conversationId: "owned", authorId: "agent-b" });
    expect((await remove(UserRole.BUSINESS_ADMIN)).status).toBe(200);
  });
});
