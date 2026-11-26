import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ listFreeSlots: vi.fn() }));
vi.mock("../booking.service", () => ({ listFreeSlots: m.listFreeSlots }));

import { nodeRegistry } from "./nodes";
import type { FlowExecutionContext, FlowNode } from "./types";

const ctx: FlowExecutionContext = { tenantId: "t1", flowId: "f1", runId: "r1", contactId: "c1", conversationId: "v1", vars: {} };
const settings = { configured: true, selfBookingEnabled: true, defaultServiceId: "s1" };
const step = (config: Record<string, unknown>): FlowNode => ({ id: "b", type: "BOOK_APPOINTMENT", config, branches: { no_time: "sorry" } });

beforeEach(() => m.listFreeSlots.mockReset());

describe("BOOK_APPOINTMENT with a fixed person (ADR-091)", () => {
  it("asks for that person's free times", async () => {
    m.listFreeSlots.mockResolvedValueOnce({ settings, slots: [], staff: [{ userId: "ua" }] });
    await expect(nodeRegistry.BOOK_APPOINTMENT.run(step({ serviceId: "s1", staffUserId: "ua" }), ctx))
      .resolves.toMatchObject({ nextNodeId: "sorry", trail: { noTime: true } });
    expect(m.listFreeSlots).toHaveBeenCalledTimes(1);
    expect(m.listFreeSlots).toHaveBeenCalledWith("t1", { serviceId: "s1", days: 7, staffUserId: "ua" });
  });

  it("offers anyone free when the person no longer takes bookings", async () => {
    m.listFreeSlots.mockResolvedValue({ settings, slots: [], staff: [] });
    const result = await nodeRegistry.BOOK_APPOINTMENT.run(step({ serviceId: "s1", staffUserId: "gone" }), ctx);
    expect(result).toMatchObject({ nextNodeId: "sorry", trail: { noTime: true, staffFallback: true } });
    expect(m.listFreeSlots).toHaveBeenLastCalledWith("t1", { serviceId: "s1", days: 7 });
  });

  it("asks for anyone's times without a person", async () => {
    m.listFreeSlots.mockResolvedValue({ settings, slots: [], staff: [] });
    const result = await nodeRegistry.BOOK_APPOINTMENT.run(step({ serviceId: "s1" }), ctx);
    expect(result.trail).toEqual({ noTime: true });
    expect(m.listFreeSlots).toHaveBeenCalledWith("t1", { serviceId: "s1", days: 7 });
  });
});
