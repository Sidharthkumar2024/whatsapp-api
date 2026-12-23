import express, { type Request, type Response, type NextFunction } from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, Permissions, RolePermissions, UserRole } from "@nexaflow/shared";
import needsAttention from "./needs-attention.routes";

vi.hoisted(() => { process.env.JWT_SECRET ??= "attention-fixture-signing-key-only"; });
const mocks = vi.hoisted(() => ({ actor: vi.fn(), chats: vi.fn(), attempts: vi.fn(), campaigns: vi.fn(), groups: vi.fn(), campaignNames: vi.fn(), subscription: vi.fn(), numbers: vi.fn(), numberRows: vi.fn(), history: vi.fn(), features: vi.fn(), health: vi.fn(), billing: vi.fn() }));
vi.mock("@nexaflow/db", async original => ({ ...await original<typeof import("@nexaflow/db")>(), prisma: {
  user: { findFirst: mocks.actor }, conversation: { count: mocks.chats }, message: { count: mocks.attempts, groupBy: mocks.groups },
  campaign: { count: mocks.campaigns, findMany: mocks.campaignNames }, subscription: { findFirst: mocks.subscription },
  wabaNumber: { count: mocks.numbers, findMany: mocks.numberRows },
} }));
vi.mock("../services/channelAvailability.service", () => ({ getConversationHistoryChannelAvailability: mocks.history }));
vi.mock("../services/wabaNumber.service", () => ({ checkNumberHealth: mocks.health }));
vi.mock("../services/metaSignup.service", () => ({ recheckTenantMetaBilling: mocks.billing }));
vi.mock("../services/features.service", () => ({ getUserFeatures: mocks.features }));
vi.mock("../middleware/auth", async original => ({ ...await original<typeof import("../middleware/auth")>(),
  requireAuth: (req: Request, _res: Response, next: NextFunction) => req.get("x-fixture-auth") === "yes" ? next() : next(new ApiError("UNAUTHORIZED", 401, "Authentication required.")),
  requireTenantScope: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
let server: Server, base: string;
beforeAll(async () => {
  const app = express();
  app.use((req, _res, next) => { Object.assign(req, { tenantId: "tenant-a", userId: "operator", userRole: req.get("x-role") ?? "BUSINESS_ADMIN" }); next(); });
  app.use("/needs-attention", needsAttention);
  app.use((error: ApiError, _req: Request, res: Response, _next: NextFunction) => res.status(error.statusCode ?? 500).json({ code: error.code }));
  await new Promise<void>(resolve => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address(); if (!address || typeof address === "string") throw new Error("Fixture server did not start.");
  base = `http://127.0.0.1:${address.port}/needs-attention`;
});
afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));
function actor(role: string = "BUSINESS_ADMIN", customRole: unknown = null) { return { id: "operator", tenantId: "tenant-a", role, assignedTeamId: "team-a", customRole }; }
function custom(permissions: string[], scope = "all", tenantId = "tenant-a") { return { tenantId, permissions, chatScope: scope, numberIds: ["number-a"], maskPhone: true, allowExport: false, signReplies: false, sessionHours: null }; }
async function request(role = "BUSINESS_ADMIN") { const response = await fetch(base, { headers: { "x-fixture-auth": "yes", "x-role": role } }); return { status: response.status, cache: response.headers.get("cache-control"), body: await response.json() }; }
beforeEach(() => {
  vi.clearAllMocks();
  mocks.actor.mockResolvedValue(actor()); mocks.chats.mockResolvedValue(3); mocks.attempts.mockResolvedValue(7); mocks.campaigns.mockResolvedValue(2);
  mocks.groups.mockResolvedValue([{ campaignId: "campaign-a", _count: { _all: 7 } }]); mocks.campaignNames.mockResolvedValue([{ id: "campaign-a", name: "Past campaign" }]);
  mocks.subscription.mockResolvedValue({ status: "ACTIVE", isTrial: false, trialEndsAt: null, currentPeriodEnd: new Date(Date.now() + 2 * 86_400_000), plan: { priceInPaisa: 100 } });
  mocks.numbers.mockResolvedValue(1); mocks.numberRows.mockResolvedValue([{ label: "Support", status: "ACTIVE", qualityRating: "RED", accountStatus: null }]);
  mocks.health.mockResolvedValue({ status: "available", messagingStatus: "AVAILABLE", verificationStatus: "VERIFIED" }); mocks.billing.mockResolvedValue({ status: "available" });
  mocks.history.mockResolvedValue({ channels: { WHATSAPP: true } }); mocks.features.mockResolvedValue({ campaigns: true });
});

describe("read-only Needs attention", () => {
  it("surfaces blocked messaging, expired verification and confirmed billing without treating them as missing inbound proof", async () => {
    mocks.numberRows.mockImplementation(({ select }) => Promise.resolve(select.id ? [{ id: "number-a", label: "Salon", isPrimary: true }] : []));
    mocks.health.mockResolvedValue({ status: "available", messagingStatus: "BLOCKED", verificationStatus: "EXPIRED", entities: [{ type: "WABA", messagingStatus: "BLOCKED" }] });
    mocks.billing.mockResolvedValue({ status: "action_required", errorCode: "141006" });
    const section = (await request()).body.data.connection;
    expect(section.count).toBe(2);
    expect(section.items[0].detail).toContain("Phone code verification expired");
    expect(section.items[0].detail).toContain("messaging blocked");
    expect(section.items[1]).toMatchObject({ label: "Meta payment needs attention", href: "/whatsapp-settings" });
    expect(section.items[1].detail).toContain("does not establish why an incoming message is missing");
    expect(mocks.health).toHaveBeenCalledWith("tenant-a", "number-a");
  });
  it("preserves unknown provider results and bounds checks to five numbers", async () => {
    mocks.numberRows.mockImplementation(({ select }) => Promise.resolve(select.id ? Array.from({ length: 6 }, (_, i) => ({ id: `number-${i}`, label: "Number", isPrimary: i === 0 })) : []));
    mocks.health.mockRejectedValue(new Error("Provider unavailable")); mocks.billing.mockResolvedValue({ status: "unknown" });
    const section = (await request()).body.data.connection;
    expect(section.status).toBe("error"); expect(section).not.toHaveProperty("count"); expect(section.note).toContain("6 checks could not confirm");
    expect(section.note).toContain("More numbers remain unchecked"); expect(mocks.health).toHaveBeenCalledTimes(5);
  });
  it("does not expose connection or billing checks to a number-scoped Team Lead", async () => {
    mocks.actor.mockResolvedValue(actor("TEAM_LEAD", custom([...RolePermissions[UserRole.TEAM_LEAD], Permissions.WABA_CONFIGURE])));
    const section = (await request("TEAM_LEAD")).body.data.connection;
    expect(section.status).toBe("unavailable"); expect(section).not.toHaveProperty("count");
    expect(mocks.billing).not.toHaveBeenCalled(); expect(mocks.health).not.toHaveBeenCalled();
  });
  it("returns separate exact counts, existing report links and no-store metadata", async () => {
    const result = await request(); expect(result.status).toBe(200); expect(result.cache).toBe("private, no-store");
    expect(result.body.data).toMatchObject({ unread: { count: 3 }, campaigns: { count: 7, relatedCount: 2, items: [{ href: "/campaigns/campaign-a/report" }] }, subscription: { count: 1 }, numbers: { count: 1, items: [{ label: "Support", detail: "Low quality rating" }] } });
    expect(result.body.data.campaigns.note).toContain("later successful retry does not remove");
    expect(JSON.stringify(result.body)).not.toContain("password"); expect(mocks.actor).toHaveBeenCalledTimes(2);
  });
  it("counts only visible unread inbound chats in the same tenant and snooze boundary", async () => {
    await request(); expect(mocks.chats.mock.calls[0][0].where).toMatchObject({ tenantId: "tenant-a", channel: "WHATSAPP", messages: { some: { direction: "INBOUND", readAt: null, hiddenInInbox: false } } });
    expect(mocks.chats.mock.calls[0][0].where.AND).toContainEqual({ OR: [{ snoozedUntil: null }, { snoozedUntil: { lte: expect.any(Date) } }] });
  });
  it("gives Agents only their assigned unread count, with no restricted aggregate queries", async () => {
    mocks.actor.mockResolvedValue(actor("AGENT")); const result = await request("AGENT");
    expect(result.status).toBe(200); expect(mocks.chats.mock.calls[0][0].where.AND).toContainEqual({ agentId: "operator" });
    for (const key of ["campaigns", "subscription", "numbers"]) { expect(result.body.data[key].status).toBe("unavailable"); expect(result.body.data[key]).not.toHaveProperty("count"); }
    expect(result.body.data.unread.href).toBe("/agent/inbox?channel=WHATSAPP");
    expect(mocks.attempts).not.toHaveBeenCalled(); expect(mocks.subscription).not.toHaveBeenCalled(); expect(mocks.numbers).not.toHaveBeenCalled();
  });
  it("honors fresh custom-role team and number limits without exposing campaign totals", async () => {
    mocks.actor.mockResolvedValue(actor("TEAM_LEAD", custom(RolePermissions[UserRole.TEAM_LEAD], "team")));
    const result = await request("TEAM_LEAD"); expect(result.body.data.campaigns.status).toBe("unavailable");
    expect(mocks.chats.mock.calls[0][0].where.AND).toContainEqual({ OR: [{ agentId: "operator" }, { teamId: "team-a" }] });
    expect(mocks.chats.mock.calls[0][0].where.AND).toContainEqual({ channel: { not: "TELEGRAM" }, OR: [{ wabaNumberId: { in: ["number-a"] } }, { wabaNumberId: null, tenant: { wabaNumbers: { some: { id: { in: ["number-a"] }, isPrimary: true } } } }] });
    expect(mocks.attempts).not.toHaveBeenCalled();
  });
  it("does not turn removed or foreign custom-role permission into a zero count", async () => {
    mocks.actor.mockResolvedValue(actor("AGENT", custom([Permissions.CONVERSATION_READ], "all", "tenant-b")));
    const result = await request("AGENT"); expect(result.body.data.unread.status).toBe("unavailable"); expect(result.body.data.unread).not.toHaveProperty("count"); expect(mocks.chats).not.toHaveBeenCalled();
  });
  it("requires a fresh active user, workspace and parent and rejects mutable-role mismatch", async () => {
    mocks.actor.mockResolvedValue(null); expect((await request()).status).toBe(403); expect(mocks.chats).not.toHaveBeenCalled();
    expect(mocks.actor.mock.calls[0][0].where).toMatchObject({ id: "operator", tenantId: "tenant-a", status: "ACTIVE", tenant: { status: "ACTIVE", OR: [{ parentTenantId: null }, { parentTenant: { status: "ACTIVE" } }] } });
    mocks.actor.mockResolvedValue(actor("AGENT")); expect((await request()).status).toBe(403);
  });
  it("discards aggregates after an actor or custom-role revocation during the request", async () => {
    mocks.actor.mockResolvedValueOnce(actor("TEAM_LEAD")).mockResolvedValueOnce(actor("TEAM_LEAD", custom([], "assigned")));
    expect((await request("TEAM_LEAD")).status).toBe(403);
  });
  it("keeps history-disabled and feature-disabled sections unavailable", async () => {
    mocks.history.mockResolvedValue({ channels: { WHATSAPP: false } }); mocks.features.mockResolvedValue({ campaigns: false });
    const result = await request(); expect(result.body.data.unread.status).toBe("unavailable"); expect(result.body.data.numbers.status).toBe("unavailable"); expect(result.body.data.campaigns.status).toBe("unavailable");
    expect(mocks.chats).not.toHaveBeenCalled(); expect(mocks.numbers).not.toHaveBeenCalled(); expect(mocks.attempts).not.toHaveBeenCalled();
  });
  it("reports a generic per-section query failure without pretending zero or hiding other data", async () => {
    mocks.chats.mockRejectedValue(new Error("database internal credential detail"));
    const result = await request(); expect(result.status).toBe(200); expect(result.body.data.unread.status).toBe("error"); expect(result.body.data.unread).not.toHaveProperty("count"); expect(result.body.data.campaigns.count).toBe(7); expect(JSON.stringify(result.body)).not.toContain("credential");
  });
  it("bounds failed attempts by their own creation time and both campaign/contact tenant", async () => {
    await request(); const where = mocks.attempts.mock.calls[0][0].where;
    expect(where).toMatchObject({ direction: "OUTBOUND", status: "FAILED", campaign: { is: { tenantId: "tenant-a" } }, conversation: { is: { tenantId: "tenant-a", contact: { is: { tenantId: "tenant-a" } } } } });
    expect(where.createdAt.lte.getTime() - where.createdAt.gte.getTime()).toBe(30 * 86_400_000);
    expect(mocks.groups.mock.calls[0][0].take).toBe(5);
  });
  it("does not invent a paid expiry for the free plan or a missing subscription", async () => {
    mocks.subscription.mockResolvedValue({ status: "ACTIVE", isTrial: false, currentPeriodEnd: new Date(0), plan: { priceInPaisa: 0 } });
    expect((await request()).body.data.subscription).toMatchObject({ count: 0, items: [] });
    mocks.subscription.mockResolvedValue(null); expect((await request()).body.data.subscription.note).toContain("No current software subscription");
  });
  it("uses the actual trial expiry and does not return provider identifiers or credentials", async () => {
    const trialEndsAt = new Date(Date.now() + 86_400_000);
    mocks.subscription.mockResolvedValue({ status: "ACTIVE", isTrial: true, trialEndsAt, currentPeriodEnd: new Date(Date.now() + 60 * 86_400_000), plan: { priceInPaisa: 0 } });
    const result = await request(); expect(result.body.data.subscription.items[0].detail).toContain(trialEndsAt.toISOString());
    expect(mocks.numberRows.mock.calls[0][0].select).toEqual({ label: true, status: true, qualityRating: true, accountStatus: true });
  });
  it("requires authentication before querying customer data", async () => {
    expect((await fetch(base)).status).toBe(401); expect(mocks.actor).not.toHaveBeenCalled();
  });
});
