import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ session: vi.fn(), user: vi.fn(), flags: vi.fn(), channel: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { user: { findFirst: m.user } } }));
vi.mock("./platformSession.service", () => ({ isPlatformSessionActive: m.session }));
vi.mock("./features.service", () => ({ getUserFeatures: m.flags }));
vi.mock("./channelAvailability.service", () => ({ assertChannelAvailable: m.channel }));
import { telegramActor, assertTelegramActorCurrent, telegramCapabilities } from "./telegramAccess.service";
const scope = { tenantId: "tenant", userId: "user" }, actor = { role: "BUSINESS_ADMIN", assignedTeamId: null, authSessionVersion: 1, customRole: null };
beforeEach(() => { vi.resetAllMocks(); m.session.mockResolvedValue(true); m.user.mockResolvedValue(actor); m.flags.mockResolvedValue({ channelTelegram: true, integrations: true }); });
it("requires current active same-tenant actor before channel/features work", async () => { m.user.mockResolvedValue(null); await expect(telegramActor(scope)).rejects.toThrow("permissions"); expect(m.flags).not.toHaveBeenCalled(); expect(m.user).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: "user", tenantId: "tenant", status: "ACTIVE" }) })); });
it("denies WhatsApp-number restricted members even if that primary is visible", async () => { m.user.mockResolvedValue({ ...actor, role: "TEAM_LEAD", customRole: { tenantId: "tenant", permissions: ["conversation:read", "conversation:reply"], chatScope: "all", numberIds: ["primary"] } }); await expect(telegramActor(scope)).rejects.toThrow("restricted"); expect(m.flags).not.toHaveBeenCalled(); });
it("keeps assignment scope for unrestricted agents", async () => { m.user.mockResolvedValue({ ...actor, role: "AGENT" }); expect((await telegramActor(scope, "reply")).conditions).toEqual([{ agentId: "user" }]); });
it("never lets support impersonation mutate the bot connection", async () => { await expect(telegramActor({ ...scope, impersonating: true }, "manage")).rejects.toThrow("permissions"); });
it("rejects stale role/session state before releasing results", async () => { const before = await telegramActor(scope); m.user.mockResolvedValue({ ...actor, authSessionVersion: 2 }); await expect(assertTelegramActorCurrent(scope, before)).rejects.toThrow("access changed"); });
it("returns safe disabled capability without touching connection secrets or provider", async () => { m.flags.mockResolvedValue({ channelTelegram: false, integrations: true }); expect(await telegramCapabilities(scope)).toMatchObject({ enabled: false, canManage: false, canReply: false, text: false, scheduling: false }); expect(m.channel).not.toHaveBeenCalled(); });
it("still denies restricted members on disabled capability endpoint", async () => { m.user.mockResolvedValue({ ...actor, customRole: { tenantId: "tenant", permissions: [], numberIds: ["primary"], chatScope: "all" } }); await expect(telegramCapabilities(scope)).rejects.toThrow("permissions"); });
it("fails closed when the per-user channel is not enabled", async () => { m.flags.mockResolvedValue({ channelTelegram: false, integrations: true }); await expect(telegramActor(scope, "reply")).rejects.toThrow("unavailable"); });

it.each(["OPERATIONS", "FINANCE", "SUPPORT", "AUDITOR"])("platform %s keeps reads but cannot manage, send or stop under Owner-only central fallback", async platformRole => {
  m.user.mockResolvedValue({ ...actor, role: "SUPER_ADMIN", platformRole });
  expect(await telegramCapabilities(scope)).toMatchObject({ enabled: true, canManage: false, canReply: false, canDisconnect: false, canCancel: false });
  await expect(telegramActor(scope, "manage")).rejects.toThrow("permissions");
  await expect(telegramActor(scope, "reply")).rejects.toThrow("permissions");
});
it.each(["OWNER", null])("platform %s retains Owner effect authority", async platformRole => { m.user.mockResolvedValue({ ...actor, role: "SUPER_ADMIN", platformRole }); expect((await telegramActor(scope, "manage")).canManage).toBe(true); });
it("a platform downgrade invalidates the earlier actor snapshot before a scheduled effect", async () => { m.user.mockResolvedValue({ ...actor, role: "SUPER_ADMIN", platformRole: "OWNER" }); const before = await telegramActor(scope, "reply"); m.user.mockResolvedValue({ ...actor, role: "SUPER_ADMIN", platformRole: "FINANCE" }); await expect(assertTelegramActorCurrent(scope, before, "reply")).rejects.toThrow("permissions"); });
it("HTTP actors bind the middleware session version rather than adopting a newly revoked version", async () => { m.user.mockResolvedValue(null); await expect(telegramActor({ ...scope, authSessionVersion: 7 })).rejects.toThrow("permissions"); expect(m.user).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ authSessionVersion: 7 }) })); expect(m.flags).not.toHaveBeenCalled(); });
it("revoked platform browser session cannot continue even with a matching actor version", async () => { m.session.mockResolvedValue(false); await expect(telegramActor({ ...scope, authSessionVersion: 1, platformSessionId: "expired-fixture" })).rejects.toThrow("permissions"); expect(m.session).toHaveBeenCalledWith("expired-fixture", "user", 1); expect(m.flags).not.toHaveBeenCalled(); });
