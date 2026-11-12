import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.JWT_SECRET ??= "test-jwt-secret-at-least-32-characters-long";
  process.env.JWT_REFRESH_SECRET ??= "test-refresh-secret-at-least-32-characters";
});
import { Permissions, UserRole } from "@nexaflow/shared";
import { customRoleRules } from "./auth";
import { requireExportAllowed, requirePermission } from "./rbac";
import { maskPhone, maskPhonesDeep, isMaskedValue, maskPhonesForRestrictedRoles } from "./privacy";
import { conversationAssignmentScope } from "../services/conversationAccess";

const role = { tenantId: "t1", permissions: [Permissions.CONVERSATION_READ], chatScope: "assigned", maskPhone: false, allowExport: true };

function run(mw: (req: any, res: any, next: (e?: unknown) => void) => void, req: Record<string, unknown>) {
  let out: unknown = "not called";
  mw(req, {}, (e?: unknown) => { out = e ?? null; });
  return out as { statusCode?: number } | null;
}

describe("customRoleRules", () => {
  it("only applies to team leads and agents", () => {
    expect(customRoleRules(UserRole.BUSINESS_ADMIN, "t1", role)).toBeNull();
    expect(customRoleRules(UserRole.AGENT, "t1", null)).toBeNull();
    expect(customRoleRules(UserRole.TEAM_LEAD, "t1", role)).toEqual({ permissions: [Permissions.CONVERSATION_READ], chatScope: "assigned", maskPhone: false, allowExport: true });
  });
  it("gives no access when the role belongs to another tenant", () => {
    expect(customRoleRules(UserRole.TEAM_LEAD, "t2", role)).toEqual({ permissions: [], chatScope: "assigned", maskPhone: true, allowExport: false });
  });
  it("never allows exports while phone numbers are hidden", () => {
    expect(customRoleRules(UserRole.AGENT, "t1", { ...role, maskPhone: true, allowExport: true })?.allowExport).toBe(false);
  });
});

describe("requirePermission with a custom role", () => {
  const base = { userId: "u1", userRole: UserRole.TEAM_LEAD };
  it("keeps what the role keeps", () => {
    expect(run(requirePermission(Permissions.CONVERSATION_READ), { ...base, customRole: { permissions: [Permissions.CONVERSATION_READ] } })).toBeNull();
  });
  it("refuses what the role removed", () => {
    expect(run(requirePermission(Permissions.CAMPAIGN_SEND), { ...base, customRole: { permissions: [Permissions.CONVERSATION_READ] } })).toMatchObject({ statusCode: 403 });
  });
  it("never grants what the base role lacks, even if listed", () => {
    expect(run(requirePermission(Permissions.BILLING_MANAGE), { ...base, customRole: { permissions: [Permissions.BILLING_MANAGE] } })).toMatchObject({ statusCode: 403 });
  });
  it("is unchanged for members without a custom role", () => {
    expect(run(requirePermission(Permissions.CAMPAIGN_SEND), { ...base, customRole: null })).toBeNull();
  });
});

describe("requireExportAllowed", () => {
  it("blocks only members whose role blocks exports", () => {
    expect(run(requireExportAllowed, { customRole: { allowExport: false } })).toMatchObject({ statusCode: 403 });
    expect(run(requireExportAllowed, { customRole: { allowExport: true } })).toBeNull();
    expect(run(requireExportAllowed, {})).toBeNull();
  });
});

describe("chat scope", () => {
  it("narrows a team lead to assigned chats only when the role says so", () => {
    expect(conversationAssignmentScope(UserRole.TEAM_LEAD, "u1")).toEqual({});
    expect(conversationAssignmentScope(UserRole.TEAM_LEAD, "u1", "all")).toEqual({});
    expect(conversationAssignmentScope(UserRole.TEAM_LEAD, "u1", "assigned")).toEqual({ agentId: "u1" });
  });
  it("never widens an agent", () => {
    expect(conversationAssignmentScope(UserRole.AGENT, "u1", "all")).toEqual({ agentId: "u1" });
  });
});

describe("phone masking", () => {
  it("keeps only the last four digits", () => {
    expect(maskPhone("+91 98765 43210")).toBe("+•• ••••• •3210");
    expect(maskPhone("919876543210")).toBe("••••••••3210");
    expect(maskPhone("webchat:abc")).toBe("webchat:abc");
  });
  it("masks phone fields at any depth and leaves the rest", () => {
    const body = { success: true, data: { items: [{ id: "c1", phoneNumber: "+919876543210", name: "Asha", contact: { phone: "9876543210" } }], total: 1, createdAt: new Date(0) } };
    const out = maskPhonesDeep(body) as typeof body;
    expect(out.data.items[0].phoneNumber).toBe("+••••••••3210");
    expect(out.data.items[0].contact.phone).toBe("••••••3210");
    expect(out.data.items[0].name).toBe("Asha");
    expect(out.data.createdAt).toBeInstanceOf(Date);
    expect(body.data.items[0].phoneNumber).toBe("+919876543210");
    expect(isMaskedValue(out.data.items[0].phoneNumber)).toBe(true);
  });
  it("masks responses only for members whose role hides numbers", () => {
    const send = (customRole: unknown) => {
      let sent: any;
      const res: any = { json: (b: unknown) => { sent = b; return res; } };
      const req: any = {};
      maskPhonesForRestrictedRoles(req, res, () => undefined);
      req.customRole = customRole;
      res.json({ phoneNumber: "+919876543210" });
      return sent.phoneNumber;
    };
    expect(send({ maskPhone: true })).toBe("+••••••••3210");
    expect(send({ maskPhone: false })).toBe("+919876543210");
    expect(send(null)).toBe("+919876543210");
  });
});
