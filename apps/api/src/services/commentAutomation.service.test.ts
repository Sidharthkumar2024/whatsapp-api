import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  igAccount: vi.fn(),
  fbPage: vi.fn(),
  rules: vi.fn(),
  hit: vi.fn(),
  logCreate: vi.fn(),
  logUpdate: vi.fn(),
}));

vi.mock("@nexaflow/db", async () => {
  class PrismaClientKnownRequestError extends Error {
    code: string;
    meta?: Record<string, unknown>;
    constructor(message: string, { code, meta }: { code: string; meta?: Record<string, unknown> }) { super(message); this.code = code; this.meta = meta; }
  }
  return {
    Prisma: { PrismaClientKnownRequestError },
    SocialPlatform: { FACEBOOK: "FACEBOOK" },
    SocialAccountStatus: { CONNECTED: "CONNECTED" },
    prisma: {
      instagramAccount: { findMany: m.igAccount },
      socialAccount: { findMany: m.fbPage },
      instagramAutoReply: { findMany: m.rules, update: m.hit },
      commentReplyLog: { create: m.logCreate, update: m.logUpdate },
    },
  };
});
vi.mock("../lib/tokenCrypto", () => ({ decryptTokenIfNeeded: (v: string | null) => v }));

import { Prisma } from "@nexaflow/db";
import {
  buildCommentReplies,
  commentSenderRuleKey,
  fillCommentReply,
  handleCommentEvent,
  matchCommentRule,
  parseFacebookComments,
  parseInstagramComments,
  type CommentEvent,
  type CommentRule,
} from "./commentAutomation.service";

const rule = (over: Partial<CommentRule> = {}): CommentRule => ({
  id: "r1", trigger: "COMMENT", replyVia: "DM", matchType: "CONTAINS", keywords: ["price"],
  responseText: "Hi {{name}}, the price is ₹999.", enabled: true, order: 0,
  platform: "ALL", postIds: [], publicReply: null, ...over,
});

const igEvent: CommentEvent = {
  platform: "INSTAGRAM", accountId: "ig-1", commentId: "c-1", postId: "media-1",
  text: "What's the price?", senderId: "user-9", senderName: "asha_rao",
};

describe("comment parsers", () => {
  it("reads Instagram comments with post and commenter", () => {
    const events = parseInstagramComments({ entry: [{ id: "ig-1", changes: [
      { field: "comments", value: { id: "c-1", text: "price?", from: { id: "u-1", username: "asha" }, media: { id: "m-1" } } },
      { field: "mentions", value: {} },
    ] }] });
    expect(events).toEqual([{ platform: "INSTAGRAM", accountId: "ig-1", commentId: "c-1", postId: "m-1", text: "price?", senderId: "u-1", senderName: "asha" }]);
  });

  it("reads only added Facebook comments", () => {
    const events = parseFacebookComments({ entry: [{ id: "page-1", changes: [
      { field: "feed", value: { item: "comment", verb: "add", comment_id: "p_c1", post_id: "p_1", message: "price pls", from: { id: "u-2", name: "Ravi Kumar" } } },
      { field: "feed", value: { item: "comment", verb: "edited", comment_id: "p_c2", post_id: "p_1", message: "x", from: { id: "u-2" } } },
      { field: "feed", value: { item: "reaction", verb: "add" } },
    ] }] });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ platform: "FACEBOOK", accountId: "page-1", commentId: "p_c1", postId: "p_1", senderName: "Ravi Kumar" });
  });

  it("survives junk", () => {
    expect(parseInstagramComments(null)).toEqual([]);
    expect(parseFacebookComments({ entry: [{ changes: "x" }] })).toEqual([]);
  });
});

describe("matchCommentRule", () => {
  it("honours platform and post filters", () => {
    expect(matchCommentRule([rule({ platform: "FACEBOOK" })], igEvent)).toBeNull();
    expect(matchCommentRule([rule({ postIds: ["other"] })], igEvent)).toBeNull();
    expect(matchCommentRule([rule({ platform: "INSTAGRAM", postIds: ["media-1"] })], igEvent)?.id).toBe("r1");
    expect(matchCommentRule([rule({ postIds: ["media-1"] })], { ...igEvent, postId: null })).toBeNull();
  });

  it("ignores DM rules", () => {
    expect(matchCommentRule([rule({ trigger: "DM" })], igEvent)).toBeNull();
  });
});

describe("reply building", () => {
  it("fills the first name", () => {
    expect(fillCommentReply("Hi {{name}}!", "Ravi Kumar")).toBe("Hi Ravi!");
    expect(fillCommentReply("Hi {{ first_name }}!", null)).toBe("Hi there!");
  });

  it("sends a private reply tied to the comment, plus an optional public note", () => {
    expect(buildCommentReplies(igEvent, "page-7", rule({ publicReply: "Sent you a DM, {{name}}!" }))).toEqual([
      { kind: "private", path: "page-7/messages", body: { recipient: { comment_id: "c-1" }, message: { text: "Hi asha_rao, the price is ₹999." } } },
      { kind: "public", path: "c-1/replies", body: { message: "Sent you a DM, asha_rao!" } },
    ]);
  });

  it("replies publicly on Facebook with /comments", () => {
    const fb = { ...igEvent, platform: "FACEBOOK" as const, commentId: "p_c1" };
    expect(buildCommentReplies(fb, "page-1", rule({ replyVia: "COMMENT" }))).toEqual([
      { kind: "public", path: "p_c1/comments", body: { message: "Hi asha_rao, the price is ₹999." } },
    ]);
  });
});

describe("handleCommentEvent", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
    m.igAccount.mockResolvedValue([{ tenantId: "t-1", pageId: "page-7", accessToken: "tok", igUserId: "ig-1" }]);
    m.rules.mockResolvedValue([rule()]);
    m.logCreate.mockResolvedValue({ id: "log-1" });
    m.logUpdate.mockResolvedValue({});
    m.hit.mockResolvedValue({ hitCount: 1 });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("claims the comment, counts the hit and sends the DM for the account's tenant", async () => {
    expect(await handleCommentEvent(igEvent)).toEqual({ status: "sent", tenantId: "t-1", ruleId: "r1" });
    expect(m.rules).toHaveBeenCalledWith({ where: { tenantId: "t-1", trigger: "COMMENT", enabled: true } });
    expect(m.logCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ tenantId: "t-1", platform: "INSTAGRAM", commentId: "c-1" }) }));
    expect(m.hit).toHaveBeenCalledWith({
      where: { id: "r1", tenantId: "t-1", enabled: true },
      data: { hitCount: { increment: 1 }, lastHitAt: expect.any(Date) },
      select: { hitCount: true },
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/page-7\/messages$/);
    expect(init.headers.Authorization).toBe("Bearer tok");
    expect(m.logUpdate).toHaveBeenCalledWith({ where: { id: "log-1" }, data: { status: "SENT", error: null } });
  });

  it("never replies twice to the same comment", async () => {
    m.logCreate.mockRejectedValue(new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "x" }));
    expect(await handleCommentEvent(igEvent)).toEqual({ status: "duplicate" });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(m.hit).not.toHaveBeenCalled();
  });

  it("scopes the once-per-sender key by tenant, rule, platform, account and sender without storing identity", () => {
    const key = commentSenderRuleKey("t-1", "r1", igEvent);
    expect(key).toMatch(/^[a-f0-9]{64}$/);
    const secondComment = { ...igEvent, commentId: "another-comment" };
    expect(commentSenderRuleKey("t-1", "r1", secondComment)).toBe(key);
    const otherKeys = [
      commentSenderRuleKey("t-2", "r1", igEvent),
      commentSenderRuleKey("t-1", "r2", igEvent),
      commentSenderRuleKey("t-1", "r1", { ...igEvent, platform: "FACEBOOK" }),
      commentSenderRuleKey("t-1", "r1", { ...igEvent, accountId: "another-account" }),
      commentSenderRuleKey("t-1", "r1", { ...igEvent, senderId: "another-sender" }),
    ];
    expect(new Set([key, ...otherKeys]).size).toBe(6);
  });

  it.each(["INSTAGRAM", "FACEBOOK"] as const)("claims concurrent %s comments from the same sender only once before any provider request", async platform => {
    m.rules.mockResolvedValue([rule({ oncePerSender: true })]);
    m.fbPage.mockResolvedValue([{ tenantId: "t-1", externalId: "page-7", accessToken: "tok" }]);
    const claimed = new Set<string>();
    m.logCreate.mockImplementation(async ({ data }) => {
      if (claimed.has(data.senderRuleKey)) throw new Prisma.PrismaClientKnownRequestError("duplicate", { code: "P2002", clientVersion: "test", meta: { target: ["senderRuleKey"] } });
      claimed.add(data.senderRuleKey);
      return { id: "once-log" };
    });
    const event = { ...igEvent, platform, accountId: platform === "FACEBOOK" ? "page-7" : igEvent.accountId };
    const results = await Promise.all([handleCommentEvent(event), handleCommentEvent({ ...event, commentId: "second-comment" })]);
    expect(results.map(result => result.status).sort()).toEqual(["sender_already_attempted", "sent"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(m.hit).toHaveBeenCalledTimes(1);
    expect(m.logUpdate).toHaveBeenCalledTimes(1);
  });

  it("keeps a failed or unconfirmed attempt reserved instead of blindly sending again", async () => {
    m.rules.mockResolvedValue([rule({ oncePerSender: true })]);
    const claimed = new Set<string>();
    m.logCreate.mockImplementation(async ({ data }) => {
      if (claimed.has(data.senderRuleKey)) throw new Prisma.PrismaClientKnownRequestError("duplicate", { code: "P2002", clientVersion: "test", meta: { target: ["senderRuleKey"] } });
      claimed.add(data.senderRuleKey); return { id: "once-log" };
    });
    fetchMock.mockResolvedValue(new Response("provider failure", { status: 502 }));
    expect(await handleCommentEvent(igEvent)).toMatchObject({ status: "failed" });
    expect(await handleCommentEvent({ ...igEvent, commentId: "new-comment" })).toEqual({ status: "sender_already_attempted" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retains per-comment behavior for existing unrestricted rules", async () => {
    await handleCommentEvent(igEvent);
    await handleCommentEvent({ ...igEvent, commentId: "second-comment" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(m.logCreate.mock.calls.every(([input]) => !("senderRuleKey" in input.data))).toBe(true);
  });

  it("does not claim or send a once-per-sender rule without a sender identity", async () => {
    m.rules.mockResolvedValue([rule({ oncePerSender: true })]);
    expect(await handleCommentEvent({ ...igEvent, senderId: "" })).toEqual({ status: "no_match" });
    expect(m.logCreate).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    { platform: "INSTAGRAM", endpoint: "replies", replyVia: "DM" },
    { platform: "FACEBOOK", endpoint: "comments", replyVia: "COMMENT" },
  ] as const)("rotates the public replies on $platform while retaining one send per comment", async ({ platform, endpoint, replyVia }) => {
    m.fbPage.mockResolvedValue([{ tenantId: "t-1", externalId: "page-7", accessToken: "tok" }]);
    m.rules.mockResolvedValue([rule({
      replyVia,
      responseText: replyVia === "DM" ? "Price details" : "Thanks, {{name}}!",
      publicReply: replyVia === "DM" ? "Thanks, {{name}}!" : null,
      publicReplyVariants: ["Check our page", "Good to hear from you"],
    })]);
    const processed = new Set<string>();
    m.logCreate.mockImplementation(async ({ data: { commentId } }) => {
      if (processed.has(commentId)) {
        throw new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "x" });
      }
      processed.add(commentId);
      return { id: commentId };
    });
    let hitCount = 0;
    m.hit.mockImplementation(async () => ({ hitCount: ++hitCount }));
    const event = { ...igEvent, platform, accountId: platform === "FACEBOOK" ? "page-7" : igEvent.accountId };
    for (const commentId of ["first", "first", "second", "third", "fourth"]) {
      await handleCommentEvent({ ...event, commentId });
    }
    expect(m.hit).toHaveBeenCalledTimes(4);
    const publicReplies = fetchMock.mock.calls.filter(([url]) => url.endsWith(`/${endpoint}`));
    expect(publicReplies.map(([url, init]) => [new URL(url).pathname.split("/").slice(-2).join("/"), JSON.parse(init.body)])).toEqual([
      [`first/${endpoint}`, { message: "Thanks, asha_rao!" }],
      [`second/${endpoint}`, { message: "Check our page" }],
      [`third/${endpoint}`, { message: "Good to hear from you" }],
      [`fourth/${endpoint}`, { message: "Thanks, asha_rao!" }],
    ]);
    const privateReplies = fetchMock.mock.calls.filter(([url]) => url.endsWith("/messages"));
    expect(privateReplies.map(([, init]) => JSON.parse(init.body).message.text)).toEqual(replyVia === "DM" ? Array(4).fill("Price details") : []);
    expect(fetchMock).toHaveBeenCalledTimes(publicReplies.length + privateReplies.length);
  });

  it("stops before sending if the claimed rule is disabled or deleted", async () => {
    m.hit.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("missing", { code: "P2025", clientVersion: "x" }));
    expect(await handleCommentEvent(igEvent)).toMatchObject({ status: "failed", error: "The matched rule is no longer active." });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("ignores the account's own comments", async () => {
    expect(await handleCommentEvent({ ...igEvent, senderId: "ig-1" })).toEqual({ status: "own_comment" });
    expect(m.rules).not.toHaveBeenCalled();
  });

  it("does nothing for accounts we don't know", async () => {
    m.igAccount.mockResolvedValue([]);
    expect(await handleCommentEvent(igEvent)).toEqual({ status: "no_account" });
  });

  it("logs a failed send instead of throwing", async () => {
    fetchMock.mockResolvedValue(new Response('OAuth error access_token=private-provider-secret', { status: 400 }));
    const out = await handleCommentEvent(igEvent);
    expect(out).toMatchObject({ status: "failed", ruleId: "r1" });
    expect(m.logUpdate.mock.calls[0][0].data.status).toBe("FAILED");
    expect(JSON.stringify(out)).not.toContain("private-provider-secret");
    expect(JSON.stringify(m.logUpdate.mock.calls)).not.toContain("private-provider-secret");
  });

  it("logs a missing token without calling Meta", async () => {
    m.igAccount.mockResolvedValue([{ tenantId: "t-1", pageId: "page-7", accessToken: null, igUserId: "ig-1" }]);
    expect(await handleCommentEvent(igEvent)).toMatchObject({ status: "failed" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("resolves Facebook comments by connected Page", async () => {
    m.fbPage.mockResolvedValue([{ tenantId: "t-2", externalId: "page-1", accessToken: "fbtok" }]);
    const fb: CommentEvent = { ...igEvent, platform: "FACEBOOK", accountId: "page-1", commentId: "p_c1" };
    expect(await handleCommentEvent(fb)).toMatchObject({ status: "sent", tenantId: "t-2" });
    expect(m.fbPage).toHaveBeenCalledWith(expect.objectContaining({ where: { externalId: "page-1", platform: "FACEBOOK", status: "CONNECTED" } }));
  });

  it("does not read rules or send from ambiguous Instagram tenant bindings", async () => {
    m.igAccount.mockResolvedValue([
      { tenantId: "t-1", pageId: "page-7", accessToken: "tok", igUserId: "ig-1" },
      { tenantId: "t-2", pageId: "page-8", accessToken: "other-token", igUserId: "ig-1" },
    ]);
    expect(await handleCommentEvent(igEvent)).toEqual({ status: "no_account" });
    expect(m.igAccount).toHaveBeenCalledWith({ where: { igUserId: "ig-1", connected: true }, select: { tenantId: true, pageId: true, accessToken: true, igUserId: true }, take: 2 });
    expect(m.rules).not.toHaveBeenCalled();
    expect(m.logCreate).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not read rules or send from ambiguous Facebook Page bindings", async () => {
    m.fbPage.mockResolvedValue([
      { tenantId: "t-1", externalId: "page-1", accessToken: "token-1" },
      { tenantId: "t-2", externalId: "page-1", accessToken: "token-2" },
    ]);
    expect(await handleCommentEvent({ ...igEvent, platform: "FACEBOOK", accountId: "page-1" })).toEqual({ status: "no_account" });
    expect(m.fbPage).toHaveBeenCalledWith({ where: { externalId: "page-1", platform: "FACEBOOK", status: "CONNECTED" }, select: { tenantId: true, externalId: true, accessToken: true }, take: 2 });
    expect(m.rules).not.toHaveBeenCalled();
    expect(m.logCreate).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not send for an unknown Facebook Page", async () => {
    m.fbPage.mockResolvedValue([]);
    expect(await handleCommentEvent({ ...igEvent, platform: "FACEBOOK", accountId: "missing" })).toEqual({ status: "no_account" });
    expect(m.rules).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

// These regression fixtures model an enabled channel rollout; dedicated rollout tests cover denial.
vi.mock("./channelAvailability.service", () => ({
  assertChannelAvailable: vi.fn(async () => {}), isChannelAvailable: vi.fn(async () => true),
  getEffectiveChannelAvailability: vi.fn(async () => ({ channels: { WHATSAPP: true, INSTAGRAM: true, FACEBOOK: true, WEBCHAT: true, TELEGRAM: false }, updatedAt: null })),
}));
