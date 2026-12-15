import { beforeEach, describe, expect, it, vi } from "vitest";
import { Permissions, UserRole } from "@nexaflow/shared";

const m = vi.hoisted(() => ({ user: vi.fn(), numbers: vi.fn(), calls: vi.fn(), count: vi.fn() }));
vi.mock("@nexaflow/db", async importOriginal => {
  const actual = await importOriginal<typeof import("@nexaflow/db")>();
  return { ...actual, prisma: { user: { findFirst: m.user }, wabaNumber: { findMany: m.numbers }, whatsAppCallSession: { findMany: m.calls, count: m.count } } };
});
import { listWhatsAppCallHistory, whatsAppCallHistoryQuerySchema } from "./whatsappCalling.service";

const permissions = [Permissions.WHATSAPP_CALL_ANSWER, Permissions.CONVERSATION_READ, Permissions.CONVERSATION_REPLY];
const actor = { tenantId: "tenant-a", userId: "agent-a", userRole: UserRole.AGENT };
const number = { id: "number-a", label: "Support", displayPhoneNumber: "+919000000001" };
const row = {
  id: "call-a", tenantId: "tenant-a", wabaNumberId: "number-a", conversationId: "conversation-a",
  callerName: "Customer", callerPhone: "+919000000002", status: "ENDED", createdAt: new Date("2026-12-15T04:00:00Z"),
  connectedAt: new Date("2026-12-15T04:00:05Z"), endedAt: new Date("2026-12-15T04:01:00Z"), durationSeconds: 55, endReason: "provider_terminated",
  claimedBy: { id: "agent-a", tenantId: "tenant-a", name: "Teammate" },
  offerEncrypted: "DO_NOT_EXPOSE_OFFER", answerEncrypted: "DO_NOT_EXPOSE_ANSWER", claimTokenHash: "DO_NOT_EXPOSE_CLAIM", callerIdentity: "DO_NOT_EXPOSE_BSUID",
};
const currentUser = (customRole: Record<string, unknown> | null = null) => ({ id: "agent-a", tenantId: "tenant-a", role: UserRole.AGENT, assignedTeamId: "team-a", customRole });

beforeEach(() => {
  vi.clearAllMocks();
  m.user.mockResolvedValue(currentUser()); m.numbers.mockResolvedValue([number]);
  m.calls.mockResolvedValue([row]); m.count.mockResolvedValue(1);
});

describe("WhatsApp call history access and read model", () => {
  it("freshly checks active membership and scopes both rows and counts before pagination", async () => {
    const result = await listWhatsAppCallHistory(actor, { page: "2", pageSize: "10", status: "ANSWERED", numberId: number.id });
    expect(m.user).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: actor.userId, tenantId: actor.tenantId, status: "ACTIVE", tenant: expect.objectContaining({ status: "ACTIVE" }) }) }));
    const args = m.calls.mock.calls[0][0];
    expect(args).toMatchObject({ skip: 10, take: 10, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
    expect(args.where).toEqual({ AND: [
      { tenantId: "tenant-a", wabaNumber: { is: { tenantId: "tenant-a", status: "ACTIVE" } }, conversation: { is: { tenantId: "tenant-a", channel: "WHATSAPP", agentId: "agent-a" } } },
      { connectedAt: { not: null }, status: { in: ["CONNECTED", "ENDED"] } },
      { wabaNumberId: "number-a" },
    ] });
    expect(m.count).toHaveBeenCalledWith({ where: args.where });
    expect(result).toMatchObject({ page: 2, pageSize: 10, total: 1, totalPages: 1 });
  });
  it("uses the current custom-role number and assignment restrictions instead of stale token scope", async () => {
    const freshRole = { tenantId: "tenant-a", permissions, chatScope: "all", numberIds: ["number-b"], maskPhone: true, allowExport: false };
    m.user.mockResolvedValue(currentUser(freshRole));
    m.numbers.mockResolvedValue([{ ...number, id: "number-b" }]);
    const stale = { ...actor, customRole: { permissions, chatScope: "assigned" as const, numberIds: ["number-a"], maskPhone: false, allowExport: false } };
    await listWhatsAppCallHistory(stale, {});
    expect(m.numbers.mock.calls[0][0].where).toMatchObject({ tenantId: "tenant-a", status: "ACTIVE", id: { in: ["number-b"] } });
    expect(m.calls.mock.calls[0][0].where.AND[0]).toMatchObject({
      wabaNumber: { is: { id: { in: ["number-b"] } } },
      conversation: { is: { tenantId: "tenant-a", channel: "WHATSAPP", AND: expect.arrayContaining([{ agentId: "agent-a" }]) } },
    });
  });
  it("selects explicit history fields and strips signalling even if a repository fixture returns extra fields", async () => {
    const result = await listWhatsAppCallHistory(actor, {});
    const select = m.calls.mock.calls[0][0].select;
    expect(select).not.toHaveProperty("offerEncrypted"); expect(select).not.toHaveProperty("answerEncrypted"); expect(select).not.toHaveProperty("claimTokenHash");
    expect(result.calls[0]).toMatchObject({ id: "call-a", caller: "Customer", agent: { id: "agent-a", name: "Teammate" }, number: { id: number.id, label: "Support", phone: number.displayPhoneNumber } });
    expect(JSON.stringify(result)).not.toMatch(/DO_NOT_EXPOSE|offerEncrypted|answerEncrypted|claimTokenHash|callerIdentity|tenantId/);
  });
  it("uses the team lead's current team assignment when the token has an older team", async () => {
    m.user.mockResolvedValue({ ...currentUser({ tenantId: "tenant-a", permissions, chatScope: "team", numberIds: [], maskPhone: false, allowExport: false }), role: UserRole.TEAM_LEAD, assignedTeamId: "team-b" });
    await listWhatsAppCallHistory({ ...actor, userRole: UserRole.TEAM_LEAD, customRole: { permissions, chatScope: "team", teamId: "team-a", numberIds: [], maskPhone: false, allowExport: false } }, {});
    expect(m.calls.mock.calls[0][0].where.AND[0].conversation.is.AND).toEqual([
      { OR: [{ agentId: "agent-a" }, { teamId: "team-b" }] },
    ]);
  });
  it("handles a missed call with no claimed agent or caller phone without inventing identity", async () => {
    m.calls.mockResolvedValue([{ ...row, status: "MISSED", callerName: null, callerPhone: null, claimedBy: null, connectedAt: null, durationSeconds: null }]);
    const result = await listWhatsAppCallHistory(actor, {});
    expect(result.calls[0]).toMatchObject({ caller: "WhatsApp caller", agent: null, connectedAt: null, durationSeconds: null });
  });
  it("masks caller identity and number phone and does not expose a claimed agent from another tenant", async () => {
    m.user.mockResolvedValue(currentUser({ tenantId: "tenant-a", permissions, chatScope: "assigned", numberIds: [], maskPhone: true, allowExport: false }));
    m.calls.mockResolvedValue([{ ...row, claimedBy: { id: "foreign-agent", tenantId: "tenant-b", name: "DO_NOT_EXPOSE_FOREIGN_AGENT" } }]);
    const result = await listWhatsAppCallHistory(actor, {});
    expect(result.calls[0].caller).toBe("WhatsApp caller"); expect(result.calls[0].agent).toBeNull();
    expect(result.numbers[0]).not.toHaveProperty("phone"); expect(result.calls[0].number).not.toHaveProperty("phone");
    expect(JSON.stringify(result)).not.toMatch(/900000000|Customer|FOREIGN/);
  });
  it("rejects a number outside current scope rather than returning an unfiltered page", async () => {
    await expect(listWhatsAppCallHistory(actor, { numberId: "number-foreign" })).rejects.toMatchObject({ statusCode: 404 });
    expect(m.calls).not.toHaveBeenCalled(); expect(m.count).not.toHaveBeenCalled();
  });
  it("does not read calls when membership or the calling grant has been revoked", async () => {
    m.user.mockResolvedValueOnce(null);
    await expect(listWhatsAppCallHistory(actor, {})).rejects.toMatchObject({ statusCode: 403 });
    m.user.mockResolvedValueOnce(currentUser({ tenantId: "tenant-a", permissions: [Permissions.CONVERSATION_READ, Permissions.CONVERSATION_REPLY], chatScope: "assigned", maskPhone: false, allowExport: false }));
    await expect(listWhatsAppCallHistory(actor, {})).rejects.toMatchObject({ statusCode: 403 });
    expect(m.numbers).not.toHaveBeenCalled(); expect(m.calls).not.toHaveBeenCalled();
  });
  it("keeps support, foreign-member and non-calling role histories private", async () => {
    await expect(listWhatsAppCallHistory({ ...actor, actorUserId: "support" }, {})).rejects.toMatchObject({ statusCode: 403 });
    await expect(listWhatsAppCallHistory({ ...actor, userRole: UserRole.WHITE_LABEL_ADMIN }, {})).rejects.toMatchObject({ statusCode: 403 });
    m.user.mockResolvedValueOnce(null);
    await expect(listWhatsAppCallHistory({ ...actor, tenantId: "tenant-b" }, {})).rejects.toMatchObject({ statusCode: 403 });
    expect(m.user.mock.calls[0][0].where.tenantId).toBe("tenant-b"); expect(m.calls).not.toHaveBeenCalled();
  });
  it("keeps caller-less standalone history available only to Business Admin", async () => {
    m.user.mockResolvedValue(currentUser(null));
    await listWhatsAppCallHistory(actor, {});
    expect(m.calls.mock.calls[0][0].where.AND[0]).toHaveProperty("conversation");
    m.user.mockResolvedValue({ ...currentUser(), role: UserRole.BUSINESS_ADMIN });
    await listWhatsAppCallHistory({ ...actor, userRole: UserRole.BUSINESS_ADMIN }, {});
    expect(m.calls.mock.calls[1][0].where.AND[0].OR).toEqual([
      { conversation: { is: { tenantId: "tenant-a", channel: "WHATSAPP" } } }, { conversationId: null },
    ]);
  });
  it("uses an inclusive start and exclusive end across the caller-selected calendar's DST transition", async () => {
    await listWhatsAppCallHistory(actor, { from: "2026-03-07T00:00:00-08:00", to: "2026-03-09T00:00:00-07:00" });
    expect(m.calls.mock.calls[0][0].where.AND[2].createdAt).toEqual({ gte: new Date("2026-03-07T08:00:00Z"), lt: new Date("2026-03-09T07:00:00Z") });
    expect(m.count.mock.calls[0][0].where).toEqual(m.calls.mock.calls[0][0].where);
  });
  it.each([["MISSED", "MISSED"], ["DECLINED", "REJECTED"], ["FAILED", "FAILED"]])("maps %s to persisted %s while keeping the filter before pagination", async (requested, persisted) => {
    await listWhatsAppCallHistory(actor, { status: requested });
    expect(m.calls.mock.calls[0][0]).toMatchObject({ where: { AND: expect.arrayContaining([{ status: persisted }]) }, take: 25, skip: 0 });
  });
  it("bounds pages and rejects non-scalar, malformed, reversed or unknown history parameters", () => {
    for (const query of [{ page: 0 }, { page: 10001 }, { page: ["1"] }, { pageSize: "101" }, { pageSize: "1.5" }, { status: "CONNECTED" }, { numberId: [number.id] }, { from: "2026-02-30T00:00:00Z" }, { from: "2026-12-16T00:00:00Z", to: "2026-12-15T00:00:00Z" }, { tenantId: "foreign" }]) {
      expect(whatsAppCallHistoryQuerySchema.safeParse(query).success, JSON.stringify(query)).toBe(false);
    }
    expect(whatsAppCallHistoryQuerySchema.parse({})).toEqual({ page: 1, pageSize: 25 });
  });
});
