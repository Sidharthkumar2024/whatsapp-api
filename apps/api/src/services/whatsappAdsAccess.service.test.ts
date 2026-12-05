import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, Permissions, UserRole } from "@nexaflow/shared";

const m = vi.hoisted(() => ({ actor: vi.fn(), features: vi.fn(), history: vi.fn(), numbers: vi.fn(), sender: vi.fn(), senders: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { user: { findFirst: m.actor } } }));
vi.mock("./features.service", () => ({ getUserFeatures: m.features }));
vi.mock("./channelAvailability.service", () => ({ assertConversationHistoryChannelAvailable: m.history }));
vi.mock("./wabaNumber.service", () => ({ listNumbers: m.numbers, resolveSendIdentity: m.sender, resolveSendIdentities: m.senders }));

import { adsNumberOptions, assertWhatsAppAdsActorUnchanged, whatsappAdsActor } from "./whatsappAdsAccess.service";

const scope = { tenantId: "tenant-a", userId: "member-a" };
const permissions = [Permissions.META_ADS_VIEW, Permissions.CONVERSATION_READ, Permissions.META_ADS_MANAGE, Permissions.FLOW_PUBLISH, Permissions.CONTACT_READ];
const features = (change: Record<string, boolean> = {}) => ({ adsIntegration: true, channelWhatsApp: true, flows: true, crm: true, ...change });
function customRole(change = {}) {
  return { tenantId: scope.tenantId, permissions: [...permissions] as string[], chatScope: "team", numberIds: ["number-a", "number-b"], maskPhone: false, allowExport: true, ...change };
}
function member(change: { role?: UserRole; assignedTeamId?: string | null; customRole?: ReturnType<typeof customRole> | null } = {}) {
  return { role: UserRole.BUSINESS_ADMIN, assignedTeamId: "team-a", customRole: customRole(), ...change };
}

beforeEach(() => {
  vi.clearAllMocks();
  m.actor.mockResolvedValue(member()); m.features.mockResolvedValue(features()); m.history.mockResolvedValue(undefined);
  m.numbers.mockResolvedValue([]); m.sender.mockResolvedValue(null); m.senders.mockResolvedValue(new Map());
});

describe("WhatsApp Ads access snapshots", () => {
  it("freshly rechecks the same active actor, tenant and parent before retaining a result", async () => {
    const original = await whatsappAdsActor(scope);
    const fresh = await assertWhatsAppAdsActorUnchanged(scope, original);
    expect(fresh).not.toBe(original);
    expect(m.actor).toHaveBeenCalledTimes(2);
    expect(m.actor).toHaveBeenLastCalledWith(expect.objectContaining({ where: {
      id: scope.userId, tenantId: scope.tenantId, status: "ACTIVE",
      tenant: { status: "ACTIVE", OR: [{ parentTenantId: null }, { parentTenant: { status: "ACTIVE" } }] },
    } }));
    expect(m.features).toHaveBeenLastCalledWith(scope.tenantId, scope.userId);
    expect(m.history).toHaveBeenLastCalledWith("WHATSAPP", scope.tenantId);
    expect(fresh.conditions).toEqual([
      { OR: [{ agentId: scope.userId }, { teamId: "team-a" }] },
      { channel: { not: "TELEGRAM" }, OR: [{ wabaNumberId: { in: ["number-a", "number-b"] } }, { wabaNumberId: null, tenant: { wabaNumbers: { some: { id: { in: ["number-a", "number-b"] }, isPrimary: true } } } }] },
    ]);
  });

  it.each(["read", "manage", "export"] as const)("accepts an unchanged %s actor through the explicitly supplied transaction", async mode => {
    const txRead = vi.fn().mockResolvedValue(member());
    const tx = { user: { findFirst: txRead } } as unknown as Prisma.TransactionClient;
    const original = await whatsappAdsActor(scope, mode, tx);
    await expect(assertWhatsAppAdsActorUnchanged(scope, original, mode, tx)).resolves.toMatchObject({ canExport: true });
    expect(txRead).toHaveBeenCalledTimes(2); expect(m.actor).not.toHaveBeenCalled();
  });

  it("canonicalizes permission order and number order/duplicates rather than comparing query order", async () => {
    const original = await whatsappAdsActor(scope);
    m.actor.mockResolvedValue(member({ customRole: customRole({ permissions: [...permissions].reverse(), numberIds: ["number-b", "number-a", "number-b"] }) }));
    await expect(assertWhatsAppAdsActorUnchanged(scope, original)).resolves.toMatchObject({ canManage: true });
  });

  it.each([
    ["number access narrows", { customRole: customRole({ numberIds: ["number-a"] }) }],
    ["number access widens", { customRole: customRole({ numberIds: [] }) }],
    ["role changes", { role: UserRole.TEAM_LEAD }],
    ["assigned team changes", { assignedTeamId: "team-b" }],
    ["assigned team is removed", { assignedTeamId: null }],
    ["chat scope narrows", { customRole: customRole({ chatScope: "assigned" }) }],
    ["chat scope widens", { customRole: customRole({ chatScope: "all" }) }],
    ["phone masking turns on", { customRole: customRole({ maskPhone: true }) }],
    ["export permission changes during a read", { customRole: customRole({ allowExport: false }) }],
    ["a custom permission is removed", { customRole: customRole({ permissions: permissions.filter(permission => permission !== Permissions.FLOW_PUBLISH) }) }],
    ["a custom permission is added", { customRole: customRole({ permissions: [...permissions, Permissions.CONTACT_CREATE] }) }],
    ["a custom role is removed", { customRole: null }],
  ])("rejects the old snapshot with 409 when %s", async (_label, change) => {
    const original = await whatsappAdsActor(scope);
    m.actor.mockResolvedValue(member(change));
    await expect(assertWhatsAppAdsActorUnchanged(scope, original)).rejects.toMatchObject({ statusCode: 409 });
  });

  it("also rejects an earlier masked snapshot after privacy restrictions are relaxed", async () => {
    m.actor.mockResolvedValue(member({ customRole: customRole({ maskPhone: true }) }));
    const original = await whatsappAdsActor(scope);
    m.actor.mockResolvedValue(member());
    await expect(assertWhatsAppAdsActorUnchanged(scope, original)).rejects.toMatchObject({ statusCode: 409 });
  });

  it.each(["channelWhatsApp", "flows", "crm"])("rejects a changed relevant %s flag after the original read", async flag => {
    const original = await whatsappAdsActor(scope);
    m.features.mockResolvedValue(features({ [flag]: false }));
    await expect(assertWhatsAppAdsActorUnchanged(scope, original)).rejects.toMatchObject({ statusCode: 409 });
  });

  it("ignores unrelated feature changes while preserving the current features in the fresh actor", async () => {
    const original = await whatsappAdsActor(scope);
    m.features.mockResolvedValue(features({ unrelatedFixtureFeature: false }));
    await expect(assertWhatsAppAdsActorUnchanged(scope, original)).resolves.toMatchObject({ features: { unrelatedFixtureFeature: false } });
  });

  it.each([
    ["actor is inactive or its tenant/parent is inactive", null],
    ["actor loses the base role", member({ role: UserRole.AGENT })],
    ["custom role belongs to a different tenant", member({ customRole: customRole({ tenantId: "tenant-b" }) })],
    ["Ads view is revoked", member({ customRole: customRole({ permissions: permissions.filter(permission => permission !== Permissions.META_ADS_VIEW) }) })],
    ["conversation read is revoked", member({ customRole: customRole({ permissions: permissions.filter(permission => permission !== Permissions.CONVERSATION_READ) }) })],
  ])("returns fresh 403, rather than retaining prior access, when %s", async (_label, fresh) => {
    const original = await whatsappAdsActor(scope);
    m.actor.mockResolvedValue(fresh);
    await expect(assertWhatsAppAdsActorUnchanged(scope, original)).rejects.toMatchObject({ statusCode: 403 });
  });

  it("rechecks manage permission in manage mode", async () => {
    const original = await whatsappAdsActor(scope, "manage");
    m.actor.mockResolvedValue(member({ customRole: customRole({ permissions: permissions.filter(permission => permission !== Permissions.META_ADS_MANAGE) }) }));
    await expect(assertWhatsAppAdsActorUnchanged(scope, original, "manage")).rejects.toMatchObject({ statusCode: 403 });
  });

  it("rechecks export permission in export mode", async () => {
    const original = await whatsappAdsActor(scope, "export");
    m.actor.mockResolvedValue(member({ customRole: customRole({ allowExport: false }) }));
    await expect(assertWhatsAppAdsActorUnchanged(scope, original, "export")).rejects.toMatchObject({ statusCode: 403 });
  });

  it("fails closed when Ads is disabled after loading", async () => {
    const original = await whatsappAdsActor(scope);
    m.features.mockResolvedValue(features({ adsIntegration: false }));
    await expect(assertWhatsAppAdsActorUnchanged(scope, original)).rejects.toMatchObject({ statusCode: 403 });
  });

  it("propagates a fresh history-channel denial rather than disclosing a cached result", async () => {
    const original = await whatsappAdsActor(scope);
    const denial = new ApiError(ErrorCodes.FORBIDDEN, 403, "History was disabled.");
    m.history.mockRejectedValue(denial);
    await expect(assertWhatsAppAdsActorUnchanged(scope, original)).rejects.toBe(denial);
  });

  it("propagates a failed permission refresh without falling back to the original actor", async () => {
    const original = await whatsappAdsActor(scope);
    const failure = new Error("Permission store unavailable"); m.features.mockRejectedValue(failure);
    await expect(assertWhatsAppAdsActorUnchanged(scope, original)).rejects.toBe(failure);
  });
});

describe("number options preserve current scope and privacy", () => {
  const number = (id: string, change = {}) => ({ id, phoneNumberId: `provider-${id}`, wabaId: "waba-a", label: "Private line", displayPhoneNumber: "+1 202 555 0101", isPrimary: id === "number-a", status: "ACTIVE", ...change });

  it("batch-resolves only visible active numbers and never exposes stored credentials", async () => {
    const actor = await whatsappAdsActor(scope);
    m.numbers.mockResolvedValue([number("number-a"), number("number-b", { status: "DISABLED" }), number("hidden-number")]);
    m.senders.mockResolvedValue(new Map([["number-a", { phoneNumberId: "provider-number-a", accessToken: "secret-fixture-token" }]]));
    const options = await adsNumberOptions(scope, actor);
    expect(options.map(item => item.id)).toEqual(["number-a", "number-b"]);
    expect(m.senders).toHaveBeenCalledWith(scope.tenantId, ["number-a"]);
    expect(m.sender).not.toHaveBeenCalled();
    expect(options[0]).toMatchObject({ available: true, testPhoneNumber: "12025550101", senderRevision: expect.stringMatching(/^[a-f0-9]{64}$/) });
    expect(options[1]).toMatchObject({ available: false, senderRevision: null, testPhoneNumber: null, reason: "This number is disabled." });
    expect(JSON.stringify(options)).not.toContain("secret-fixture-token");
  });

  it("masks member options and withholds both test telephone and sender revision", async () => {
    m.actor.mockResolvedValue(member({ role: UserRole.TEAM_LEAD, customRole: customRole({ maskPhone: true, numberIds: ["number-a"] }) }));
    const actor = await whatsappAdsActor(scope);
    m.numbers.mockResolvedValue([number("number-a"), number("hidden-number")]);
    m.senders.mockResolvedValue(new Map([["number-a", { phoneNumberId: "provider-number-a", accessToken: "secret-fixture-token" }]]));
    const options = await adsNumberOptions(scope, actor);
    expect(options).toHaveLength(1);
    expect(options[0]).toMatchObject({ label: "WhatsApp number", displayPhoneNumber: "+• ••• ••• 0101", available: true, testPhoneNumber: null, senderRevision: null });
    expect(JSON.stringify(options)).not.toMatch(/Private line|12025550101|secret-fixture-token/);
  });

  it("keeps visible history without resolving sending credentials when WhatsApp sends are off", async () => {
    m.features.mockResolvedValue(features({ channelWhatsApp: false }));
    const actor = await whatsappAdsActor(scope); m.numbers.mockResolvedValue([number("number-a")]);
    expect(await adsNumberOptions(scope, actor)).toEqual([expect.objectContaining({ id: "number-a", available: false, senderRevision: null, testPhoneNumber: null })]);
    expect(m.senders).not.toHaveBeenCalled(); expect(m.sender).not.toHaveBeenCalled();
  });
});
