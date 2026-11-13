import { beforeEach, describe, expect, it, vi } from "vitest";
import { UserRole } from "@nexaflow/shared";

const mocks = vi.hoisted(() => ({
  userFindFirst: vi.fn(),
  userFindMany: vi.fn(),
  conversationGroupBy: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    user: { findFirst: mocks.userFindFirst, findMany: mocks.userFindMany },
    conversation: { groupBy: mocks.conversationGroupBy },
  },
}));
vi.mock("../lib/redis", () => ({ getRedis: vi.fn() }));

import {
  assertAssignableWorkforceMember,
  evaluateWorkforceEligibility,
  getEligibleRoutingCandidates,
  mergeAgentWorkforceConfig,
  normalizeAgentWorkforceConfig,
  toAgentDirectoryMember,
} from "./agentWorkforce.service";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("agent workforce config", () => {
  it("uses backward-compatible defaults for unconfigured agents", () => {
    expect(normalizeAgentWorkforceConfig(null)).toEqual({
      availability: "AVAILABLE",
      acceptsNewAssignments: true,
      maxOpenConversations: 10,
      timezone: "UTC",
      livePresenceEnabled: false,
      weeklyShifts: [],
      timeOff: [],
    });
  });

  it("normalizes malformed JSON without widening capacity or timezone", () => {
    const config = normalizeAgentWorkforceConfig({
      availability: "UNKNOWN",
      maxOpenConversations: 999,
      timezone: "Mars/Olympus",
      weeklyShifts: [
        { dayOfWeek: 1, startMinute: 600, endMinute: 500 },
        { id: "valid", dayOfWeek: 1, startMinute: 540, endMinute: 1020 },
      ],
      timeOff: [{ startsAt: "bad", endsAt: "also-bad" }],
    });

    expect(config.availability).toBe("AVAILABLE");
    expect(config.maxOpenConversations).toBe(100);
    expect(config.timezone).toBe("UTC");
    expect(config.weeklyShifts).toEqual([
      {
        id: "valid",
        dayOfWeek: 1,
        startMinute: 540,
        endMinute: 1020,
        enabled: true,
      },
    ]);
    expect(config.timeOff).toEqual([]);
  });

  it("merges partial patches without erasing shifts", () => {
    const current = normalizeAgentWorkforceConfig({
      weeklyShifts: [
        { id: "monday", dayOfWeek: 1, startMinute: 540, endMinute: 1020 },
      ],
    });
    const merged = mergeAgentWorkforceConfig(current, {
      availability: "BUSY",
      maxOpenConversations: 4,
    });

    expect(merged.availability).toBe("BUSY");
    expect(merged.maxOpenConversations).toBe(4);
    expect(merged.weeklyShifts).toEqual(current.weeklyShifts);
  });
});

describe("workforce eligibility", () => {
  const mondayAtNoonUtc = new Date("2026-08-10T12:00:00.000Z");

  it("keeps legacy profiles routable without a Redis heartbeat", () => {
    const eligibility = evaluateWorkforceEligibility({
      config: normalizeAgentWorkforceConfig(null),
      liveOnline: false,
      openConversationCount: 2,
      now: mondayAtNoonUtc,
    });

    expect(eligibility.eligible).toBe(true);
    expect(eligibility.remainingCapacity).toBe(8);
  });

  it("blocks stale presence, off-shift, time-off, and full capacity", () => {
    const config = normalizeAgentWorkforceConfig({
      livePresenceEnabled: true,
      maxOpenConversations: 3,
      weeklyShifts: [
        { id: "morning", dayOfWeek: 1, startMinute: 540, endMinute: 600 },
      ],
      timeOff: [
        {
          id: "leave",
          startsAt: "2026-08-10T11:00:00.000Z",
          endsAt: "2026-08-10T13:00:00.000Z",
        },
      ],
    });
    const eligibility = evaluateWorkforceEligibility({
      config,
      liveOnline: false,
      openConversationCount: 3,
      now: mondayAtNoonUtc,
    });

    expect(eligibility.eligible).toBe(false);
    expect(eligibility.reasons).toEqual([
      "HEARTBEAT_STALE",
      "OUTSIDE_SHIFT",
      "TIME_OFF",
      "AT_CAPACITY",
    ]);
  });
});

describe("number-aware Inbox routing", () => {
  it("only selects workforce members who could read the assigned chat and have capacity", async () => {
    const role = { tenantId: "tenant-1", permissions: ["conversation:read"], chatScope: "assigned", numberIds: ["primary"] };
    const members = [
      { id: "legacy", customRole: null },
      { id: "primary", customRole: role },
      { id: "secondary", customRole: { ...role, numberIds: ["secondary"] } },
      { id: "no-read", customRole: { ...role, permissions: [] } },
      { id: "foreign-role", customRole: { ...role, tenantId: "other-tenant" } },
      { id: "full", customRole: role },
    ].map((member) => ({ ...member, role: UserRole.AGENT, assignedTeamId: null, agentWorkforceConfig: null }));
    mocks.userFindMany.mockResolvedValue(members);
    mocks.conversationGroupBy.mockResolvedValue([{ agentId: "full", _count: { _all: 10 } }]);
    const candidates = await getEligibleRoutingCandidates("tenant-1", undefined, { numberId: "primary" });
    expect(candidates.map(({ id }) => id)).toEqual(["legacy", "primary"]);
    expect(mocks.conversationGroupBy).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId: "tenant-1", isActive: true, agentId: { in: ["legacy", "primary", "full"] } },
    }));
    expect((await getEligibleRoutingCandidates("tenant-1", undefined, { numberId: null })).map(({ id }) => id)).toEqual(["legacy"]);
    expect((await getEligibleRoutingCandidates("tenant-1")).map(({ id }) => id)).toEqual(["legacy", "primary", "secondary", "no-read", "foreign-role"]);
  });
});

describe("mobile team directory", () => {
  it("exposes operational presence without leaking shift or leave configuration", () => {
    const directory = toAgentDirectoryMember({
      id: "agent-1",
      name: "Asha Singh",
      email: "asha@example.com",
      role: "AGENT",
      status: "ACTIVE",
      assignedTeam: { id: "team-1", name: "Sales" },
      configured: true,
      liveOnline: true,
      openConversationCount: 3,
      config: normalizeAgentWorkforceConfig({
        availability: "AVAILABLE",
        weeklyShifts: [
          { id: "shift-1", dayOfWeek: 1, startMinute: 540, endMinute: 1020 },
        ],
        timeOff: [
          {
            id: "leave-1",
            startsAt: "2026-08-21T09:00:00.000Z",
            endsAt: "2026-08-21T17:00:00.000Z",
            reason: "Private appointment",
          },
        ],
      }),
      eligibility: {
        eligible: true,
        reasons: [],
        onShift: true,
        onTimeOff: false,
        remainingCapacity: 7,
      },
    });

    expect(directory).toEqual({
      id: "agent-1",
      name: "Asha Singh",
      email: "asha@example.com",
      role: "AGENT",
      assignedTeam: { id: "team-1", name: "Sales" },
      availability: "AVAILABLE",
      liveOnline: true,
      eligibleForRouting: true,
      openConversationCount: 3,
    });
    expect(directory).not.toHaveProperty("config");
  });
});

describe("appointment assignee boundary", () => {
  it("pins the lookup to the tenant and active workforce roles", async () => {
    mocks.userFindFirst.mockResolvedValue({
      id: "agent_1",
      name: "Agent",
      role: "AGENT",
    });

    await expect(
      assertAssignableWorkforceMember(
        "tenant_1",
        "agent_1",
        UserRole.TEAM_LEAD,
      ),
    ).resolves.toEqual({ id: "agent_1", name: "Agent" });
    expect(mocks.userFindFirst).toHaveBeenCalledWith({
      where: {
        id: "agent_1",
        tenantId: "tenant_1",
        status: "ACTIVE",
        role: { in: ["AGENT", "TEAM_LEAD"] },
      },
      select: { id: true, name: true, role: true },
    });
  });

  it("does not let a team lead assign another team lead", async () => {
    mocks.userFindFirst.mockResolvedValue({
      id: "lead_2",
      name: "Peer",
      role: "TEAM_LEAD",
    });

    await expect(
      assertAssignableWorkforceMember("tenant_1", "lead_2", UserRole.TEAM_LEAD),
    ).rejects.toThrow(/active member/i);
  });
});
