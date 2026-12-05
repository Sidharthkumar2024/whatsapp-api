import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { ApiError, Permissions, UserRole } from "@nexaflow/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import router from "./automation-rules.routes";

const mocks = vi.hoisted(() => ({ findRule: vi.fn(), findConversation: vi.fn(), updateConversation: vi.fn(), sendReply: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: {
  automationRule: { findFirst: mocks.findRule },
  conversation: { findFirst: mocks.findConversation, update: mocks.updateConversation },
} }));
vi.mock("../middleware/auth", () => ({
  requireAuth: (_req: Request, _res: Response, next: NextFunction) => next(),
  requireTenantScope: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/conversationSend.service", () => ({ sendConversationReply: mocks.sendReply }));

let server: Server;
let url: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json(), (req, _res, next) => {
    const access = req.get("x-test-access");
    Object.assign(req, {
      tenantId: "tenant-a",
      userId: "owner",
      userRole: UserRole.BUSINESS_ADMIN,
      customRole: access === "all" ? null : {
        permissions: access === "no-inbox" ? [Permissions.TEAM_MANAGE] : [Permissions.TEAM_MANAGE, Permissions.CONVERSATION_READ],
        chatScope: "assigned",
        numberIds: ["number-a"],
      },
    });
    next();
  });
  app.use("/automation-rules", router);
  app.use((error: ApiError, _req: Request, res: Response, _next: NextFunction) => {
    res.status(error.statusCode ?? 500).json({ error: error.message });
  });
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Automation HTTP fixture did not start.");
  url = `http://127.0.0.1:${address.port}/automation-rules/rule-a/test`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const scope = { AND: [
  { agentId: "owner" },
  { channel: { not: "TELEGRAM" }, OR: [
    { wabaNumberId: { in: ["number-a"] } },
    { wabaNumberId: null, tenant: { wabaNumbers: { some: { id: { in: ["number-a"] }, isPrimary: true } } } },
  ] },
] };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.findRule.mockResolvedValue({ conditions: [], actions: [
    { type: "ADD_LABEL", value: "priority" }, { type: "SEND_MESSAGE", value: "Thanks for reaching out." },
  ] });
  mocks.findConversation.mockImplementation(async ({ where }) => {
    if (where.tenantId !== "tenant-a" || where.id === "foreign-tenant") return null;
    if (where.id === "telegram-primary" && where.AND?.some((condition: { channel?: { not?: string } }) => condition.channel?.not === "TELEGRAM")) return null;
    const restricted = where.id === "wrong-number" || where.id === "wrong-assignment";
    if (restricted && where.AND) return null;
    return { id: where.id, labels: [], agentId: "owner", teamId: null, contactId: "contact-a", isActive: true };
  });
});

function testRule(conversationId: string, apply?: boolean, access = "scoped") {
  return fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Test-Access": access },
    body: JSON.stringify({ conversationId, apply }),
  });
}

describe("automation rule test conversation permissions", () => {
  it.each(["wrong-number", "wrong-assignment", "foreign-tenant", "telegram-primary"])("conceals a restricted %s conversation for preview and apply", async (id) => {
    for (const apply of [false, true]) {
      const response = await testRule(id, apply);
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: "Conversation not found." });
    }
    expect(mocks.findConversation).toHaveBeenCalledWith(expect.objectContaining({ where: { id, tenantId: "tenant-a", ...scope } }));
    expect(mocks.updateConversation).not.toHaveBeenCalled();
    expect(mocks.sendReply).not.toHaveBeenCalled();
  });

  it("requires Inbox read permission independently of team management", async () => {
    expect((await testRule("allowed-chat", false, "no-inbox")).status).toBe(403);
    expect(mocks.findConversation).not.toHaveBeenCalled();
  });

  it("preserves dry-run and explicit apply for an authorized conversation", async () => {
    const preview = await testRule("allowed-chat");
    expect(preview.status).toBe(200);
    expect(await preview.json()).toMatchObject({ data: { matched: true, conversationUpdated: false, messagesSent: 0 } });
    expect(mocks.updateConversation).not.toHaveBeenCalled();
    expect(mocks.sendReply).not.toHaveBeenCalled();

    const applied = await testRule("allowed-chat", true);
    expect(applied.status).toBe(200);
    expect(await applied.json()).toMatchObject({ data: { matched: true, conversationUpdated: true, messagesSent: 1 } });
    expect(mocks.updateConversation).toHaveBeenCalledWith({
      where: { id: "allowed-chat", tenantId: "tenant-a", ...scope }, data: { labels: ["priority"] },
    });
  });

  it("keeps the tenant constraint for an unrestricted owner", async () => {
    expect((await testRule("allowed-chat", false, "all")).status).toBe(200);
    expect(mocks.findConversation).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "allowed-chat", tenantId: "tenant-a" } }));
  });
});
