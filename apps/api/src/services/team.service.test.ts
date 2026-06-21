import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  teamCreate: vi.fn(),
  teamFindMany: vi.fn(),
  teamFindFirst: vi.fn(),
  teamUpdate: vi.fn(),
  teamDelete: vi.fn(),
  userCount: vi.fn(),
  userFindMany: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    team: {
      create: mocks.teamCreate,
      findMany: mocks.teamFindMany,
      findFirst: mocks.teamFindFirst,
      update: mocks.teamUpdate,
      delete: mocks.teamDelete,
    },
    user: { count: mocks.userCount, findMany: mocks.userFindMany },
  },
}));

import {
  createTeam,
  deleteTeam,
  listTeams,
  setTeamAgents,
  toTeamPublic,
} from "./team.service";

function dbTeam(overrides: Record<string, unknown> = {}) {
  return {
    id: "team_1",
    tenantId: "t1",
    name: "Sales",
    description: null,
    allowAutoAssign: true,
    createdAt: new Date("2026-06-01T00:00:00.000Z"),
    updatedAt: new Date("2026-06-02T00:00:00.000Z"),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("toTeamPublic", () => {
  it("projects a row + agent count and serializes dates", () => {
    const pub = toTeamPublic(dbTeam({ description: "Deals" }), 4);
    expect(pub).toMatchObject({
      id: "team_1",
      name: "Sales",
      description: "Deals",
      allowAutoAssign: true,
      agentCount: 4,
      createdAt: "2026-06-01T00:00:00.000Z",
    });
  });
});

describe("createTeam", () => {
  it("defaults allowAutoAssign to true and trims the name", async () => {
    mocks.teamCreate.mockImplementation((args: { data: Record<string, unknown> }) =>
      dbTeam(args.data),
    );
    const t = await createTeam("t1", { name: "  Support  " });
    expect(t.name).toBe("Support");
    expect(t.allowAutoAssign).toBe(true);
    expect(t.agentCount).toBe(0);
  });
});

describe("listTeams", () => {
  it("maps the agent count onto each team", async () => {
    mocks.teamFindMany.mockResolvedValue([dbTeam({ _count: { agents: 3 } })]);
    const res = await listTeams("t1");
    expect(res[0].agentCount).toBe(3);
  });
});

describe("setTeamAgents", () => {
  it("rejects agents that do not belong to the tenant", async () => {
    mocks.teamFindFirst.mockResolvedValue(dbTeam());
    mocks.userCount.mockResolvedValue(1); // only 1 of 2 ids valid
    await expect(setTeamAgents("t1", "team_1", ["u1", "u2"])).rejects.toThrow(
      /do not belong/i,
    );
    expect(mocks.teamUpdate).not.toHaveBeenCalled();
  });

  it("sets membership and returns members when all agents are valid", async () => {
    mocks.teamFindFirst.mockResolvedValue(
      dbTeam({ agents: [{ id: "u1", name: "Ann", email: "ann@x.io", role: "AGENT" }] }),
    );
    mocks.userCount.mockResolvedValue(1);
    mocks.teamUpdate.mockResolvedValue({});
    const res = await setTeamAgents("t1", "team_1", ["u1"]);
    expect(mocks.teamUpdate).toHaveBeenCalledWith({
      where: { id: "team_1" },
      data: { agents: { set: [{ id: "u1" }] } },
    });
    expect(res.members).toHaveLength(1);
    expect(res.members[0].email).toBe("ann@x.io");
  });
});

describe("deleteTeam", () => {
  it("404s when the team is not found", async () => {
    mocks.teamFindFirst.mockResolvedValue(null);
    await expect(deleteTeam("t1", "missing")).rejects.toThrow("not found");
  });
});
