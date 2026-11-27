import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { Prisma } from "@nexaflow/db";
import { ApiError } from "@nexaflow/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import cannedReplies from "./canned-replies.routes";

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  findReply: vi.fn(),
  findConversation: vi.fn(),
  findNumber: vi.fn(),
  findNumbers: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
  updateMany: vi.fn(),
  audit: vi.fn(),
}));

vi.mock("@nexaflow/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@nexaflow/db")>(),
  prisma: {
    cannedReply: { ...mocks, findFirst: mocks.findReply },
    conversation: { findFirst: mocks.findConversation },
    wabaNumber: { findFirst: mocks.findNumber, findMany: mocks.findNumbers },
  },
}));
vi.mock("../middleware/auth", () => ({
  requireAuth: (_req: Request, _res: Response, next: NextFunction) => next(),
  requireTenantScope: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/audit.service", () => ({
  logAudit: mocks.audit,
  extractRequestMeta: () => ({}),
}));

const payload = { shortcut: "/hours", title: "Opening hours", body: "Open 9 to 5" };
const reply = { id: "reply-1", tenantId: "tenant-1", ...payload, additionalMessages: [] };
let server: Server;
let base: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const numberIds = req.get("x-test-numbers")?.split(",") ?? [];
    const allowExport = req.get("x-test-no-export") !== "1";
    Object.assign(req, {
      userId: "test-user",
      tenantId: "tenant-1",
      userRole: req.get("x-test-role") ?? "BUSINESS_ADMIN",
      customRole: numberIds.length || !allowExport ? {
        numberIds, allowExport, chatScope: "all", permissions: ["conversation:read", "conversation:reply"],
      } : null,
    });
    next();
  });
  app.use("/canned-replies", cannedReplies);
  app.use((error: Error, _req: Request, res: Response, _next: NextFunction) => {
    const apiError = error instanceof ApiError ? error : null;
    res.status(apiError?.statusCode ?? (error instanceof ZodError ? 400 : 500)).json({ code: apiError?.code, message: error.message });
  });
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Quick Reply HTTP fixture could not start.");
  base = `http://127.0.0.1:${address.port}/canned-replies`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.findMany.mockResolvedValue([reply]);
  mocks.create.mockResolvedValue(reply);
  mocks.update.mockResolvedValue(reply);
  mocks.delete.mockResolvedValue(reply);
});

function write(method: "POST" | "PATCH" | "DELETE", id = "", body?: unknown, role = "BUSINESS_ADMIN") {
  return fetch(`${base}${id ? `/${id}` : ""}`, {
    method,
    headers: { "content-type": "application/json", "x-test-role": role },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function prismaError(code: "P2002" | "P2025") {
  return new Prisma.PrismaClientKnownRequestError("fixture error", { code, clientVersion: "test" });
}

describe("Quick Reply routes", () => {
  it("lists number choices within the workspace and custom role without allowing Agents", async () => {
    const number = { id: "number-1", label: "Support", displayPhoneNumber: "+15551234567" };
    mocks.findNumbers.mockResolvedValue([number]);
    const scoped = await fetch(`${base}/number-options`, { headers: { "x-test-role": "TEAM_LEAD", "x-test-numbers": "number-1" } });
    expect(await scoped.json()).toEqual({ success: true, data: { numbers: [number], canUseAll: false } });
    expect(mocks.findNumbers).toHaveBeenCalledWith({
      where: { tenantId: "tenant-1", id: { in: ["number-1"] } },
      select: { id: true, label: true, displayPhoneNumber: true },
      orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
    });
    expect(await (await fetch(`${base}/number-options`)).json()).toMatchObject({ data: { canUseAll: true } });
    expect((await fetch(`${base}/number-options`, { headers: { "x-test-role": "AGENT" } })).status).toBe(403);
    expect(mocks.findNumbers).toHaveBeenCalledTimes(2);
  });

  it("creates and lists the first body and ordered extra messages", async () => {
    const additionalMessages = ["Please come in", "\n  Find us near the entrance  ", "Bring your receipt", "Thanks!"];
    const saved = { ...reply, additionalMessages };
    mocks.create.mockResolvedValueOnce(saved);
    mocks.findMany.mockResolvedValueOnce([saved]);

    const created = await write("POST", "", { ...payload, additionalMessages });
    expect(created.status).toBe(201);
    expect(await created.json()).toMatchObject({ data: saved });
    expect(mocks.create).toHaveBeenCalledWith({ data: { tenantId: "tenant-1", ...payload, additionalMessages } });

    const list = await fetch(base, { headers: { "x-test-role": "AGENT" } });
    expect(await list.json()).toMatchObject({ data: [saved] });
    expect(JSON.stringify(mocks.audit.mock.calls)).not.toContain(additionalMessages[0]);
  });

  it("preserves legacy create and partial update, with explicit clearing supported", async () => {
    const created = await write("POST", "", payload);
    expect(created.status).toBe(201);
    expect(await created.json()).toMatchObject({ data: reply });
    expect(mocks.create).toHaveBeenCalledWith({ data: { tenantId: "tenant-1", ...payload } });

    const saved = { ...reply, body: "New first message", additionalMessages: ["Saved extra"] };
    mocks.update.mockResolvedValueOnce(saved);
    const edited = await write("PATCH", reply.id, { body: saved.body });
    expect(edited.status).toBe(200);
    expect(await edited.json()).toMatchObject({ data: saved });
    expect(mocks.update).toHaveBeenNthCalledWith(1, {
      where: { id: reply.id, tenantId: "tenant-1" },
      data: { body: saved.body },
    });

    const cleared = await write("PATCH", reply.id, { additionalMessages: [] });
    expect(cleared.status).toBe(200);
    expect(await cleared.json()).toMatchObject({ data: { additionalMessages: [] } });
    expect(mocks.update).toHaveBeenNthCalledWith(2, {
      where: { id: reply.id, tenantId: "tenant-1" },
      data: { additionalMessages: [] },
    });
  });

  it.each([
    ["more than four", ["1", "2", "3", "4", "5"]],
    ["empty text", [""]],
    ["whitespace-only text", [" \n\t"]],
    ["overlong text", ["x".repeat(1025)]],
    ["non-text entry", [123]],
    ["null list", null],
  ])("rejects additional messages with %s before writing", async (_name, additionalMessages) => {
    expect((await write("POST", "", { ...payload, additionalMessages })).status).toBe(400);
    expect((await write("PATCH", reply.id, { additionalMessages })).status).toBe(400);
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it("returns a conflict for an edit to a shortcut already used in the account", async () => {
    mocks.update.mockRejectedValueOnce(prismaError("P2002"));
    const response = await write("PATCH", reply.id, { shortcut: "/book" });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "CONFLICT" });
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it("returns a conflict when the database rejects the losing concurrent create", async () => {
    mocks.create.mockResolvedValueOnce(reply).mockRejectedValueOnce(prismaError("P2002"));
    const responses = await Promise.all([write("POST", "", payload), write("POST", "", payload)]);
    expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect(mocks.audit).toHaveBeenCalledOnce();
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ action: "CREATE", resourceId: reply.id }));
  });

  it("returns a conflict when two edits compete for the same shortcut", async () => {
    mocks.update.mockResolvedValueOnce(reply).mockRejectedValueOnce(prismaError("P2002"));
    const responses = await Promise.all([
      write("PATCH", reply.id, { shortcut: "/book" }),
      write("PATCH", "reply-2", { shortcut: "/book" }),
    ]);
    expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(mocks.audit).toHaveBeenCalledOnce();
  });

  it("keeps writes tenant scoped and returns 404 for a missing or inaccessible reply", async () => {
    mocks.update.mockRejectedValueOnce(prismaError("P2025"));
    mocks.delete.mockRejectedValueOnce(prismaError("P2025"));
    const id = "other-tenant-reply";
    const edited = await write("PATCH", id, { title: "New title", tenantId: "tenant-2" });
    const deleted = await write("DELETE", id);
    expect(edited.status).toBe(404);
    expect(deleted.status).toBe(404);
    expect(mocks.update).toHaveBeenCalledWith({ where: { id, tenantId: "tenant-1" }, data: { title: "New title" } });
    expect(mocks.delete).toHaveBeenCalledWith({ where: { id, tenantId: "tenant-1" } });
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it("audits a successful edit and deletion without storing reply text", async () => {
    expect((await write("PATCH", reply.id, { shortcut: reply.shortcut, body: payload.body }, "TEAM_LEAD")).status).toBe(200);
    expect((await write("DELETE", reply.id)).status).toBe(200);
    expect(mocks.audit.mock.calls.map(([entry]) => entry)).toEqual([
      expect.objectContaining({ tenantId: "tenant-1", userId: "test-user", action: "UPDATE", resource: "CannedReply", resourceId: reply.id }),
      expect.objectContaining({ tenantId: "tenant-1", userId: "test-user", action: "DELETE", resource: "CannedReply", resourceId: reply.id }),
    ]);
    expect(JSON.stringify(mocks.audit.mock.calls)).not.toContain(payload.body);
  });

  it("keeps an empty edit a no-op without recording an audit event", async () => {
    const response = await write("PATCH", reply.id, {});
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ data: reply });
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it("keeps the Agent Inbox list on the signed-in account and rejects unrelated roles", async () => {
    const list = await fetch(`${base}?tenantId=tenant-2`, { headers: { "x-test-role": "AGENT" } });
    expect(list.status).toBe(200);
    expect(await list.json()).toMatchObject({ data: [reply] });
    expect(mocks.findMany).toHaveBeenCalledWith({ where: { tenantId: "tenant-1" }, orderBy: { shortcut: "asc" } });
    expect((await write("POST", "", payload, "WHITE_LABEL_ADMIN")).status).toBe(403);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("loads replies for the active conversation number, ignoring the outer Inbox number filter", async () => {
    mocks.findConversation.mockResolvedValue({ channel: "WHATSAPP", wabaNumberId: "number-2" });
    const res = await fetch(`${base}?conversationId=thread-1&wabaNumberId=number-1`, { headers: { "x-test-role": "AGENT" } });
    expect(res.status).toBe(200);
    expect(mocks.findConversation).toHaveBeenCalledWith({
      where: { id: "thread-1", tenantId: "tenant-1", agentId: "test-user" }, select: { channel: true, wabaNumberId: true },
    });
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: {
      tenantId: "tenant-1", OR: [{ wabaNumberIds: { isEmpty: true } }, { wabaNumberIds: { hasSome: ["number-2"] } }],
    } }));
    mocks.findConversation.mockResolvedValueOnce(null);
    expect((await fetch(`${base}?conversationId=other-thread`, { headers: { "x-test-role": "AGENT" } })).status).toBe(404);
    expect(mocks.findMany).toHaveBeenCalledOnce();
  });

  it("applies custom number restrictions to lists and exports, and enforces the no-export role", async () => {
    const headers = { "x-test-role": "TEAM_LEAD", "x-test-numbers": "number-1" };
    const scoped = { ...reply, wabaNumberIds: ["number-1", "private-number"], mode: "EDIT", steps: null };
    mocks.findMany.mockResolvedValue([scoped]);
    mocks.findNumbers.mockResolvedValue([{ id: "number-1", displayPhoneNumber: "+91 98100 00001" }]);
    const res = await fetch(base, { headers });
    expect(await res.json()).toMatchObject({ data: [{ wabaNumberIds: ["number-1"] }] });
    expect((await fetch(`${base}?wabaNumberId=private-number`, { headers })).status).toBe(404);
    expect((await fetch(`${base}/export.csv`, { headers: { ...headers, "x-test-no-export": "1" } })).status).toBe(403);
    expect(mocks.findNumbers).not.toHaveBeenCalled();

    const exportRes = await fetch(`${base}/export.csv`, { headers });
    expect(exportRes.status).toBe(200);
    const csv = await exportRes.text();
    expect(csv).toContain("+919810000001");
    expect(csv).not.toContain("private-number");
    expect(mocks.findNumbers).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: "tenant-1", id: { in: ["number-1"] } } }));
    expect(mocks.findMany.mock.calls.map(([args]) => args.where)).toEqual(Array.from({ length: 2 }, () => ({
      tenantId: "tenant-1", OR: [{ wabaNumberIds: { isEmpty: true } }, { wabaNumberIds: { hasSome: ["number-1"] } }],
    })));
  });
});

describe("Quick Reply usage", () => {
  it("counts an inbox use inside the caller's tenant", async () => {
    mocks.updateMany.mockResolvedValue({ count: 1 });
    const res = await write("POST", "reply-1/used", {}, "AGENT");
    expect(res.status).toBe(200);
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: { id: "reply-1", tenantId: "tenant-1" },
      data: { useCount: { increment: 1 }, lastUsedAt: expect.any(Date) },
    });
  });

  it("says not found for a reply outside the workspace", async () => {
    mocks.updateMany.mockResolvedValue({ count: 0 });
    expect((await write("POST", "reply-other/used", {})).status).toBe(404);
  });
});
