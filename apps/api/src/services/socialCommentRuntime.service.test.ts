import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { socialCommentAccountFingerprint, commentHash, YOUTUBE_COMMENT_SCOPE } from "./socialCommentCore";

const m = vi.hoisted(() => {
  const model = () => ({ findFirst: vi.fn(), findMany: vi.fn(), count: vi.fn(), updateMany: vi.fn(), createMany: vi.fn(), deleteMany: vi.fn() });
  return { settings: model(), accounts: model(), rules: model(), receipts: model(), transaction: vi.fn(), raw: vi.fn(), actor: vi.fn(), lock: vi.fn(), credentials: vi.fn(), list: vi.fn(), owners: vi.fn(), inspect: vi.fn(), send: vi.fn() };
});
vi.mock("@nexaflow/db", () => ({ prisma: { socialCommentSettings: m.settings, socialAccount: m.accounts, socialCommentRule: m.rules, socialCommentReceipt: m.receipts, $transaction: m.transaction, $queryRaw: m.raw } }));
vi.mock("./socialCommentActor.service", () => ({ assertSocialCommentActor: m.actor }));
vi.mock("./socialCommentAutomation.service", () => ({ lockSocialCommentSettings: m.lock, accountHasCommentGrant: (account: any) => account.oauthGrantedScopes.includes("https://www.googleapis.com/auth/youtube.force-ssl") }));
vi.mock("./socialYouTubeOAuth.service", () => ({ refreshYouTubeCommentCredentials: m.credentials }));
vi.mock("./socialYouTubeComments", async importOriginal => ({ ...await importOriginal<typeof import("./socialYouTubeComments")>(), listYouTubeCommentThreads: m.list, verifyYouTubeVideoOwners: m.owners, inspectYouTubeComment: m.inspect, sendYouTubeCommentReply: m.send }));
import { cleanupSocialCommentData, dispatchSocialComment, pollSocialComments, scanSocialCommentAutomation } from "./socialCommentRuntime.service";
import { YouTubeCommentError } from "./socialYouTubeComments";
import { ApiError, ErrorCodes } from "@nexaflow/shared";

let settings: any, account: any, rule: any, receipt: any;
const tenant = "tenant-a", channel = `UC${"a".repeat(22)}`, video = "video000001";
const db = { socialCommentSettings: m.settings, socialAccount: m.accounts, socialCommentRule: m.rules, socialCommentReceipt: m.receipts, $queryRaw: m.raw };
function matches(row: any, where: any): boolean {
  return Object.entries(where ?? {}).every(([key, condition]: [string, any]) => {
    if (key === "OR") return condition.some((item: any) => matches(row, item));
    if (key === "AND") return condition.every((item: any) => matches(row, item));
    if (condition === null || typeof condition !== "object" || condition instanceof Date) return row[key] === condition;
    return (condition.in === undefined || condition.in.includes(row[key])) && (condition.not === undefined || row[key] !== condition.not) &&
      (condition.lt === undefined || row[key] != null && row[key] < condition.lt) && (condition.lte === undefined || row[key] != null && row[key] <= condition.lte) &&
      (condition.gt === undefined || row[key] != null && row[key] > condition.gt) && (condition.gte === undefined || row[key] != null && row[key] >= condition.gte);
  });
}
function update(row: any, { where, data }: any) {
  if (!row || !matches(row, where)) return { count: 0 };
  for (const [key, value] of Object.entries(data)) row[key] = value && typeof value === "object" && "increment" in value ? row[key] + value.increment : value;
  return { count: 1 };
}
beforeEach(() => {
  vi.resetAllMocks(); vi.stubEnv("YOUTUBE_COMMENT_REPLIES_ENABLED", "true");
  const now = Date.now();
  account = { id: "account", tenantId: tenant, platform: "YOUTUBE", status: "CONNECTED", externalId: channel, oauthRefreshToken: "encrypted", oauthGrantedScopes: [YOUTUBE_COMMENT_SCOPE], oauthAuthorizedUserId: "grant-owner", oauthGrantedAt: new Date(now - 120000) };
  settings = { id: "settings", tenantId: tenant, accountId: account.id, channelId: channel, enabled: true, enabledAt: new Date(now - 60000), consentAt: new Date(now - 60000), enabledByUserId: "owner", accountFingerprint: socialCommentAccountFingerprint(account), policyRevision: 2, dailyCap: 10, allOwnVideos: true, videoIds: [], pollLeaseUntil: null, pollLeaseToken: null, pollPageToken: null, scanBoundaryAt: null, scanHeadAt: null, lastSuccessAt: null, backlog: false, nextPollAt: null, errorCode: null };
  rule = { id: "rule", tenantId: tenant, settingsId: settings.id, enabled: true, revision: 1, matchType: "CONTAINS", keywords: ["price"], replyText: "Our exact reply", priority: 0 };
  receipt = { id: "receipt", tenantId: tenant, accountId: account.id, settingsId: settings.id, channelId: channel, videoId: video, threadId: "thread", commentId: "comment", commentText: "price please", commentHash: commentHash("price please"), publishedAt: new Date(now - 10000), settingsRevision: 2, ruleId: rule.id, ruleRevision: 1, replyText: rule.replyText, status: "READY", nextAttemptAt: new Date(now - 1000), claimToken: null, claimedAt: null, expiresAt: new Date(now + 30 * 86400000) };
  m.transaction.mockImplementation(fn => fn(db)); m.raw.mockResolvedValue([]); m.actor.mockResolvedValue(undefined);
  m.settings.findFirst.mockImplementation(async ({ where }) => matches(settings, where) ? { ...settings } : null);
  m.settings.findMany.mockResolvedValue([]); m.settings.updateMany.mockImplementation(async arg => update(settings, arg));
  m.accounts.findFirst.mockImplementation(async ({ where }) => account && matches(account, where) ? { ...account } : null);
  m.rules.findMany.mockImplementation(async () => rule.enabled ? [{ ...rule }] : []);
  m.receipts.findFirst.mockImplementation(async ({ where }) => receipt && matches(receipt, where) ? { ...receipt } : null);
  m.receipts.updateMany.mockImplementation(async arg => update(receipt, arg)); m.receipts.findMany.mockResolvedValue([]);
  m.receipts.count.mockResolvedValue(0); m.receipts.createMany.mockResolvedValue({ count: 1 }); m.receipts.deleteMany.mockResolvedValue({ count: 0 });
  m.credentials.mockResolvedValue({ token: "token", channelId: channel }); m.inspect.mockResolvedValue("price please");
  m.send.mockImplementation(async (_token, _parent, _text, _channel, beforeRequest) => { await beforeRequest(); return { status: "SENT", providerReplyId: "native-reply" }; });
  m.list.mockResolvedValue({ items: [], nextPageToken: null }); m.owners.mockResolvedValue(new Set([video]));
});
afterEach(() => vi.unstubAllEnvs());
describe("durable public reply dispatch", () => {
  it("does no provider I/O with the default-off gate, but still cleans retention", async () => {
    vi.stubEnv("YOUTUBE_COMMENT_REPLIES_ENABLED", "false"); await scanSocialCommentAutomation(); await dispatchSocialComment(tenant, receipt.id); await pollSocialComments(tenant, settings.id);
    expect(m.receipts.findMany).toHaveBeenCalled(); expect(m.credentials).not.toHaveBeenCalled(); expect(m.list).not.toHaveBeenCalled(); expect(m.send).not.toHaveBeenCalled();
  });
  it("claims before preflight and posts once to the exact top-level comment", async () => {
    m.inspect.mockImplementation(async () => { expect(receipt.status).toBe("SENDING"); return "price please"; });
    await dispatchSocialComment(tenant, receipt.id); await dispatchSocialComment(tenant, receipt.id);
    expect(m.send).toHaveBeenCalledExactlyOnceWith("token", "comment", rule.replyText, channel, expect.any(Function));
    expect(receipt).toMatchObject({ status: "SENT", providerReplyId: "native-reply", claimToken: null });
    expect(m.actor).toHaveBeenCalledWith({ tenantId: tenant, userId: "owner" }, db); expect(m.actor).toHaveBeenCalledWith({ tenantId: tenant, userId: "grant-owner" }, db);
  });
  it("CAS prevents two workers claiming the same comment", async () => {
    await Promise.all([dispatchSocialComment(tenant, receipt.id), dispatchSocialComment(tenant, receipt.id)]); expect(m.send).toHaveBeenCalledTimes(1);
  });
  it.each(["UNKNOWN", "FAILED", "SENT", "HANDOFF", "SKIPPED"])("never automatically replays %s", async status => {
    receipt.status = status; await dispatchSocialComment(tenant, receipt.id); expect(m.credentials).not.toHaveBeenCalled(); expect(m.send).not.toHaveBeenCalled();
  });
  it.each(["native-reply", "edited-comment", "stop"])("hands off a changed or already handled thread: %s", async mode => {
    m.inspect.mockResolvedValue(mode === "native-reply" ? null : mode === "stop" ? "STOP" : "price edited");
    await dispatchSocialComment(tenant, receipt.id); expect(receipt.status).toBe("HANDOFF"); expect(m.send).not.toHaveBeenCalled();
  });
  it.each(["tenant", "grant", "rule", "policy", "flag"])("rechecks %s after provider/DNS wait before the socket", async changed => {
    m.send.mockImplementation(async (_a, _b, _c, _d, guard) => {
      if (changed === "tenant") m.actor.mockRejectedValue(new ApiError(ErrorCodes.FORBIDDEN, 403, "revoked"));
      if (changed === "grant") account.oauthGrantedScopes = [];
      if (changed === "rule") rule.enabled = false;
      if (changed === "policy") settings.policyRevision++;
      if (changed === "flag") vi.stubEnv("YOUTUBE_COMMENT_REPLIES_ENABLED", "false");
      await guard(); throw new Error("must not open a socket");
    });
    await dispatchSocialComment(tenant, receipt.id); expect(receipt.status).toBe("HANDOFF"); expect(receipt.sentAt).toBeUndefined();
  });
  it("retains ambiguous delivery without re-enqueue", async () => {
    m.send.mockImplementation(async (_a, _b, _c, _d, guard) => { await guard(); return { status: "UNKNOWN", reason: "RECEIPT_UNCONFIRMED" }; });
    await dispatchSocialComment(tenant, receipt.id); await dispatchSocialComment(tenant, receipt.id); expect(receipt.status).toBe("UNKNOWN"); expect(m.send).toHaveBeenCalledTimes(1);
  });
  it("does not claim above the conservative daily cap", async () => {
    m.receipts.count.mockResolvedValue(10); await dispatchSocialComment(tenant, receipt.id);
    expect(receipt).toMatchObject({ status: "READY", reason: "DAILY_CAP", claimToken: null }); expect(m.credentials).not.toHaveBeenCalled();
  });
  it("defers read-only preflight quota without posting", async () => {
    m.inspect.mockRejectedValue(new YouTubeCommentError("QUOTA")); await dispatchSocialComment(tenant, receipt.id);
    expect(receipt).toMatchObject({ status: "READY", reason: "QUOTA_PAUSED" }); expect(m.send).not.toHaveBeenCalled();
  });
  it("pauses and bounds retained data after explicit permission rejection", async () => {
    m.send.mockImplementation(async (_a, _b, _c, _d, guard) => { await guard(); return { status: "FAILED", reason: "PERMISSION_REJECTED" }; });
    await dispatchSocialComment(tenant, receipt.id); expect(settings.enabled).toBe(false); expect(receipt.status).toBe("FAILED");
    expect(receipt.expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 7 * 86400000);
  });
});
describe("bounded poll cursor and retention", () => {
  const event = () => ({ threadId: "thread-new", commentId: "comment-new", videoId: video, canReply: true, text: "price please", publishedAt: new Date(), authorChannelId: "visitor" });
  it("commits permanent decisions before advancing the cursor and excludes pre-enable comments", async () => {
    const fresh = event(), old = { ...event(), commentId: "old", publishedAt: new Date(settings.enabledAt.getTime() - 1) };
    m.list.mockResolvedValueOnce({ items: [fresh, old], nextPageToken: "next" });
    await pollSocialComments(tenant, settings.id);
    expect(m.receipts.createMany).toHaveBeenCalledWith({ data: [expect.objectContaining({ commentId: "comment-new", tenantId: tenant, status: "READY", replyText: rule.replyText })], skipDuplicates: true });
    const creationOrder = m.receipts.createMany.mock.invocationCallOrder[0];
    const cursorCall = m.settings.updateMany.mock.calls.findIndex(([arg]) => arg.data.scanHeadAt);
    expect(creationOrder).toBeLessThan(m.settings.updateMany.mock.invocationCallOrder[cursorCall]);
    expect(settings.lastSuccessAt).toBeInstanceOf(Date); expect(settings.pollPageToken).toBeNull();
  });
  it("keeps a durable backlog after only two pages", async () => {
    m.list.mockResolvedValue({ items: [event()], nextPageToken: "more" }); await pollSocialComments(tenant, settings.id);
    expect(m.list).toHaveBeenCalledTimes(2); expect(settings).toMatchObject({ backlog: true, pollPageToken: "more", lastSuccessAt: null });
  });
  it("makes STOP, foreign/private, unmatched and missing-author decisions terminal", async () => {
    m.list.mockResolvedValueOnce({ items: [{ ...event(), text: "STOP price" }, { ...event(), commentId: "foreign", videoId: "foreign0001" }, { ...event(), commentId: "nomatch", text: "hello" }, { ...event(), commentId: "unknown", authorChannelId: null }], nextPageToken: null });
    await pollSocialComments(tenant, settings.id);
    const rows = m.receipts.createMany.mock.calls[0][0].data;
    expect(rows.map((row: any) => [row.status, row.reason])).toEqual([["HANDOFF", "STOP_REQUEST"], ["SKIPPED", "FOREIGN_OR_PRIVATE_VIDEO"], ["SKIPPED", "NO_KEYWORD_MATCH"], ["SKIPPED", "SELF_OR_UNKNOWN_AUTHOR"]]);
  });
  it("does not advance a cursor when durable decisions fail to persist", async () => {
    m.list.mockResolvedValue({ items: [event()], nextPageToken: "more" }); m.receipts.createMany.mockRejectedValue(new Error("DB unavailable"));
    await pollSocialComments(tenant, settings.id); expect(settings.pollPageToken).toBeNull(); expect(settings.lastSuccessAt).toBeNull(); expect(m.send).not.toHaveBeenCalled();
  });
  it("pauses a revoked poll and limits retained provider data", async () => {
    m.list.mockRejectedValue(new YouTubeCommentError("ACCESS")); await pollSocialComments(tenant, settings.id);
    expect(settings.enabled).toBe(false); expect(receipt.status).toBe("HANDOFF"); expect(receipt.expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 7 * 86400000);
  });
  it("converts interrupted claims to UNKNOWN, never READY", async () => {
    receipt.status = "SENDING"; receipt.claimedAt = new Date(Date.now() - 11 * 60000);
    m.receipts.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([{ tenantId: tenant, id: receipt.id }]);
    await cleanupSocialCommentData(); expect(receipt.status).toBe("UNKNOWN"); expect(m.send).not.toHaveBeenCalled();
    expect(m.raw.mock.calls[0][0].join(" ")).toContain("EXISTS");
  });
});
