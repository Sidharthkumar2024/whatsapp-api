// AI Receptionist config — normalization and the master-switch → live
// auto-reply mirroring.

import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  tenantFindUnique: vi.fn(),
  tenantUpdate: vi.fn(),
  agentFindFirst: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    tenant: { findUnique: mocks.tenantFindUnique, update: mocks.tenantUpdate },
    aiAgent: { findFirst: mocks.agentFindFirst },
  },
}));

import {
  normalizeReceptionist,
  getReceptionistConfig,
  saveReceptionistConfig,
} from "./receptionist.service";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.tenantUpdate.mockResolvedValue({});
});

describe("normalizeReceptionist", () => {
  it("fills defaults from partial/empty JSON", () => {
    const c = normalizeReceptionist(null);
    expect(c.enabled).toBe(false);
    expect(c.autoReply).toBe(true);
    expect(c.reviewDelayHours).toBe(3);
    expect(c.reviewLink).toBeNull();
  });

  it("clamps an out-of-range review delay", () => {
    expect(normalizeReceptionist({ reviewDelayHours: 9999 }).reviewDelayHours).toBe(3);
    expect(normalizeReceptionist({ reviewDelayHours: 24 }).reviewDelayHours).toBe(24);
  });

  it("trims and nulls empty strings", () => {
    expect(normalizeReceptionist({ reviewLink: "   " }).reviewLink).toBeNull();
    expect(normalizeReceptionist({ greeting: "  hi  " }).greeting).toBe("hi");
  });
});

describe("getReceptionistConfig", () => {
  it("reflects the live aiAgentAutoReply flag and default-agent readiness", async () => {
    mocks.tenantFindUnique.mockResolvedValue({
      receptionistConfig: { enabled: true, autoReply: false },
      aiAgentAutoReply: true, // live flag wins
    });
    mocks.agentFindFirst.mockResolvedValue({ id: "agent-1" });

    const config = await getReceptionistConfig("t1");
    expect(config.autoReply).toBe(true);
    expect(config.hasDefaultAgent).toBe(true);
  });

  it("reports no default agent when none is active", async () => {
    mocks.tenantFindUnique.mockResolvedValue({
      receptionistConfig: null,
      aiAgentAutoReply: false,
    });
    mocks.agentFindFirst.mockResolvedValue(null);
    const config = await getReceptionistConfig("t1");
    expect(config.hasDefaultAgent).toBe(false);
  });
});

describe("saveReceptionistConfig", () => {
  beforeEach(() => {
    mocks.tenantFindUnique.mockResolvedValue({ receptionistConfig: null });
  });

  it("mirrors enabled+autoReply onto the live aiAgentAutoReply flag", async () => {
    await saveReceptionistConfig("t1", { enabled: true, autoReply: true });
    expect(mocks.tenantUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ aiAgentAutoReply: true }),
      }),
    );
  });

  it("turns off auto-reply when the receptionist is disabled", async () => {
    await saveReceptionistConfig("t1", { enabled: false, autoReply: true });
    expect(mocks.tenantUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ aiAgentAutoReply: false }),
      }),
    );
  });

  it("saving another setting leaves the AI Agents auto-reply switch alone", async () => {
    mocks.tenantFindUnique.mockResolvedValue({ receptionistConfig: { enabled: false }, aiAgentAutoReply: true });
    await saveReceptionistConfig("t1", { greeting: "Hi" });
    expect(mocks.tenantUpdate.mock.calls.at(-1)![0].data).not.toHaveProperty("aiAgentAutoReply");
  });
});
