import { randomUUID } from "node:crypto";
import { prisma } from "@nexaflow/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const provider = vi.hoisted(() => ({ refresh: vi.fn(), inspect: vi.fn(), list: vi.fn(), send: vi.fn(), effects: 0 }));
vi.mock("./productAccess.service", () => ({ assertProductEnabled: vi.fn(async () => undefined) }));
vi.mock("./socialYouTubeOAuth.service", () => ({ refreshYouTubeLiveChatCredentials: provider.refresh, youtubeOAuthEnabled: async () => false }));
vi.mock("./youtubeLiveChatTransport", () => ({ inspectYouTubeLiveVideo: provider.inspect, listYouTubeLiveChatMessages: provider.list, sendYouTubeLiveChatText: provider.send, YouTubeLiveChatError: class extends Error {} }));
import { dispatchYouTubeLiveReply } from "./youtubeLiveChatRuntime.service";
import { socialCommentAccountFingerprint } from "./youtubeLiveChatCore";
import { YOUTUBE_COMMENT_SCOPE } from "./socialCommentCore";
import { saveYouTubeLiveSettings, handoffYouTubeLiveReceipt } from "./youtubeLiveChat.service";
import * as audit from "./audit.service";

describe.skipIf(process.env.NEXAFLOW_YOUTUBE_LIVE_DB_TEST !== "1")("YouTube live chatbot on disposable PostgreSQL", () => {
  const marker = `youtube-live-fixture-${randomUUID()}`, channelId = `UC${"a".repeat(22)}`, videoId = "video000001", liveChatId = "fixture-live-chat";
  let tenantId = "", userId = "", accountId = "", foreignTenantId = "";
  const actor = () => ({ tenantId, userId });
  const rules = [{ key: "price", name: "Price", enabled: true, matchType: "CONTAINS" as const, keywords: ["price"], replyText: "See our store for prices.", priority: 0 }];
  const input = (expectedRevision = 0, dailyCap = 20) => ({ videoId, enabled: false, consent: false, rules, dailyCap, expectedRevision });
  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (url.hostname !== "127.0.0.1" || !url.port || !/^\/nexaflow_youtube_live_\d+$/.test(url.pathname)) throw new Error("Only a fresh explicit-port disposable nexaflow_youtube_live_* database is permitted.");
    for (const override of [process.env.DATABASE_URL_POOLED, process.env.DATABASE_URL_READ]) if (override && new URL(override).href !== url.href) throw new Error("Database overrides must use this same disposable database.");
    if ((await Promise.all([prisma.tenant.count(), prisma.youTubeLiveChatSettings.count(), prisma.youTubeLiveChatReceipt.count()])).some(count => count !== 0)) throw new Error("A fresh empty database is required; shared previews are forbidden.");
    tenantId = (await prisma.tenant.create({ data: { name: marker } })).id;
    foreignTenantId = (await prisma.tenant.create({ data: { name: `${marker}-other` } })).id;
    userId = (await prisma.user.create({ data: { tenantId, email: `${marker}@example.invalid`, name: "Fixture owner", password: "synthetic_hash", role: "BUSINESS_ADMIN", status: "ACTIVE" } })).id;
    accountId = (await prisma.socialAccount.create({ data: { tenantId, platform: "YOUTUBE", handle: marker, externalId: channelId, status: "CONNECTED", oauthRefreshToken: "synthetic_encrypted_fixture", oauthGrantedScopes: [YOUTUBE_COMMENT_SCOPE], oauthAuthorizedUserId: userId, oauthGrantedAt: new Date() } })).id;
  }, 30_000);
  beforeEach(async () => {
    vi.clearAllMocks(); vi.stubEnv("YOUTUBE_LIVE_CHAT_ENABLED", "true"); provider.effects = 0;
    vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Live network requests are forbidden in the disposable test."); }));
    provider.refresh.mockResolvedValue({ token: "synthetic_fixture_token", channelId });
    provider.inspect.mockResolvedValue({ videoId, channelId, liveChatId });
    provider.send.mockImplementation(async (_token: string, _chat: string, _text: string, _channel: string, beforeRequest: () => Promise<void>) => { await beforeRequest(); provider.effects += 1; return { status: "SENT", providerReplyId: "fixture-reply" }; });
    await prisma.youTubeLiveChatReceipt.deleteMany(); await prisma.youTubeLiveChatSettings.deleteMany(); await prisma.auditLog.deleteMany();
  });
  afterEach(() => { expect(globalThis.fetch).not.toHaveBeenCalled(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
  afterAll(async () => { await prisma.$disconnect(); });
  async function ready(dailyCap = 20, roomVideoId = videoId) {
    const account = await prisma.socialAccount.findUniqueOrThrow({ where: { id: accountId } });
    const settings = await prisma.youTubeLiveChatSettings.create({ data: { tenantId, accountId, channelId, videoId: roomVideoId, liveChatId, enabled: true, enabledAt: new Date(Date.now() - 10_000), consentAt: new Date(), enabledByUserId: userId, accountFingerprint: socialCommentAccountFingerprint(account), rules, policyRevision: 1, dailyCap } });
    const receipt = await prisma.youTubeLiveChatReceipt.create({ data: { tenantId, settingsId: settings.id, accountId, channelId, videoId: roomVideoId, liveChatId, messageId: randomUUID(), publishedAt: new Date(), messageHash: "a".repeat(64), messageText: "price please", ruleKey: "price", settingsRevision: 1, replyText: rules[0].replyText, status: "READY", expiresAt: new Date(Date.now() + 86_400_000) } });
    return { settings, receipt };
  }
  it("consumes first revision zero once under concurrent real saves", async () => {
    const result = await Promise.allSettled([saveYouTubeLiveSettings(actor(), accountId, input(0, 11)), saveYouTubeLiveSettings(actor(), accountId, input(0, 12))]);
    expect(result.filter(value => value.status === "fulfilled")).toHaveLength(1);
    expect(result.find(value => value.status === "rejected")).toMatchObject({ reason: { statusCode: 409 } });
    expect(await prisma.youTubeLiveChatSettings.count()).toBe(1);
    expect(await prisma.youTubeLiveChatSettings.findFirst()).toMatchObject({ policyRevision: 1, enabled: false });
    expect(await prisma.auditLog.count({ where: { resource: "YouTubeLiveChat" } })).toBe(1); expect(provider.effects).toBe(0);
  });
  it("rolls the settings write back when PostgreSQL rejects its audit foreign key", async () => {
    const logAudit = audit.logAudit;
    vi.spyOn(audit, "logAudit").mockImplementation((entry, transaction) => logAudit({ ...entry, userId: "missing_youtube_audit_actor" }, transaction));
    await expect(saveYouTubeLiveSettings(actor(), accountId, input())).rejects.toMatchObject({ code: "P2003" });
    expect(await prisma.youTubeLiveChatSettings.count()).toBe(0); expect(await prisma.auditLog.count()).toBe(0); expect(provider.effects).toBe(0);
  });
  it("enforces tenant-composite receipt binding and one inbound receipt in the database", async () => {
    const { settings, receipt } = await ready();
    const { id: _id, createdAt: _created, updatedAt: _updated, ...data } = receipt;
    await expect(prisma.youTubeLiveChatReceipt.create({ data: { ...data, tenantId: foreignTenantId, messageId: randomUUID() } })).rejects.toMatchObject({ code: "P2003" });
    const same = { ...data, messageId: "same-inbound" };
    await Promise.all([prisma.youTubeLiveChatReceipt.createMany({ data: [same], skipDuplicates: true }), prisma.youTubeLiveChatReceipt.createMany({ data: [same], skipDuplicates: true })]);
    expect(await prisma.youTubeLiveChatReceipt.count({ where: { settingsId: settings.id, messageId: "same-inbound" } })).toBe(1);
  });
  it("claims and confirms one public effect when two dispatchers race", async () => {
    const { receipt } = await ready(); await Promise.all([dispatchYouTubeLiveReply(receipt), dispatchYouTubeLiveReply(receipt)]);
    expect(provider.effects).toBe(1); expect(provider.send).toHaveBeenCalledTimes(1);
    expect(await prisma.youTubeLiveChatReceipt.findUnique({ where: { id: receipt.id } })).toMatchObject({ status: "SENT", providerReplyId: "fixture-reply" });
    await dispatchYouTubeLiveReply(receipt); expect(provider.effects).toBe(1);
  });
  it("a saved disable hands off queued replies and preserves an in-flight claim", async () => {
    const { settings, receipt } = await ready();
    const { id: _id, createdAt: _created, updatedAt: _updated, ...data } = receipt;
    const sending = await prisma.youTubeLiveChatReceipt.create({ data: { ...data, messageId: randomUUID(), status: "SENDING", claimToken: "existing-claim", claimedAt: new Date() } });
    await saveYouTubeLiveSettings(actor(), accountId, input(1));
    expect(await prisma.youTubeLiveChatSettings.findUnique({ where: { id: settings.id } })).toMatchObject({ enabled: false, policyRevision: 2 });
    expect(await prisma.youTubeLiveChatReceipt.findUnique({ where: { id: receipt.id } })).toMatchObject({ status: "HANDOFF", reason: "POLICY_CHANGED" });
    expect(await prisma.youTubeLiveChatReceipt.findUnique({ where: { id: sending.id } })).toMatchObject({ status: "SENDING", claimToken: "existing-claim" }); expect(provider.effects).toBe(0);
  });
  it("a disable immediately before the transport boundary prevents a public effect", async () => {
    const { settings, receipt } = await ready();
    provider.send.mockImplementation(async (_token, _chat, _text, _channel, beforeRequest) => { await prisma.youTubeLiveChatSettings.update({ where: { id: settings.id }, data: { enabled: false, policyRevision: { increment: 1 } } }); await beforeRequest(); provider.effects += 1; return { status: "SENT", providerReplyId: "must-not-send" }; });
    await dispatchYouTubeLiveReply(receipt); expect(provider.effects).toBe(0);
    expect(await prisma.youTubeLiveChatReceipt.findUnique({ where: { id: receipt.id } })).toMatchObject({ status: "HANDOFF", reason: "PRE_SEND_CHECK_FAILED" });
  });
  it("UNKNOWN outcomes cannot be dispatched again and handoff never resends", async () => {
    const { receipt } = await ready();
    provider.send.mockImplementation(async (_token, _chat, _text, _channel, beforeRequest) => { await beforeRequest(); provider.effects += 1; return { status: "UNKNOWN", reason: "RECEIPT_UNCONFIRMED" }; });
    await dispatchYouTubeLiveReply(receipt); await dispatchYouTubeLiveReply(receipt); expect(provider.effects).toBe(1);
    expect(await prisma.youTubeLiveChatReceipt.findUnique({ where: { id: receipt.id } })).toMatchObject({ status: "UNKNOWN" });
    await handoffYouTubeLiveReceipt(actor(), receipt.id); await dispatchYouTubeLiveReply(receipt); expect(provider.effects).toBe(1);
    expect(await prisma.youTubeLiveChatReceipt.findUnique({ where: { id: receipt.id } })).toMatchObject({ status: "HANDOFF", reason: "HANDLED_WITHOUT_RESEND" });
  });
  it("broadcast attempt caps and channel pacing are separate enforced constraints", async () => {
    const { receipt: first, settings } = await ready(1); await dispatchYouTubeLiveReply(first);
    const { id: _id, createdAt: _created, updatedAt: _updated, ...data } = first;
    const second = await prisma.youTubeLiveChatReceipt.create({ data: { ...data, messageId: randomUUID() } }); await dispatchYouTubeLiveReply(second);
    expect(await prisma.youTubeLiveChatReceipt.findUnique({ where: { id: second.id } })).toMatchObject({ status: "HANDOFF", reason: "DAILY_CAP_REACHED" });
    const other = await ready(20, "video000002"); await dispatchYouTubeLiveReply(other.receipt);
    const deferred = await prisma.youTubeLiveChatReceipt.findUniqueOrThrow({ where: { id: other.receipt.id } });
    expect(deferred.status).toBe("READY"); expect(deferred.nextAttemptAt.getTime()).toBeGreaterThan(Date.now()); expect(provider.effects).toBe(1); expect(settings.dailyCap).toBe(1);
  });
});
