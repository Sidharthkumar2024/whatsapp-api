import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ contacts: vi.fn(), contact: vi.fn(), create: vi.fn(), count: vi.fn(), updateMany: vi.fn(), first: vi.fn(), prepare: vi.fn(), send: vi.fn(), audit: vi.fn() }));
vi.mock("@nexaflow/db", () => { const aiAppSend = { create: m.create, count: m.count, updateMany: m.updateMany, findFirstOrThrow: m.first }; return { prisma: {
  contact: { findMany: m.contacts, findFirst: m.contact }, aiAppSend,
  $transaction: (run: (tx: unknown) => unknown) => run({ aiAppSend, $executeRaw: vi.fn() }),
} }; });
vi.mock("./audit.service", () => ({ logAudit: m.audit }));
vi.mock("./conversationTemplate.service", () => ({ listApprovedTextTemplates: vi.fn(), prepareApprovedTextTemplate: m.prepare }));
vi.mock("./templateSend.service", () => ({ sendTemplateToPhone: m.send }));

import { AI_APP_DAILY_SENDS, callTool, toolList } from "./aiAppTools.service";

const caller = { connectionId: "c1", tenantId: "t1", userId: "u1", appName: "Claude", canSend: true };
const text = async (name: string, args: unknown, who = caller) => (await callTool(name, args, who))!;

beforeEach(() => {
  vi.resetAllMocks();
  m.count.mockResolvedValue(0); m.updateMany.mockResolvedValue({ count: 1 });
  m.first.mockResolvedValue({ id: "p1", contactId: "k1", templateId: "tpl", bodyParams: ["Asha"] });
  m.contact.mockResolvedValue({ id: "k1", name: "Asha", phoneNumber: "+919811122233", optedOut: false });
  m.prepare.mockResolvedValue({ template: { name: "offer", language: "en" }, bodyParams: ["Asha"], content: "Hi Asha" });
  m.send.mockResolvedValue({ messageId: "msg1" }); m.create.mockResolvedValue({ id: "p1", expiresAt: new Date() });
});

describe("AI app tools", () => {
  it("hides the send tools from a read-only connection", async () => {
    const readOnly = { ...caller, canSend: false };
    expect(toolList(readOnly).map((t) => t.name)).not.toContain("send_prepared_message");
    await expect(callTool("send_prepared_message", { preparedId: "p1" }, readOnly)).resolves.toBeNull();
    await expect(callTool("constructor", {}, caller)).resolves.toBeNull();
    expect(toolList(caller).find((t) => t.name === "send_prepared_message")).toMatchObject({ annotations: { destructiveHint: true, readOnlyHint: false }, inputSchema: { type: "object" } });
  });

  it("never returns a full phone number, even inside a name", async () => {
    m.contacts.mockResolvedValue([{ id: "k1", name: "+91 98111 22233", phoneNumber: "+919811122233", tags: [], optedOut: false }]);
    const reply = await text("search_contacts", {});
    expect(reply.content[0].text).toContain("••••2233");
    expect(reply.content[0].text.replace(/\D/g, "")).not.toContain("981112");
    expect(m.contacts.mock.calls[0][0].where).toEqual({ tenantId: "t1" });
  });

  it("only prepares; nothing is sent until the second call", async () => {
    const reply = await text("prepare_message", { contactId: "k1", templateId: "tpl", values: ["Asha"] });
    expect(JSON.parse(reply.content[0].text)).toMatchObject({ preparedId: "p1", text: "Hi Asha", to: { phone: "••••2233" } });
    expect(m.send).not.toHaveBeenCalled();
    m.contact.mockResolvedValue({ id: "k1", name: "Asha", phoneNumber: "+919811122233", optedOut: true });
    expect(await text("prepare_message", { contactId: "k1", templateId: "tpl" })).toMatchObject({ isError: true });
  });

  it("sends a prepared message once, for the same connection, and records it", async () => {
    expect((await text("send_prepared_message", { preparedId: "p1" })).isError).toBeUndefined();
    expect(m.updateMany.mock.calls[0][0].where).toMatchObject({ id: "p1", tenantId: "t1", connectionId: "c1", status: "PREPARED" });
    expect(m.send).toHaveBeenCalledTimes(1);
    expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "t1", resource: "ai_app_message" }));
    m.updateMany.mockResolvedValue({ count: 0 });
    expect(await text("send_prepared_message", { preparedId: "p1" })).toMatchObject({ isError: true });
    expect(m.send).toHaveBeenCalledTimes(1);
  });

  it("stops at the daily limit", async () => {
    m.count.mockResolvedValue(AI_APP_DAILY_SENDS);
    expect(await text("send_prepared_message", { preparedId: "p1" })).toMatchObject({ isError: true });
    expect(m.updateMany).not.toHaveBeenCalled(); expect(m.send).not.toHaveBeenCalled();
  });

  it("explains wrong input and hides internal errors", async () => {
    expect(await text("prepare_message", {})).toMatchObject({ isError: true });
    m.send.mockRejectedValue(new Error("db password leaked"));
    const reply = await text("send_prepared_message", { preparedId: "p1" });
    expect(reply.content[0].text).not.toContain("password");
    expect(m.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({ data: { status: "FAILED" } }));
  });
});
