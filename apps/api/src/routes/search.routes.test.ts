import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { ApiError, UserRole } from "@nexaflow/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import searchRouter from "./search.routes";

const mocks = vi.hoisted(() => ({
  findContacts: vi.fn(),
  findMessages: vi.fn(),
  searchContacts: vi.fn(),
  searchMessages: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({ prisma: {
  contact: { findMany: mocks.findContacts },
  message: { findMany: mocks.findMessages },
} }));
vi.mock("../middleware/auth", () => ({
  requireAuth: (_req: Request, _res: Response, next: NextFunction) => next(),
  requireTenantScope: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/search.service", () => ({ searchContactIds: mocks.searchContacts, searchMessages: mocks.searchMessages }));

const tenantId = "tenant-a";
const otherTenant = "tenant-b";
const agentId = "agent-a";
const contact = { id: "contact-a", name: "Asha", phoneNumber: "+911234567890" };
const createdAt = new Date("2026-11-01T12:00:00.000Z");
const resultRow = (id: string, tenant: string, assignee: string | null, contactTenant = tenant) => ({
  id,
  content: `${id} current message`,
  createdAt,
  conversation: { id: `conversation-${id}`, tenantId: tenant, agentId: assignee, contact: { ...contact, tenantId: contactTenant } },
});
const messageRows = [
  resultRow("owned", tenantId, agentId),
  resultRow("same-tenant", tenantId, "agent-b"),
  resultRow("unassigned", tenantId, null),
  resultRow("other-tenant", otherTenant, agentId),
  resultRow("wrong-contact-tenant", tenantId, agentId, otherTenant),
  resultRow("second-owned", tenantId, agentId),
];
const rankedHitIds = ["same-tenant", "second-owned", "deleted", "owned", "unassigned", "other-tenant", "wrong-contact-tenant"];

let server: Server;
let base: string;

beforeAll(async () => {
  const app = express();
  app.use((req, _res, next) => {
    Object.assign(req, { tenantId, userId: agentId, userRole: req.get("x-test-role") ?? UserRole.AGENT });
    next();
  });
  app.use("/api/v1/search", searchRouter);
  app.use((error: ApiError, _req: Request, res: Response, _next: NextFunction) => {
    res.status(error.statusCode ?? 500).json({ code: error.code });
  });
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Search HTTP fixture did not start.");
  base = `http://127.0.0.1:${address.port}/api/v1/search?q=hello`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  vi.resetAllMocks();
  messageRows[0].conversation.agentId = agentId;
  mocks.searchContacts.mockResolvedValue([{ id: contact.id, score: 5 }]);
  mocks.findContacts.mockResolvedValue([contact]);
  mocks.searchMessages.mockResolvedValue(rankedHitIds.map((id) => ({
    messageId: id, conversationId: "stale-index-conversation", contactId: "stale-index-contact",
    content: "stale index text", createdAt: "stale-index-date", score: 5,
  })));
  mocks.findMessages.mockImplementation(async ({ where }) => messageRows
    .filter((row) => where.id.in.includes(row.id) && row.conversation.tenantId === where.conversation.tenantId &&
      row.conversation.contact.tenantId === where.conversation.contact.tenantId &&
      (where.conversation.agentId === undefined || row.conversation.agentId === where.conversation.agentId))
    .map((row) => ({ ...row, conversation: { id: row.conversation.id, contact } })));
});

async function search(role = UserRole.AGENT) {
  const response = await fetch(base, { headers: { "x-test-role": role } });
  expect(response.status).toBe(200);
  return (await response.json()).data;
}

describe("message search conversation access", () => {
  it("returns an agent only current assigned messages in index rank order", async () => {
    const data = await search();
    expect(data.contacts).toEqual([contact]);
    expect(data.messages).toEqual(["second-owned", "owned"].map((id) => ({
      messageId: id, conversationId: `conversation-${id}`, snippet: `${id} current message`,
      createdAt: createdAt.toISOString(), contact,
    })));
    expect(mocks.findMessages).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: { in: rankedHitIds }, conversation: { tenantId, agentId, contact: { tenantId } } },
    }));
  });

  it("honors reassignment immediately even when the index has the same hits", async () => {
    expect((await search()).messages.map(({ messageId }: { messageId: string }) => messageId)).toContain("owned");
    messageRows[0].conversation.agentId = "agent-b";
    expect((await search()).messages.map(({ messageId }: { messageId: string }) => messageId)).toEqual(["second-owned"]);
  });

  it("keeps supervisor visibility for other assigned and unassigned in-tenant threads", async () => {
    expect((await search(UserRole.TEAM_LEAD)).messages.map(({ messageId }: { messageId: string }) => messageId))
      .toEqual(["same-tenant", "second-owned", "owned", "unassigned"]);
  });

  it("keeps contact-only roles and degraded contact search independent of message access", async () => {
    mocks.searchContacts.mockResolvedValue(null);
    expect(await search(UserRole.WHITE_LABEL_ADMIN)).toMatchObject({ degraded: true, contacts: [contact], messages: [] });
    expect(mocks.searchMessages).not.toHaveBeenCalled();
    expect(mocks.findMessages).not.toHaveBeenCalled();
  });
});
