import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  accountFindFirst: vi.fn(),
  ruleFindMany: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    instagramAccount: { findFirst: mocks.accountFindFirst },
    instagramAutoReply: { findMany: mocks.ruleFindMany },
  },
}));

import {
  matchAutoReply,
  parseInstagramWebhook,
  processInstagramEvents,
  type AutoReplyRule,
} from "./instagram.service";

function rule(over: Partial<AutoReplyRule>): AutoReplyRule {
  return {
    trigger: "DM",
    replyVia: "DM",
    matchType: "CONTAINS",
    keywords: ["price"],
    responseText: "Here's the price",
    enabled: true,
    order: 0,
    ...over,
  };
}

describe("matchAutoReply", () => {
  it("CONTAINS matches when text includes any keyword (case-insensitive)", () => {
    const r = rule({ keywords: ["Price", "cost"] });
    expect(matchAutoReply([r], "what is the PRICE?", "DM")).toBe(r);
    expect(matchAutoReply([r], "tell me more", "DM")).toBeNull();
  });

  it("EXACT requires trimmed equality", () => {
    const r = rule({ matchType: "EXACT", keywords: ["hi"] });
    expect(matchAutoReply([r], "  HI ", "DM")).toBe(r);
    expect(matchAutoReply([r], "hi there", "DM")).toBeNull();
  });

  it("ANY is a catch-all", () => {
    const r = rule({ matchType: "ANY", keywords: [] });
    expect(matchAutoReply([r], "literally anything", "DM")).toBe(r);
  });

  it("filters by trigger", () => {
    const r = rule({ trigger: "COMMENT", matchType: "ANY" });
    expect(matchAutoReply([r], "x", "DM")).toBeNull();
    expect(matchAutoReply([r], "x", "COMMENT")).toBe(r);
  });

  it("skips disabled rules", () => {
    const r = rule({ matchType: "ANY", enabled: false });
    expect(matchAutoReply([r], "x", "DM")).toBeNull();
  });

  it("lowest order wins", () => {
    const low = rule({ matchType: "ANY", order: 1, responseText: "low" });
    const high = rule({ matchType: "ANY", order: 5, responseText: "high" });
    expect(matchAutoReply([high, low], "x", "DM")).toBe(low);
  });
});

describe("parseInstagramWebhook", () => {
  it("extracts a DM event", () => {
    const events = parseInstagramWebhook({
      entry: [
        {
          id: "acct1",
          messaging: [{ sender: { id: "u9" }, recipient: { id: "acct1" }, message: { text: "price?" } }],
        },
      ],
    });
    expect(events).toEqual([{ igUserId: "acct1", trigger: "DM", text: "price?", senderId: "u9" }]);
  });

  it("extracts a comment event with comment id", () => {
    const events = parseInstagramWebhook({
      entry: [
        {
          id: "acct1",
          changes: [{ field: "comments", value: { from: { id: "u5" }, text: "info", id: "c42" } }],
        },
      ],
    });
    expect(events).toEqual([
      { igUserId: "acct1", trigger: "COMMENT", text: "info", senderId: "u5", commentId: "c42" },
    ]);
  });

  it("ignores non-comment changes and malformed payloads", () => {
    expect(parseInstagramWebhook({})).toEqual([]);
    expect(
      parseInstagramWebhook({ entry: [{ id: "a", changes: [{ field: "mentions", value: {} }] }] }),
    ).toEqual([]);
  });
});

describe("processInstagramEvents", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns no_account when the IG id isn't connected", async () => {
    mocks.accountFindFirst.mockResolvedValue(null);
    const out = await processInstagramEvents([
      { igUserId: "x", trigger: "DM", text: "hi", senderId: "u1" },
    ]);
    expect(out[0].status).toBe("no_account");
  });

  it("resolves the matching rule for a connected account", async () => {
    mocks.accountFindFirst.mockResolvedValue({ tenantId: "t1" });
    mocks.ruleFindMany.mockResolvedValue([
      { id: "r1", trigger: "DM", replyVia: "DM", matchType: "CONTAINS", keywords: ["price"], responseText: "₹999", enabled: true, order: 0 },
    ]);
    const out = await processInstagramEvents([
      { igUserId: "acct1", trigger: "DM", text: "what is the price?", senderId: "u1" },
    ]);
    expect(out[0]).toMatchObject({ status: "matched", ruleId: "r1", reply: "₹999", replyVia: "DM" });
  });

  it("returns no_match when no rule applies", async () => {
    mocks.accountFindFirst.mockResolvedValue({ tenantId: "t1" });
    mocks.ruleFindMany.mockResolvedValue([]);
    const out = await processInstagramEvents([
      { igUserId: "acct1", trigger: "DM", text: "hello", senderId: "u1" },
    ]);
    expect(out[0].status).toBe("no_match");
  });
});
