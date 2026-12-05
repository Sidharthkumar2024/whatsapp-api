import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { ApiError, UserRole } from "@nexaflow/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import aiRoutes from "./ai.routes";
import contactRoutes from "./contacts.routes";

const mocks = vi.hoisted(() => ({
  findConversation: vi.fn(),
  findContact: vi.fn(),
  updateContact: vi.fn(),
  suggestReplies: vi.fn(),
  analyzeSentiment: vi.fn(),
  scoreLead: vi.fn(),
}));

vi.mock("@nexaflow/db", async importOriginal => ({
  ...await importOriginal<typeof import("@nexaflow/db")>(),
  prisma: {
    $transaction: (operations: Promise<unknown>[]) => Promise.all(operations),
    conversation: { findFirst: mocks.findConversation },
    contact: { findFirst: mocks.findContact, update: mocks.updateContact },
    lead: { findMany: async () => [{ title: "Consultation" }] },
  },
}));
vi.mock("../middleware/auth", () => ({
  requireAuth: (_req: Request, _res: Response, next: NextFunction) => next(),
  requireTenantScope: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/features.service", () => ({
  requireFeature: () => (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/ai.service", () => ({
  suggestReplies: mocks.suggestReplies,
  analyzeSentiment: mocks.analyzeSentiment,
  scoreLead: mocks.scoreLead,
}));
vi.mock("../services/compliance.service", () => ({ ComplianceScope: { TEMPLATE: "TEMPLATE" } }));
vi.mock("../services/segment.service", () => ({}));
vi.mock("../services/audit.service", () => ({}));
vi.mock("../services/quota.service", () => ({}));
vi.mock("../services/flow/flowTrigger.service", () => ({}));
vi.mock("../services/dripSequence.service", () => ({}));
vi.mock("../services/crmSync.service", () => ({}));
vi.mock("../services/contactMerge.service", () => ({}));

const tenantId = "tenant-a";
const agentId = "agent-a";
const cuid = (character: string) => `c${character.repeat(24)}`;
const contact = {
  id: cuid("a"),
  tenantId,
  name: "Asha",
  tags: ["consultation"],
  createdAt: new Date("2026-01-01T00:00:00Z"),
  leads: [{ id: "lead-a", title: "Consultation" }],
};
const hiddenThreadsContact = { ...contact, id: cuid("b"), name: "Ravi" };
const foreignContact = { ...contact, id: cuid("c"), tenantId: "tenant-b" };

function conversation(id: string, assignee: string | null, tenant: string, contactId = contact.id) {
  return {
    id,
    agentId: assignee,
    tenantId: tenant,
    contactId,
    contact: { name: contact.name },
    tenant: { name: "Example team" },
    messages: [{ direction: "INBOUND", content: `Message from ${id}` }],
  };
}

const owned = conversation(cuid("d"), agentId, tenantId);
const teammate = conversation(cuid("e"), "agent-b", tenantId);
const unassigned = conversation(cuid("f"), null, tenantId);
// Even an inconsistent relation to a tenant's contact must not expose a foreign thread.
const foreign = conversation(cuid("g"), agentId, "tenant-b");
const hiddenThread = conversation(cuid("h"), "agent-b", tenantId, hiddenThreadsContact.id);
const rows = [foreign, teammate, unassigned, owned, hiddenThread];
teammate.messages.push({ direction: "INBOUND", content: "Another private message" });
foreign.messages.push(
  { direction: "INBOUND", content: "Another foreign message" },
  { direction: "INBOUND", content: "A third foreign message" },
);

type ConversationWhere = {
  id?: string | { in: string[] };
  contactId?: string;
  tenantId?: string;
  agentId?: string | null;
};

function matchingConversations(where: ConversationWhere) {
  return rows.filter((row) =>
    (typeof where.id === "string" ? row.id === where.id : where.id?.in.includes(row.id) ?? true) &&
    (where.contactId === undefined || row.contactId === where.contactId) &&
    (where.tenantId === undefined || row.tenantId === where.tenantId) &&
    (where.agentId === undefined || row.agentId === where.agentId),
  );
}

let server: Server;
let base: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, { tenantId, userId: agentId, userRole: req.get("x-test-role") ?? UserRole.AGENT });
    next();
  });
  app.use("/api/v1/ai", aiRoutes);
  app.use("/api/v1/contacts", contactRoutes);
  app.use((error: ApiError, _req: Request, res: Response, _next: NextFunction) => {
    res.status(error.statusCode ?? 500).json({ code: error.code, message: error.message });
  });
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("HTTP fixture failed to start.");
  base = `http://127.0.0.1:${address.port}/api/v1`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.findConversation.mockImplementation(async ({ where }) => matchingConversations(where)[0] ?? null);
  mocks.findContact.mockImplementation(async ({ where, include }) => {
    const row = [contact, hiddenThreadsContact, foreignContact].find(
      (candidate) => candidate.id === where.id && (where.tenantId === undefined || candidate.tenantId === where.tenantId),
    );
    if (!row) return null;
    const { leads, ...fields } = row;
    return {
      ...fields,
      ...(include?.leads ? { leads } : {}),
      ...(include?.conversations ? {
        conversations: matchingConversations({ contactId: row.id, ...include.conversations.where }),
      } : {}),
    };
  });
  mocks.suggestReplies.mockResolvedValue(["Hello"]);
  mocks.analyzeSentiment.mockResolvedValue({ sentiment: "neutral" });
  mocks.scoreLead.mockResolvedValue({ probability: 0.5 });
});

function requestAi(path: string, body: object, role: UserRole = UserRole.AGENT) {
  return fetch(`${base}/ai/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-test-role": role },
    body: JSON.stringify(body),
  });
}

describe.each([
  { path: "reply-suggestions", model: mocks.suggestReplies },
  { path: "sentiment", model: mocks.analyzeSentiment },
])("AI $path conversation visibility", ({ path, model }) => {
  it.each([
    { label: "a teammate's thread", row: teammate },
    { label: "an unassigned thread", row: unassigned },
    { label: "a foreign-tenant thread", row: foreign },
  ])("rejects $label for an agent before invoking the model", async ({ row }) => {
    expect((await requestAi(path, { conversationId: row.id })).status).toBe(404);
    expect(model).not.toHaveBeenCalled();
  });

  it("allows the assigned agent and preserves in-tenant lead visibility", async () => {
    expect((await requestAi(path, { conversationId: owned.id })).status).toBe(200);
    expect((await requestAi(path, { conversationId: teammate.id }, UserRole.TEAM_LEAD)).status).toBe(200);
    expect((await requestAi(path, { conversationId: unassigned.id }, UserRole.TEAM_LEAD)).status).toBe(200);
    expect((await requestAi(path, { conversationId: foreign.id }, UserRole.TEAM_LEAD)).status).toBe(404);
    expect(model).toHaveBeenCalledTimes(3);
  });

  it("denies a contact-only role before loading a conversation", async () => {
    expect((await requestAi(path, { conversationId: owned.id }, UserRole.WHITE_LABEL_ADMIN)).status).toBe(403);
    expect(mocks.findConversation).not.toHaveBeenCalled();
    expect(model).not.toHaveBeenCalled();
  });
});

it("uses only visible conversations for contact scoring while keeping contact and lead context", async () => {
  expect((await requestAi("score-contact", { contactId: contact.id })).status).toBe(200);
  expect((await requestAi("score-contact", { contactId: hiddenThreadsContact.id })).status).toBe(200);
  expect((await requestAi("score-contact", { contactId: contact.id }, UserRole.TEAM_LEAD)).status).toBe(200);
  expect((await requestAi("score-contact", { contactId: foreignContact.id })).status).toBe(404);
  expect(mocks.scoreLead).toHaveBeenCalledTimes(3);
  expect(mocks.scoreLead).toHaveBeenNthCalledWith(1, tenantId, expect.objectContaining({
    contactName: contact.name, inboundMessages: 1, leadTitles: ["Consultation"],
  }));
  expect(mocks.scoreLead).toHaveBeenNthCalledWith(2, tenantId, expect.objectContaining({
    contactName: hiddenThreadsContact.name, inboundMessages: 0, outboundMessages: 0, leadTitles: ["Consultation"],
  }));
  expect(mocks.scoreLead).toHaveBeenNthCalledWith(3, tenantId, expect.objectContaining({
    contactName: contact.name, inboundMessages: 2,
  }));
});

describe("contact detail conversation visibility", () => {
  it.each([
    { role: UserRole.AGENT, row: contact, ids: [owned.id] },
    { role: UserRole.AGENT, row: hiddenThreadsContact, ids: [] },
    { role: UserRole.TEAM_LEAD, row: contact, ids: [teammate.id, unassigned.id, owned.id] },
    { role: UserRole.WHITE_LABEL_ADMIN, row: contact, ids: [] },
  ])("retains contact $row.name and returns visible conversations for $role", async ({ role, row, ids }) => {
    const response = await fetch(`${base}/contacts/${row.id}`, { headers: { "x-test-role": role } });
    expect(response.status).toBe(200);
    const { data } = await response.json();
    expect(data).toMatchObject({ id: row.id, name: row.name, leads: row.leads });
    expect(data.conversations.map(({ id }: { id: string }) => id)).toEqual(ids);
  });

  it("does not return a contact from a foreign tenant", async () => {
    expect((await fetch(`${base}/contacts/${foreignContact.id}`)).status).toBe(404);
  });
});
