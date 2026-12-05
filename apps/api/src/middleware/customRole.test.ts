import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.JWT_SECRET ??= "test-jwt-secret-at-least-32-characters-long";
  process.env.JWT_REFRESH_SECRET ??= "test-refresh-secret-at-least-32-characters";
});
import { Permissions, UserRole } from "@nexaflow/shared";
import { customRoleRules } from "./auth";
import { requireExportAllowed, requirePermission } from "./rbac";
import { maskPhone, maskPhonesDeep, isMaskedValue, maskPhonesForRestrictedRoles } from "./privacy";
import { canSeeConversation, conversationAssignmentScope, isChatRestricted } from "../services/conversationAccess";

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
    expect(customRoleRules(UserRole.TEAM_LEAD, "t1", role, "team-1")).toEqual({
      permissions: [Permissions.CONVERSATION_READ], chatScope: "assigned", maskPhone: false, allowExport: true,
      teamId: "team-1", numberIds: [], signReplies: false, sessionHours: null,
    });
  });
  it("gives no access when the role belongs to another tenant", () => {
    expect(customRoleRules(UserRole.TEAM_LEAD, "t2", role)).toMatchObject({ permissions: [], chatScope: "assigned", maskPhone: true, allowExport: false, numberIds: ["-"] });
  });
  it("keeps team scope for team leads but never for agents (ADR-087)", () => {
    expect(customRoleRules(UserRole.TEAM_LEAD, "t1", { ...role, chatScope: "team" })?.chatScope).toBe("team");
    expect(customRoleRules(UserRole.AGENT, "t1", { ...role, chatScope: "team" })?.chatScope).toBe("assigned");
    expect(customRoleRules(UserRole.AGENT, "t1", { ...role, chatScope: "all" })?.chatScope).toBe("assigned");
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
    expect(conversationAssignmentScope(UserRole.TEAM_LEAD, "u1", { chatScope: "all" })).toEqual({});
    expect(conversationAssignmentScope(UserRole.TEAM_LEAD, "u1", { chatScope: "assigned" })).toEqual({ agentId: "u1" });
  });
  it("never widens an agent", () => {
    expect(conversationAssignmentScope(UserRole.AGENT, "u1", { chatScope: "all" })).toEqual({ agentId: "u1" });
    expect(conversationAssignmentScope(UserRole.AGENT, "u1", { chatScope: "team", teamId: "team-1" })).toEqual({ agentId: "u1" });
  });
  it("adds the member's team chats for team scope (ADR-087)", () => {
    expect(conversationAssignmentScope(UserRole.TEAM_LEAD, "u1", { chatScope: "team", teamId: "team-1" }))
      .toEqual({ AND: [{ OR: [{ agentId: "u1" }, { teamId: "team-1" }] }] });
    expect(conversationAssignmentScope(UserRole.TEAM_LEAD, "u1", { chatScope: "team", teamId: null })).toEqual({ agentId: "u1" });
  });
  it("limits chats to the role's numbers, with no-number chats on the primary", () => {
    expect(conversationAssignmentScope(UserRole.AGENT, "u1", { chatScope: "assigned", numberIds: ["n1"] })).toEqual({ AND: [
      { agentId: "u1" },
      { channel: { not: "TELEGRAM" }, OR: [{ wabaNumberId: { in: ["n1"] } }, { wabaNumberId: null, tenant: { wabaNumbers: { some: { id: { in: ["n1"] }, isPrimary: true } } } }] },
    ] });
  });
  it.each([UserRole.AGENT, UserRole.TEAM_LEAD])("does not lend a primary WhatsApp number’s access to an assigned Telegram chat (%s)", (role) => {
    const member = { id: "u1", role, access: { chatScope: "assigned" as const, numberIds: ["n1"] } };
    const chat = { agentId: "u1", teamId: "team-1", wabaNumberId: null, channel: "TELEGRAM" };
    expect(canSeeConversation(member, chat, "n1")).toBe(false);
    expect(canSeeConversation(member, { ...chat, wabaNumberId: "n1" }, "n1")).toBe(false);
    expect(canSeeConversation(member, { ...chat, channel: "WHATSAPP" }, "n1")).toBe(true);
    const withoutNumberLimit = { ...member, access: { chatScope: "assigned" as const, numberIds: [] } };
    expect(canSeeConversation(withoutNumberLimit, chat, "n1")).toBe(true);
    expect(canSeeConversation(withoutNumberLimit, { ...chat, agentId: "someone-else" }, "n1")).toBe(false);
  });
  it("marks who sees only part of the inbox", () => {
    expect(isChatRestricted(UserRole.TEAM_LEAD, null)).toBe(false);
    expect(isChatRestricted(UserRole.TEAM_LEAD, { chatScope: "all", numberIds: [] })).toBe(false);
    expect(isChatRestricted(UserRole.TEAM_LEAD, { chatScope: "all", numberIds: ["n1"] })).toBe(true);
    expect(isChatRestricted(UserRole.TEAM_LEAD, { chatScope: "team" })).toBe(true);
    expect(isChatRestricted(UserRole.AGENT, null)).toBe(true);
  });
  it("applies the same rule to a single loaded chat", () => {
    const lead = (access: Parameters<typeof canSeeConversation>[0]["access"]) => ({ id: "u1", role: UserRole.TEAM_LEAD, access });
    const chat = { agentId: "u2", teamId: "team-1", wabaNumberId: null };
    expect(canSeeConversation(lead(null), chat, "n1")).toBe(true);
    expect(canSeeConversation(lead({ chatScope: "assigned" }), chat, "n1")).toBe(false);
    expect(canSeeConversation(lead({ chatScope: "team", teamId: "team-1" }), chat, "n1")).toBe(true);
    expect(canSeeConversation(lead({ chatScope: "team", teamId: "team-2" }), chat, "n1")).toBe(false);
    expect(canSeeConversation(lead({ chatScope: "all", numberIds: ["n1"] }), chat, "n1")).toBe(true);
    expect(canSeeConversation(lead({ chatScope: "all", numberIds: ["n2"] }), chat, "n1")).toBe(false);
    expect(canSeeConversation(lead({ chatScope: "all", numberIds: ["n1"] }), chat, null)).toBe(false);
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
