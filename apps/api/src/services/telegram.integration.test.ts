import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@nexaflow/db";
const external = vi.hoisted(() => ({ send: vi.fn(), failAudit: false }));
vi.mock("./telegramBotApi.service", () => ({ telegramSendMessage: external.send }));
vi.mock("./features.service", () => ({ getUserFeatures: async () => ({ channelTelegram: true, integrations: true }), getTenantFeatures: async () => ({ channelTelegram: true, integrations: true }) }));
vi.mock("./routing.service", () => ({ pickNextAgent: async () => null }));
vi.mock("../lib/realtime", () => ({ emitToConversation: vi.fn() }));
vi.mock("./notification.service", () => ({ notifyTenantRoles: async () => undefined }));
vi.mock("./telegramAudit.service", async original => {
  const actual = await original<typeof import("./telegramAudit.service")>();
  return { ...actual, auditTelegram: async (tx: Parameters<typeof actual.auditTelegram>[0], scope: Parameters<typeof actual.auditTelegram>[1], ...args: [string, string, import("./telegramAudit.service").TelegramAuditMeta?]) => {
    if (external.failAudit) await tx.auditLog.create({ data: { tenantId: scope.tenantId, userId: "nonexistent_telegram_audit_canary", action: "UPDATE", resource: "Telegram" } });
    return actual.auditTelegram(tx, scope, ...args);
  } };
});
import { encryptToken } from "../lib/tokenCrypto";
import { telegramSecretDigest } from "./telegramConnection.service";
import { acceptTelegramWebhook, processTelegramReceipt } from "./telegramInbound.service";
import { createTelegramOutbound, updateTelegramOutbound, cancelTelegramOutbound, dispatchTelegramOutbound, reconcileTelegramSends } from "./telegramOutbound.service";

describe.skipIf(process.env.NEXAFLOW_TELEGRAM_DB_TEST !== "1")("Telegram real PostgreSQL transaction boundaries", () => {
  const prefix = `telegram-fixture-${randomUUID()}`, secret = "fixture_secret_only", routeKey = randomUUID().replace(/-/g, "");
  let tenantId = "", userId = "", connectionId = "", destinationId = "", conversationId = "";
  const scope = () => ({ tenantId, userId });
  const body = (id = 1, text = "Hello") => ({ update_id: id, message: { message_id: id, date: Math.floor(Date.now() / 1000), chat: { id: 12345, type: "private", first_name: "Fixture visitor" }, from: { id: 12345, is_bot: false }, text } });
  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (url.hostname !== "127.0.0.1" || !url.port || !/^\/nexaflow_telegram_[a-z\d_]+$/.test(url.pathname)) throw new Error("A fresh dedicated nexaflow_telegram_* local database is required; previews and shared test databases are forbidden.");
    for (const value of [process.env.DATABASE_URL_POOLED, process.env.DATABASE_URL_READ]) if (value && new URL(value).href !== url.href) throw new Error("Telegram database overrides must target the same dedicated database.");
    const tenant = await prisma.tenant.create({ data: { name: prefix, type: "DIRECT", status: "ACTIVE" } }); tenantId = tenant.id;
    const user = await prisma.user.create({ data: { tenantId, email: `${prefix}@example.invalid`, name: "Fixture owner", password: "synthetic_hash_not_a_password", role: "BUSINESS_ADMIN", status: "ACTIVE" } }); userId = user.id;
    const connection = await prisma.telegramBotConnection.create({ data: { tenantId, botId: String(100000 + Math.floor(Math.random() * 900000)), displayName: "Fixture bot", encryptedToken: encryptToken("synthetic_fixture_token"), routeKey, webhookSecretDigest: telegramSecretDigest(secret), encryptedWebhookSecret: encryptToken(secret), status: "ACTIVE", createdByUserId: userId } }); connectionId = connection.id;
    await prisma.platformSetting.upsert({ where: { id: "platform" }, create: { id: "platform", channelAvailability: '{"TELEGRAM":true}' }, update: { channelAvailability: '{"TELEGRAM":true}' } });
  }, 30000);
  beforeEach(async () => {
    external.failAudit = false; external.send.mockReset();
    external.send.mockImplementation(async (_a, _b, guard) => { await guard(); return { status: "accepted", attempted: true, value: { messageId: String(Date.now()), chatId: "12345" } }; });
    await prisma.telegramOutbound.deleteMany({ where: { tenantId } });
    await prisma.telegramChatDestination.deleteMany({ where: { tenantId } });
    await prisma.conversation.deleteMany({ where: { tenantId } });
    await prisma.contact.deleteMany({ where: { tenantId } });
    await prisma.telegramUpdateReceipt.deleteMany({ where: { tenantId } });
    await prisma.telegramBotConnection.update({ where: { id: connectionId }, data: { status: "ACTIVE", revision: 1, webhookEpoch: 1, credentialRevision: 1 } });
    await acceptTelegramWebhook(routeKey, secret, body());
    const receipt = await prisma.telegramUpdateReceipt.findUniqueOrThrow({ where: { connectionId_updateId: { connectionId, updateId: "1" } } });
    await processTelegramReceipt(receipt.id);
    const dest = await prisma.telegramChatDestination.findUniqueOrThrow({ where: { connectionId_chatId: { connectionId, chatId: "12345" } } }); destinationId = dest.id; conversationId = dest.conversationId!;
    expect(conversationId).toBeTruthy();
  }, 30000);
  afterAll(async () => { if (tenantId) { await prisma.telegramOutbound.deleteMany({ where: { tenantId } }); await prisma.telegramChatDestination.deleteMany({ where: { tenantId } }); await prisma.tenant.deleteMany({ where: { id: tenantId, name: prefix } }); } await prisma.$disconnect(); });
  const input = (requestKey = randomUUID()) => ({ destinationId, body: "Fixture text", requestKey, scheduledAt: new Date(Date.now() + 3600000) });
  it("deduplicates simultaneous webhook receipts and rejects conflicting payload", async () => {
    const event = body(7);
    await Promise.all([acceptTelegramWebhook(routeKey, secret, event), acceptTelegramWebhook(routeKey, secret, event)]);
    expect(await prisma.telegramUpdateReceipt.count({ where: { connectionId, updateId: "7" } })).toBe(1);
    await expect(acceptTelegramWebhook(routeKey, secret, { ...event, message: { ...event.message, text: "Changed" } })).rejects.toThrow("different content");
  });
  it("keeps request-key same intent idempotent and changed intent conflicting", async () => {
    const value = input(), one = await createTelegramOutbound(scope(), value), two = await createTelegramOutbound(scope(), value);
    expect(two.id).toBe(one.id); expect(await prisma.telegramOutbound.count({ where: { tenantId } })).toBe(1);
    await expect(createTelegramOutbound(scope(), { ...value, body: "Different" })).rejects.toThrow("different content");
  });
  it("edits/cancels by revision, and scanner claims cannot revive cancellation", async () => {
    const value = await createTelegramOutbound(scope(), input());
    const edited = await updateTelegramOutbound(scope(), value.id, value.revision, { body: "Revised", scheduledAt: new Date(Date.now() + 7200000) });
    await expect(cancelTelegramOutbound(scope(), value.id, value.revision)).rejects.toThrow("changed");
    await cancelTelegramOutbound(scope(), value.id, edited!.revision); await dispatchTelegramOutbound(tenantId, value.id);
    expect((await prisma.telegramOutbound.findUniqueOrThrow({ where: { id: value.id } })).status).toBe("CANCELLED"); expect(external.send).not.toHaveBeenCalled();
  });
  it("rolls queue creation back on a real audit foreign-key failure", async () => {
    external.failAudit = true;
    await expect(createTelegramOutbound(scope(), input())).rejects.toThrow();
    expect(await prisma.telegramOutbound.count({ where: { tenantId } })).toBe(0); external.failAudit = false;
  });
  it("claims one send across simultaneous jobs and persists only SENT after acceptance", async () => {
    const row = await createTelegramOutbound(scope(), { ...input(), scheduledAt: null });
    await Promise.all([dispatchTelegramOutbound(tenantId, row.id), dispatchTelegramOutbound(tenantId, row.id)]);
    expect(external.send).toHaveBeenCalledOnce(); expect((await prisma.telegramOutbound.findUniqueOrThrow({ where: { id: row.id } })).status).toBe("SENT");
    expect(await prisma.message.count({ where: { conversationId, direction: "OUTBOUND", status: "SENT" } })).toBe(1);
  });
  it("UNKNOWN is never replayed, and a blind new intent is blocked", async () => {
    external.send.mockImplementation(async (_a, _b, guard) => { await guard(); return { status: "unknown", attempted: true }; });
    const row = await createTelegramOutbound(scope(), { ...input(), scheduledAt: null });
    await dispatchTelegramOutbound(tenantId, row.id); await dispatchTelegramOutbound(tenantId, row.id);
    expect(external.send).toHaveBeenCalledOnce(); expect((await prisma.telegramOutbound.findUniqueOrThrow({ where: { id: row.id } })).status).toBe("UNKNOWN");
    await expect(createTelegramOutbound(scope(), input())).rejects.toThrow("explicitly acknowledge");
    expect((await prisma.conversation.findUniqueOrThrow({ where: { id: conversationId } })).chatbotPaused).toBe(true);
  });
  it("interrupted sends become UNKNOWN without provider replays", async () => {
    const row = await createTelegramOutbound(scope(), input());
    await prisma.telegramOutbound.update({ where: { id: row.id }, data: { status: "SENDING", claimedAt: new Date(Date.now() - 3600000), claimToken: "interrupted" } });
    await reconcileTelegramSends(); await dispatchTelegramOutbound(tenantId, row.id);
    expect((await prisma.telegramOutbound.findUniqueOrThrow({ where: { id: row.id } })).status).toBe("UNKNOWN"); expect(external.send).not.toHaveBeenCalled();
  });
  it("a persisted schedule cannot dispatch after its platform Owner is downgraded", async () => {
    await prisma.user.update({ where: { id: userId }, data: { role: "SUPER_ADMIN", platformRole: "OWNER" } });
    try {
      const row = await createTelegramOutbound(scope(), { ...input(), scheduledAt: null });
      await prisma.user.update({ where: { id: userId }, data: { platformRole: "FINANCE" } });
      await dispatchTelegramOutbound(tenantId, row.id);
      expect(external.send).not.toHaveBeenCalled();
      expect((await prisma.telegramOutbound.findUniqueOrThrow({ where: { id: row.id } })).status).toBe("FAILED");
    } finally { await prisma.user.update({ where: { id: userId }, data: { role: "BUSINESS_ADMIN", platformRole: null } }); }
  });
  it("STOP cancels queued work before native enrollment, /start restores only recipient authorization", async () => {
    const row = await createTelegramOutbound(scope(), input()); await acceptTelegramWebhook(routeKey, secret, body(2, "STOP"));
    await processTelegramReceipt((await prisma.telegramUpdateReceipt.findUniqueOrThrow({ where: { connectionId_updateId: { connectionId, updateId: "2" } } })).id);
    expect((await prisma.telegramOutbound.findUniqueOrThrow({ where: { id: row.id } })).status).toBe("CANCELLED");
    expect((await prisma.telegramChatDestination.findUniqueOrThrow({ where: { id: destinationId } })).status).toBe("REVOKED");
    expect(await prisma.nativeAiReplyJob.count({ where: { tenantId } })).toBe(0);
    await dispatchTelegramOutbound(tenantId, row.id); expect(external.send).not.toHaveBeenCalled();
    await acceptTelegramWebhook(routeKey, secret, body(3, "/start")); await processTelegramReceipt((await prisma.telegramUpdateReceipt.findUniqueOrThrow({ where: { connectionId_updateId: { connectionId, updateId: "3" } } })).id);
    expect((await prisma.telegramChatDestination.findUniqueOrThrow({ where: { id: destinationId } })).status).toBe("AUTHORIZED");
    expect((await prisma.conversation.findUniqueOrThrow({ where: { id: conversationId } })).chatbotPaused).toBe(true);
  });
});
