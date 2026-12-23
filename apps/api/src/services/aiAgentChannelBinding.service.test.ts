import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ agent: vi.fn(), saved: vi.fn(), owner: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), ig: vi.fn(), fb: vi.fn(), active: vi.fn(), flags: vi.fn() }));
vi.mock("@nexaflow/db", async () => {
  const { Prisma } = await import("@prisma/client");
  const db = { aiAgent: { findFirst: m.agent }, aiAgentChannelBinding: { findMany: m.saved, findUnique: m.owner, create: m.create, update: m.update, deleteMany: m.remove }, instagramAccount: { findMany: m.ig }, socialAccount: { findMany: m.fb }, tenant: { findFirst: m.active }, $executeRaw: vi.fn() };
  return { Prisma, prisma: { ...db, $transaction: async (fn: (db: unknown) => Promise<unknown>) => fn(db) } };
});
vi.mock("./features.service", () => ({ getTenantFeatures: m.flags }));
vi.mock("./channelAvailability.service", () => ({ CHANNEL_FEATURE_KEYS: { INSTAGRAM: "channelInstagram", FACEBOOK: "channelMessenger", WEBCHAT: "channelWebchat" } }));
import { replaceNativeChannelBindings, getNativeAccountFingerprint } from "./aiAgentChannelBinding.service";
const enabled = { channel: "INSTAGRAM" as const, accountId: "IG1", enabled: true };
beforeEach(() => {
  vi.resetAllMocks(); m.agent.mockResolvedValue({ id: "agent", status: "ACTIVE" }); m.saved.mockResolvedValue([]); m.owner.mockResolvedValue(null);
  m.active.mockResolvedValue({ id: "tenant" }); m.flags.mockResolvedValue({ aiAgents: true, channelInstagram: true, channelMessenger: true, channelWebchat: true });
  m.ig.mockResolvedValue([{ tenantId: "tenant", accessToken: "encrypted-fixture" }]);
});
it("refuses a foreign/duplicated provider account and never returns the stored credential", async () => {
  m.ig.mockResolvedValue([{ tenantId: "foreign", accessToken: "foreign-credential" }]);
  await expect(replaceNativeChannelBindings("tenant", "agent", [enabled])).rejects.toThrow("Connect an available account");
  expect(m.create).not.toHaveBeenCalled();
  m.ig.mockResolvedValue([{ tenantId: "tenant", accessToken: "one" }, { tenantId: "foreign", accessToken: "two" }]);
  expect(await getNativeAccountFingerprint("tenant", "INSTAGRAM", "IG1")).toBeNull();
});
it("refuses a foreign Website identity and inactive agent activation", async () => {
  await expect(replaceNativeChannelBindings("tenant", "agent", [{ channel: "WEBCHAT", accountId: "foreign", enabled: true }])).rejects.toThrow("Connect an available account");
  m.agent.mockResolvedValue({ id: "agent", status: "DRAFT" });
  await expect(replaceNativeChannelBindings("tenant", "agent", [enabled])).rejects.toThrow("Publish the agent");
});
it("does not overwrite another agent's account even when disabled", async () => {
  m.owner.mockResolvedValue({ id: "binding", agentId: "another-agent" });
  await expect(replaceNativeChannelBindings("tenant", "agent", [enabled])).rejects.toThrow("assigned to another AI agent");
  expect(m.update).not.toHaveBeenCalled(); expect(m.create).not.toHaveBeenCalled();
});
it("permits disabling/removing a saved disconnected binding without moving its ownership", async () => {
  m.saved.mockResolvedValue([{ id: "binding", ...enabled }]); m.ig.mockResolvedValue([]); m.owner.mockResolvedValue({ id: "binding", agentId: "agent" });
  await replaceNativeChannelBindings("tenant", "agent", [{ ...enabled, enabled: false }]);
  expect(m.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "binding", tenantId: "tenant", agentId: "agent" }, data: expect.objectContaining({ enabled: false }) }));
});
it("rejects duplicate bindings and disabled channel features before mutation", async () => {
  await expect(replaceNativeChannelBindings("tenant", "agent", [enabled, enabled])).rejects.toThrow("listed once");
  m.flags.mockResolvedValue({ aiAgents: true, channelInstagram: false });
  await expect(replaceNativeChannelBindings("tenant", "agent", [enabled])).rejects.toThrow("Connect an available account");
  expect(m.create).not.toHaveBeenCalled();
});
