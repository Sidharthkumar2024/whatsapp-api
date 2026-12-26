import { describe, expect, it, vi } from "vitest";
vi.mock("@nexaflow/db", () => ({ prisma: {} }));
import { crmScope, dealScope, quotationScope, requireCrmAccess } from "./crmAccess.service";
import type { RequestWithAuth } from "../middleware/auth";

const actor = (userRole: string, crm?: string, teamId?: string) => ({ userRole, userId: "u1", customRole: crm ? { crmScope: crm, teamId } : null }) as unknown as RequestWithAuth;

describe("who sees deals", () => {
  it("lets a custom role narrow a base role, never widen it", () => {
    expect(crmScope(actor("BUSINESS_ADMIN", "none"))).toBe("all");
    expect(crmScope(actor("AGENT"))).toBe("own");
    expect(crmScope(actor("AGENT", "all"))).toBe("own");
    expect(crmScope(actor("AGENT", "none"))).toBe("none");
    expect(crmScope(actor("TEAM_LEAD"))).toBe("all");
    expect(crmScope(actor("TEAM_LEAD", "team"))).toBe("team");
  });
  it("turns the scope into a filter, and a team scope without a team into own deals", () => {
    expect(dealScope(actor("TEAM_LEAD"))).toEqual({});
    expect(dealScope(actor("AGENT"))).toEqual({ AND: [{ assigneeId: "u1" }] });
    expect(dealScope(actor("TEAM_LEAD", "team"))).toEqual({ AND: [{ assigneeId: "u1" }] });
    expect(JSON.stringify(dealScope(actor("TEAM_LEAD", "team", "t1")))).toContain('"assignedTeamId":"t1"');
    expect(dealScope(actor("AGENT", "none"))).toEqual({ AND: [{ id: { in: [] } }] });
    expect(quotationScope(actor("AGENT"))).toEqual({ AND: [{ OR: [{ ownerId: "u1" }, { lead: { is: { AND: [{ assigneeId: "u1" }] } } }] }] });
  });
  it("closes the CRM to roles without it", () => {
    const next = vi.fn();
    requireCrmAccess(actor("AGENT", "none"), {} as never, next);
    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 403 });
    requireCrmAccess(actor("AGENT"), {} as never, next);
    expect(next.mock.calls[1][0]).toBeUndefined();
  });
});
