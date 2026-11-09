import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { ApiError, UserRole } from "@nexaflow/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { conversationViewerIds } from "../services/conversationAccess";
import { sendToConversationViewers } from "../services/pushNotification.service";
import conversations from "./conversations.routes";

const mocks = vi.hoisted(() => ({
  findConversation: vi.fn(),
  findUsers: vi.fn(),
  findAssignee: vi.fn(),
  findDevices: vi.fn(),
  send: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    conversation: { findFirst: mocks.findConversation, update: vi.fn() },
    user: { findMany: mocks.findUsers, findFirst: mocks.findAssignee },
    userDevice: { findMany: mocks.findDevices },
  },
}));
vi.mock("../middleware/auth", () => ({
  requireAuth: (_req: Request, _res: Response, next: NextFunction) => next(),
  requireTenantScope: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/conversationSend.service", () => ({ sendConversationReply: mocks.send }));
vi.mock("../services/whatsappFormSend.service", () => ({}));
vi.mock("../services/webchatStream.service", () => ({}));
vi.mock("../services/paymentInChat.service", () => ({}));
vi.mock("../services/audit.service", () => ({ logAudit: vi.fn(), extractRequestMeta: () => ({}) }));
vi.mock("../services/ai.service", () => ({}));
vi.mock("../services/agentRouter.service", () => ({}));
vi.mock("../lib/realtime", () => ({ emitToConversation: vi.fn() }));
vi.mock("../services/webhook.service", () => ({}));

const rows = [
  { id: "owned", tenantId: "tenant-a", agentId: "agent-a" },
  { id: "other-agent", tenantId: "tenant-a", agentId: "agent-b" },
  { id: "unassigned", tenantId: "tenant-a", agentId: null },
  { id: "other-tenant", tenantId: "tenant-b", agentId: "agent-a" },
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

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findConversation.mockImplementation(async ({ where }) => rows.find((row) => (
    row.id === where.id && row.tenantId === where.tenantId &&
    (where.agentId === undefined || row.agentId === where.agentId)
  )) ?? null);
});

describe("direct conversation authorization", () => {
  it.each(["other-agent", "unassigned", "other-tenant"])("hides %s from an agent", async (id) => {
    expect((await fetch(`${base}/${id}`)).status).toBe(404);
    expect((await fetch(`${base}/${id}/notes`)).status).toBe(404);
    expect((await fetch(`${base}/${id}/messages`, { method: "POST", body: "{}" })).status).toBe(404);
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("lets an agent view and send to an assigned conversation", async () => {
    mocks.send.mockResolvedValue({ message: { id: "outbound", createdAt: new Date() } });
    expect((await fetch(`${base}/owned`)).status).toBe(200);
    expect((await fetch(`${base}/owned/messages`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ body: "Hello" }),
    })).status).toBe(201);
    expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({ conversationId: "owned", tenantId: "tenant-a" }));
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
  });
});

describe("conversation notifications", () => {
  it("selects active supervisors and the assigned agent within the tenant", async () => {
    mocks.findUsers.mockResolvedValue([{ id: "lead" }, { id: "agent-a" }]);
    expect(await conversationViewerIds("tenant-a", "owned")).toEqual(["lead", "agent-a"]);
    expect(mocks.findUsers).toHaveBeenCalledWith({
      where: {
        tenantId: "tenant-a",
        status: "ACTIVE",
        OR: [
          { role: { in: [UserRole.SUPER_ADMIN, UserRole.BUSINESS_ADMIN, UserRole.TEAM_LEAD] } },
          { id: "agent-a", role: UserRole.AGENT },
        ],
      },
      select: { id: true },
    });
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
        select: { id: true, fcmToken: true },
      });
      await sendToConversationViewers("tenant-a", "other-tenant", { title: "Message", body: "Text" });
      expect(mocks.findDevices).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
