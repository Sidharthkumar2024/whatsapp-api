import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  userFindFirst: vi.fn(),
  conversationCount: vi.fn(),
  conversationFindMany: vi.fn(),
  csatFindMany: vi.fn(),
  appointmentCount: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prismaRead: {
    user: { findFirst: mocks.userFindFirst },
    conversation: {
      count: mocks.conversationCount,
      findMany: mocks.conversationFindMany,
    },
    csatResponse: { findMany: mocks.csatFindMany },
    appointment: { count: mocks.appointmentCount },
  },
}));

import { getAgentSelfPerformance } from "./agentPerformance.service";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getAgentSelfPerformance", () => {
  it("returns only tenant-and-user-pinned personal metrics", async () => {
    const now = new Date();
    mocks.userFindFirst.mockResolvedValue({ id: "agent_1", name: "Asha" });
    mocks.conversationCount.mockResolvedValue(2);
    mocks.conversationFindMany.mockResolvedValue([
      {
        isActive: false,
        createdAt: now,
        updatedAt: now,
        firstResponseSeconds: 30,
        slaBreachedAt: null,
      },
      {
        isActive: true,
        createdAt: now,
        updatedAt: now,
        firstResponseSeconds: 90,
        slaBreachedAt: now,
      },
    ]);
    mocks.csatFindMany.mockResolvedValue([{ rating: 4 }, { rating: 5 }]);
    mocks.appointmentCount.mockResolvedValueOnce(1).mockResolvedValueOnce(3);

    const summary = await getAgentSelfPerformance({
      tenantId: "tenant_1",
      userId: "agent_1",
      sinceDays: 30,
    });

    expect(summary).toMatchObject({
      windowDays: 30,
      openConversations: 2,
      handledInWindow: 2,
      resolvedInWindow: 1,
      avgFirstResponseSeconds: 60,
      slaBreaches: 1,
      csatAverage: 4.5,
      csatResponses: 2,
      appointmentsToday: 1,
      upcomingAppointments: 3,
    });
    expect(mocks.conversationCount).toHaveBeenCalledWith({
      where: { tenantId: "tenant_1", agentId: "agent_1", isActive: true },
    });
    expect(mocks.csatFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId: "tenant_1",
          OR: [{ agentId: "agent_1" }, { agentId: null, agentName: "Asha" }],
        }),
      }),
    );
    for (const call of mocks.appointmentCount.mock.calls) {
      expect(call[0].where).toMatchObject({
        tenantId: "tenant_1",
        assignedAgentId: "agent_1",
      });
    }
  });

  it("rejects a missing or cross-tenant agent before loading metrics", async () => {
    mocks.userFindFirst.mockResolvedValue(null);

    await expect(
      getAgentSelfPerformance({ tenantId: "tenant_1", userId: "agent_2" }),
    ).rejects.toThrow(/profile not found/i);
    expect(mocks.conversationCount).not.toHaveBeenCalled();
  });
});
