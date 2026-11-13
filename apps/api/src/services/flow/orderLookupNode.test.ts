import { beforeEach, describe, expect, it, vi } from "vitest";
import { actionFlowNodeHandlers, previewActionNode } from "./actionNodes";
import type { FlowExecutionContext, FlowNode } from "./types";

const mocks = vi.hoisted(() => ({ conversation: vi.fn(), orders: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: {
  conversation: { findFirst: mocks.conversation },
  order: { findMany: mocks.orders },
} }));
vi.mock("../routing.service", () => ({ pickNextAgent: vi.fn() }));
vi.mock("../businessHours.service", () => ({ getBusinessHours: vi.fn(), isWithinBusinessHours: vi.fn() }));
vi.mock("../notification.service", () => ({ createNotification: vi.fn(), notifyTenantRoles: vi.fn() }));

const node: FlowNode = {
  id: "order-status", type: "LOOKUP_ORDER", config: {},
  branches: { found: "show-status", not_found: "ask-again" },
};
const context: FlowExecutionContext = {
  tenantId: "shop-a", flowId: "flow", runId: "run", contactId: "customer-a",
  conversationId: "conversation-a", vars: { reference: "#1A2B3C" },
};
const run = (config: FlowNode["config"] = {}, ctx = context) => actionFlowNodeHandlers.LOOKUP_ORDER.run({ ...node, config }, ctx);

beforeEach(() => {
  mocks.conversation.mockReset().mockResolvedValue({ id: context.conversationId });
  mocks.orders.mockReset().mockResolvedValue([]);
});

describe("LOOKUP_ORDER flow step", () => {
  it("finds the latest exact contact's order with a deterministic sort and only exposes status and reference", async () => {
    mocks.orders.mockResolvedValueOnce([{ id: "order_whatsapp1a2b3c", status: "SHIPPED" }]);
    await expect(run()).resolves.toEqual({
      nextNodeId: "show-status", vars: { order: { found: true, reference: "#1A2B3C", status: "SHIPPED" } },
      trail: { outcome: "found" },
    });
    expect(mocks.conversation).toHaveBeenCalledWith({ where: {
      id: "conversation-a", tenantId: "shop-a", contactId: "customer-a", contact: { tenantId: "shop-a" }, channel: "WHATSAPP",
    }, select: { id: true } });
    expect(mocks.orders).toHaveBeenCalledWith({ where: { tenantId: "shop-a", contactId: "customer-a" },
      select: { id: true, status: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1 });
  });

  it("uses the supplied full ID or a short reference only within the current tenant and contact", async () => {
    await run({ orderReference: "order_whatsapp1a2b3c" });
    expect(mocks.orders).toHaveBeenLastCalledWith(expect.objectContaining({ where: {
      tenantId: "shop-a", contactId: "customer-a", id: "order_whatsapp1a2b3c",
    }, take: 1 }));
    mocks.orders.mockResolvedValueOnce([{ id: "order_whatsapp1a2b3c", status: "DELIVERED" }]);
    await expect(run({ orderReference: "{{reference}}", saveAs: "result" })).resolves.toMatchObject({
      vars: { result: { found: true, reference: "#1A2B3C", status: "DELIVERED" } },
    });
    expect(mocks.orders).toHaveBeenLastCalledWith(expect.objectContaining({ where: {
      tenantId: "shop-a", contactId: "customer-a", id: { endsWith: "1A2B3C", mode: "insensitive" },
    }, take: 2 }));
  });

  it("gives the same missing result for absent, anonymous, unrelated, or ambiguous references and clears prior data", async () => {
    const missing = { nextNodeId: "ask-again", vars: { order: { found: false, reference: null, status: null } }, trail: { outcome: "not_found" } };
    await expect(run({ orderReference: "{{reference}}" })).resolves.toEqual(missing);
    mocks.orders.mockResolvedValueOnce([{ id: "first1a2b3c", status: "PAID" }, { id: "other1a2b3c", status: "PLACED" }]);
    await expect(run({ orderReference: "{{reference}}" })).resolves.toEqual(missing);
    mocks.orders.mockClear();
    await expect(run({ orderReference: "{{missing}}" })).resolves.toEqual(missing);
    await expect(run({ orderReference: "*" })).resolves.toEqual(missing);
    expect(mocks.orders).not.toHaveBeenCalled();
  });

  it("fails closed without an exact WhatsApp conversation and keeps previews free of customer data", async () => {
    await expect(run({}, { ...context, contactId: null })).resolves.toMatchObject({ nextNodeId: "ask-again" });
    await expect(run({}, { ...context, conversationId: null })).resolves.toMatchObject({ nextNodeId: "ask-again" });
    mocks.conversation.mockResolvedValueOnce(null);
    await expect(run()).resolves.toMatchObject({ nextNodeId: "ask-again" });
    expect(previewActionNode(node, {})).toMatchObject({ paused: true, nextNodeId: null });
    expect(mocks.conversation).toHaveBeenCalledTimes(1);
    expect(mocks.orders).not.toHaveBeenCalled();
  });
});
