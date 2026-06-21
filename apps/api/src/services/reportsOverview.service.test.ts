import { describe, expect, it } from "vitest";
import {
  openWhere,
  unassignedWhere,
  unattendedWhere,
} from "./reportsOverview.service";

describe("reports overview where-builders", () => {
  it("open = active conversations for the tenant", () => {
    expect(openWhere("t1")).toEqual({ tenantId: "t1", isActive: true });
  });
  it("unassigned = active with no agent", () => {
    expect(unassignedWhere("t1")).toEqual({
      tenantId: "t1",
      isActive: true,
      agentId: null,
    });
  });
  it("unattended = active, has inbound, never replied", () => {
    expect(unattendedWhere("t1")).toEqual({
      tenantId: "t1",
      isActive: true,
      lastInboundAt: { not: null },
      lastOutboundAt: null,
    });
  });
});
