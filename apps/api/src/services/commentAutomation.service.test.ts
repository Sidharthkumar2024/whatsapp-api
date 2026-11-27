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
    constructor(message: string, { code }: { code: string }) { super(message); this.code = code; }
  }
  return {
    Prisma: { PrismaClientKnownRequestError },
    SocialPlatform: { FACEBOOK: "FACEBOOK" },
    SocialAccountStatus: { CONNECTED: "CONNECTED" },
    prisma: {
      instagramAccount: { findMany: m.igAccount },
      socialAccount: { findMany: m.fbPage },
      instagramAutoReply: { findMany: m.rules, updateMany: m.hit },
      commentReplyLog: { create: m.logCreate, update: m.logUpdate },
    },
  };
});
vi.mock("../lib/tokenCrypto", () => ({ decryptTokenIfNeeded: (v: string | null) => v }));

import { Prisma } from "@nexaflow/db";
import {
  buildCommentReplies,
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
    m.hit.mockResolvedValue({ count: 1 });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("claims the comment, counts the hit and sends the DM for the account's tenant", async () => {
    expect(await handleCommentEvent(igEvent)).toEqual({ status: "sent", tenantId: "t-1", ruleId: "r1" });
    expect(m.rules).toHaveBeenCalledWith({ where: { tenantId: "t-1", trigger: "COMMENT", enabled: true } });
    expect(m.logCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ tenantId: "t-1", platform: "INSTAGRAM", commentId: "c-1" }) }));
    expect(m.hit).toHaveBeenCalledWith({ where: { id: "r1", tenantId: "t-1" }, data: { hitCount: { increment: 1 }, lastHitAt: expect.any(Date) } });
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
