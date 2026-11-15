import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ contactFindFirst: vi.fn(), append: vi.fn(), saveField: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { contact: { findFirst: m.contactFindFirst } } }));
vi.mock("../googleWorkspaceSync.service", () => ({ appendSheetRowOAuth: m.append }));

import { actionFlowNodeHandlers } from "./actionNodes";

const ctx = { tenantId: "t1", flowId: "f1", runId: "r1", contactId: "c1", conversationId: null, vars: { name: "Asha", note: "=HYPERLINK(\"x\")" } };

beforeEach(() => vi.clearAllMocks());

describe("Save WhatsApp number step", () => {
  const step = actionFlowNodeHandlers.SAVE_WHATSAPP_NUMBER;
  it("saves the customer's number in whatsapp_number by default", async () => {
    m.contactFindFirst.mockResolvedValue({ phoneNumber: "+919876543210" });
    const out = await step.run({ id: "s1", type: "SAVE_WHATSAPP_NUMBER", config: {}, next: "n2" }, ctx);
    expect(out).toMatchObject({ nextNodeId: "n2", vars: { whatsapp_number: "+919876543210" } });
    expect(m.contactFindFirst.mock.calls[0][0].where).toEqual({ id: "c1", tenantId: "t1" });
  });
  it("skips quietly without a contact or a real number", async () => {
    expect((await step.run({ id: "s1", type: "SAVE_WHATSAPP_NUMBER", config: {}, next: "n2" }, { ...ctx, contactId: null })).vars).toBeUndefined();
    m.contactFindFirst.mockResolvedValue({ phoneNumber: "webchat:abc" });
    expect((await step.run({ id: "s1", type: "SAVE_WHATSAPP_NUMBER", config: {}, next: "n2" }, ctx)).vars).toBeUndefined();
  });
  it("refuses a bad variable name", async () => {
    await expect(step.run({ id: "s1", type: "SAVE_WHATSAPP_NUMBER", config: { name: "bad name" } }, ctx)).rejects.toThrow(/variable name/);
  });
});

describe("Google Sheets add row step", () => {
  const step = actionFlowNodeHandlers.SHEETS_ADD_ROW;
  const node = { id: "g1", type: "SHEETS_ADD_ROW", config: { integrationId: "gs1", tab: "Leads", values: ["{{name}}", "{{note}}"] }, branches: { success: "ok", error: "bad" } };
  it("appends the filled-in values and follows Added", async () => {
    const out = await step.run(node, ctx);
    expect(m.append).toHaveBeenCalledWith("t1", "gs1", "Leads", ["Asha", "=HYPERLINK(\"x\")"]);
    expect(out.nextNodeId).toBe("ok");
  });
  it("follows Failed when the sheet can't be updated or isn't chosen", async () => {
    m.append.mockRejectedValueOnce(new Error("Google connector failed: HTTP 403"));
    expect((await step.run(node, ctx)).nextNodeId).toBe("bad");
    expect((await step.run({ ...node, config: { values: ["x"] } }, ctx)).nextNodeId).toBe("bad");
  });
});

