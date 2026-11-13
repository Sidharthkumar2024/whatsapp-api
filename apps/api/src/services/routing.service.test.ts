import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  candidates: vi.fn(),
  getRedis: vi.fn(),
  incr: vi.fn(),
}));

vi.mock("./agentWorkforce.service", () => ({
  getEligibleRoutingCandidates: mocks.candidates,
}));
vi.mock("../lib/redis", () => ({ getRedis: mocks.getRedis }));

import { pickNextAgent } from "./routing.service";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getRedis.mockResolvedValue({ incr: mocks.incr });
});

describe("pickNextAgent", () => {
  it("leaves the conversation unassigned when workforce filters return no candidates", async () => {
    mocks.candidates.mockResolvedValue([]);

    await expect(pickNextAgent("tenant_1")).resolves.toBeNull();
    expect(mocks.getRedis).not.toHaveBeenCalled();
  });

  it("round-robins only across the eligible pool", async () => {
    mocks.candidates.mockResolvedValue([{ id: "a" }, { id: "b" }, { id: "c" }]);
    mocks.incr.mockResolvedValue(5);

    await expect(pickNextAgent("tenant_1")).resolves.toBe("b");
    expect(mocks.incr).toHaveBeenCalledWith("routing:{tenant_1}:tenant:cursor");
  });

  it("uses a team-specific cursor and forwards the team filter", async () => {
    mocks.candidates.mockResolvedValue([{ id: "team-agent" }]);
    mocks.incr.mockResolvedValue(1);

    await expect(pickNextAgent("tenant_1", { teamId: "team_1" })).resolves.toBe(
      "team-agent",
    );
    expect(mocks.candidates).toHaveBeenCalledWith("tenant_1", "team_1");
    expect(mocks.incr).toHaveBeenCalledWith(
      "routing:{tenant_1}:team:team_1:cursor",
    );
  });

  it("forwards the inbound number and advances only that number's round-robin cursor", async () => {
    mocks.candidates.mockResolvedValue([{ id: "number-agent" }]);
    mocks.incr.mockResolvedValue(1);
    await expect(pickNextAgent("tenant_1", { inbox: { numberId: "number_2" } })).resolves.toBe("number-agent");
    expect(mocks.candidates).toHaveBeenCalledWith("tenant_1", undefined, { numberId: "number_2" });
    expect(mocks.incr).toHaveBeenCalledWith("routing:{tenant_1}:tenant:inbox:number_2:cursor");
  });
});
