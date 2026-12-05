import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { YouTubeLiveChatReceipt, YouTubeLiveChatSettings } from "@nexaflow/db";
const m = vi.hoisted(() => ({
  settingsFind: vi.fn(), settingsUpdate: vi.fn(), receiptFind: vi.fn(), receiptUpdate: vi.fn(), receiptCount: vi.fn(), receiptCreate: vi.fn(), receiptFirst: vi.fn(),
  account: vi.fn(), actor: vi.fn(), refresh: vi.fn(), inspect: vi.fn(), list: vi.fn(), send: vi.fn(), fingerprint: vi.fn(), lock: vi.fn(),
}));
vi.mock("@nexaflow/db", () => { const db = { youTubeLiveChatSettings: { findFirst: m.settingsFind, updateMany: m.settingsUpdate }, youTubeLiveChatReceipt: { findFirst: m.receiptFind, updateMany: m.receiptUpdate, count: m.receiptCount, createMany: m.receiptCreate }, $executeRaw: vi.fn(), $queryRaw: vi.fn() }; return { prisma: { ...db, $transaction: async (operation: (tx: unknown) => unknown) => operation(db) } }; });
vi.mock("./socialCommentActor.service", () => ({ assertSocialCommentActor: m.actor }));
vi.mock("./socialYouTubeOAuth.service", () => ({ refreshYouTubeLiveChatCredentials: m.refresh }));
vi.mock("./youtubeLiveChat.service", () => ({ youtubeLiveAccount: m.account, hasYouTubeLiveGrant: () => true, lockYouTubeLiveSettings: m.lock }));
vi.mock("./youtubeLiveChatTransport", () => ({ inspectYouTubeLiveVideo: m.inspect, listYouTubeLiveChatMessages: m.list, sendYouTubeLiveChatText: m.send,
  YouTubeLiveChatError: class extends Error { constructor(public code: string) { super(code); } } }));
vi.mock("./youtubeLiveChatCore", async importOriginal => ({ ...await importOriginal<typeof import("./youtubeLiveChatCore")>(), socialCommentAccountFingerprint: m.fingerprint }));
import { dispatchYouTubeLiveReply, pollYouTubeLiveChat } from "./youtubeLiveChatRuntime.service";
import { YouTubeLiveChatError } from "./youtubeLiveChatTransport";
const channel = `UC${"a".repeat(22)}`, now = new Date("2026-12-05T10:00:00Z"), text = "price please";
const rule = { key: "price", name: "Price", enabled: true, matchType: "CONTAINS", keywords: ["price"], replyText: "Our approved price reply.", priority: 0 };
let settings: YouTubeLiveChatSettings, receipt: YouTubeLiveChatReceipt, finalPosts: number;
beforeEach(() => {
  vi.resetAllMocks(); vi.useFakeTimers(); vi.setSystemTime(now); vi.stubEnv("YOUTUBE_LIVE_CHAT_ENABLED", "true");
  settings = { id: "settings", tenantId: "tenant", accountId: "account", channelId: channel, videoId: "video000001", liveChatId: "chat", enabled: true, enabledAt: new Date(now.getTime() - 60_000), consentAt: now, enabledByUserId: "owner", accountFingerprint: "fingerprint", policyRevision: 2, rules: [rule], dailyCap: 20, nextPollAt: now, pollPageToken: "cursor", pollLeaseToken: null, pollLeaseUntil: null, lastPollAt: null, lastSuccessAt: null, endedAt: null, errorCode: null, createdAt: now, updatedAt: now };
  receipt = { id: "receipt", tenantId: "tenant", settingsId: "settings", accountId: "account", channelId: channel, videoId: "video000001", liveChatId: "chat", messageId: "message", authorChannelId: `UC${"b".repeat(22)}`, publishedAt: new Date(now.getTime() - 10_000), messageText: text, messageHash: "hash", ruleKey: "price", settingsRevision: 2, replyText: rule.replyText, status: "READY", reason: null, nextAttemptAt: now, claimToken: null, claimedAt: null, providerReplyId: null, sentAt: null, expiresAt: new Date(now.getTime() + 86400000), createdAt: now, updatedAt: now };
  finalPosts = 0; m.settingsFind.mockImplementation(async () => settings); m.settingsUpdate.mockResolvedValue({ count: 1 });
  m.receiptFind.mockImplementation(async ({ where }) => where.status === "READY" ? receipt.status === "READY" ? receipt : null : null);
  m.receiptUpdate.mockImplementation(async ({ where, data }) => { if (where.status && receipt.status !== where.status) return { count: 0 }; Object.assign(receipt, data, { updatedAt: new Date() }); return { count: 1 }; });
  m.receiptCount.mockImplementation(async ({ where }) => where.claimToken ? receipt.status === "SENDING" ? 1 : 0 : 0);
  m.receiptCreate.mockResolvedValue({ count: 1 }); m.account.mockResolvedValue({ id: "account", externalId: channel, oauthRefreshToken: "encrypted", oauthGrantedScopes: ["scope"], oauthAuthorizedUserId: "owner" });
  m.fingerprint.mockReturnValue("fingerprint"); m.actor.mockResolvedValue({ role: "BUSINESS_ADMIN" }); m.refresh.mockResolvedValue({ token: "token", channelId: channel });
  m.inspect.mockResolvedValue({ videoId: "video000001", channelId: channel, liveChatId: "chat" });
  m.list.mockResolvedValue({ items: [{ messageId: "new", liveChatId: "chat", publishedAt: new Date(now.getTime() - 10_000), authorChannelId: `UC${"b".repeat(22)}`, text }], nextPageToken: "next", pollingIntervalMillis: 15_500 });
  m.send.mockImplementation(async (_token, _chat, _text, _channel, guard) => { await guard(); finalPosts++; return { status: "SENT", providerReplyId: "native-id" }; });
});
afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });
describe("durable YouTube live-room boundaries", () => {
  it("excludes pre-enable history and saves the exact provider cursor and minimum next poll", async () => {
    const response = await m.list(); m.list.mockClear();
    m.list.mockResolvedValueOnce({ ...response, items: [{ ...response.items[0], messageId: "old", publishedAt: new Date(now.getTime() - 120_000) }, ...response.items] });
    await pollYouTubeLiveChat(settings);
    expect(m.receiptCreate).toHaveBeenCalledWith({ skipDuplicates: true, data: [expect.objectContaining({ messageId: "new", status: "READY", replyText: rule.replyText, settingsRevision: 2 })] });
    expect(m.settingsUpdate).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ pollPageToken: "next", nextPollAt: new Date(now.getTime() + 15_500) }) })); expect(m.send).not.toHaveBeenCalled();
  });
  it.each(["changed-chat", "ended"])("stops a %s room without ingesting or sending", async mode => {
    if (mode === "ended") m.inspect.mockRejectedValueOnce(new YouTubeLiveChatError("ENDED")); else m.inspect.mockResolvedValueOnce({ liveChatId: "different" });
    await pollYouTubeLiveChat(settings); expect(m.list).not.toHaveBeenCalled(); expect(m.receiptCreate).not.toHaveBeenCalled();
    expect(m.settingsUpdate).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ enabled: false, nextPollAt: null, errorCode: "ENDED" }) })); expect(finalPosts).toBe(0);
  });
  it("backs off quota errors without claiming an empty or completed scan", async () => {
    m.list.mockRejectedValueOnce(new YouTubeLiveChatError("QUOTA")); await pollYouTubeLiveChat(settings);
    expect(m.settingsUpdate).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ nextPollAt: new Date(now.getTime() + 15 * 60000), errorCode: "QUOTA" }) }));
    expect(m.receiptCreate).not.toHaveBeenCalled(); expect(m.send).not.toHaveBeenCalled();
  });
  it("does not poll before a lease/cursor claim succeeds", async () => {
    m.settingsUpdate.mockResolvedValueOnce({ count: 0 }); await pollYouTubeLiveChat(settings); expect(m.refresh).not.toHaveBeenCalled(); expect(m.list).not.toHaveBeenCalled();
  });
  it.each(["disable", "account-replacement"])("blocks %s immediately before opening the provider POST", async mode => {
    m.send.mockImplementationOnce(async (_token, _chat, _text, _channel, guard) => { if (mode === "disable") settings.enabled = false; else m.fingerprint.mockReturnValue("replaced"); await guard(); finalPosts++; return { status: "SENT" }; });
    await dispatchYouTubeLiveReply(receipt); expect(finalPosts).toBe(0); expect(receipt.status).toBe("HANDOFF"); expect(receipt.reason).toBe("PRE_SEND_CHECK_FAILED");
  });
  it("only one claim dispatches and a second attempt cannot resend a completed receipt", async () => {
    await dispatchYouTubeLiveReply(receipt); await dispatchYouTubeLiveReply(receipt);
    expect(finalPosts).toBe(1); expect(receipt.status).toBe("SENT"); expect(receipt.providerReplyId).toBe("native-id");
  });
  it("unknown delivery is durable and has no automatic resend path", async () => {
    m.send.mockImplementationOnce(async (_token, _chat, _text, _channel, guard) => { await guard(); finalPosts++; return { status: "UNKNOWN", reason: "RECEIPT_UNCONFIRMED" }; });
    await dispatchYouTubeLiveReply(receipt); await dispatchYouTubeLiveReply(receipt); expect(finalPosts).toBe(1); expect(receipt.status).toBe("UNKNOWN");
  });
  it("a database failure after accepted delivery is unknown rather than falsely called pre-send", async () => {
    const update = m.receiptUpdate.getMockImplementation()!;
    m.receiptUpdate.mockImplementation(async args => { if (args.data.status === "SENT") throw new Error("database unavailable"); return update(args); });
    await dispatchYouTubeLiveReply(receipt); expect(finalPosts).toBe(1); expect(receipt.status).toBe("UNKNOWN"); expect(receipt.reason).toBe("RECEIPT_PERSISTENCE_UNCONFIRMED");
  });
  it("caps this broadcast's attempts while the ten-second pacing remains channel-wide", async () => {
    m.receiptCount.mockResolvedValueOnce(20); await dispatchYouTubeLiveReply(receipt); expect(receipt.status).toBe("HANDOFF"); expect(receipt.reason).toBe("DAILY_CAP_REACHED");
    expect(m.receiptCount).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ settingsId: "settings", tenantId: "tenant" }) })); expect(finalPosts).toBe(0);
  });
  it("does not admit another room while a previous send is still pending after ten seconds", async () => {
    m.receiptFind.mockImplementation(async ({ where }) => where.status === "READY" ? receipt : where.status === "SENDING" ? { id: "other-sending" } : null);
    await dispatchYouTubeLiveReply(receipt); expect(finalPosts).toBe(0); expect(receipt.status).toBe("READY"); expect(receipt.nextAttemptAt).toEqual(new Date(now.getTime() + 1000));
  });
  it("paces from completion when a first preflight takes longer than ten seconds", async () => {
    m.send.mockImplementationOnce(async (_token, _chat, _text, _channel, guard) => { vi.setSystemTime(new Date(now.getTime() + 20_000)); await guard(); finalPosts++; return { status: "SENT", providerReplyId: "first" }; });
    await dispatchYouTubeLiveReply(receipt); const first = { ...receipt };
    receipt = { ...receipt, id: "second", messageId: "second-message", status: "READY", claimedAt: null, claimToken: null, providerReplyId: null, nextAttemptAt: new Date(), publishedAt: new Date() };
    m.receiptFind.mockImplementation(async ({ where }) => where.status === "READY" ? receipt : where.status === "SENDING" ? null : { claimedAt: first.claimedAt, updatedAt: first.updatedAt });
    await dispatchYouTubeLiveReply(receipt); expect(finalPosts).toBe(1); expect(receipt.status).toBe("READY"); expect(receipt.nextAttemptAt).toEqual(new Date(now.getTime() + 30_000));
  });
  it("defers a different room's recent channel attempt instead of opening a second POST", async () => {
    m.receiptFind.mockImplementation(async ({ where }) => where.status === "READY" ? receipt : where.status === "SENDING" ? null : { claimedAt: new Date(now.getTime() - 2_000), updatedAt: new Date(now.getTime() - 2_000) });
    await dispatchYouTubeLiveReply(receipt); expect(receipt.status).toBe("READY"); expect(receipt.nextAttemptAt).toEqual(new Date(now.getTime() + 8_000)); expect(finalPosts).toBe(0);
  });
});
