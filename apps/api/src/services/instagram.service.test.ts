import { beforeEach, describe, expect, it, vi } from "vitest";
import { assertChannelAvailable } from "./channelAvailability.service";

const mocks = vi.hoisted(() => ({
  accountFindMany: vi.fn(),
  ingest: vi.fn(),
  ruleFindMany: vi.fn(),
  ruleFindFirst: vi.fn(),
  ruleCreate: vi.fn(),
  ruleUpdate: vi.fn(),
  numberFindFirst: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  ConversationChannel: { INSTAGRAM: "INSTAGRAM" },
  prisma: {
    instagramAccount: { findMany: mocks.accountFindMany },
    instagramAutoReply: { findMany: mocks.ruleFindMany, findFirst: mocks.ruleFindFirst, create: mocks.ruleCreate, update: mocks.ruleUpdate },
    wabaNumber: { findFirst: mocks.numberFindFirst },
  },
}));

vi.mock("./channelIngest.service", () => ({ ingestInboundChannelMessage: mocks.ingest }));

import {
  matchAutoReply,
  parseInstagramWebhook,
  processInstagramEvents,
  createRule,
  updateRule,
  validateCommentRuleOptions,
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

describe("comment rule configuration", () => {
  beforeEach(() => vi.clearAllMocks());

  it("requires a comment trigger and a nonempty intent for AI matching", () => {
    expect(() => validateCommentRuleOptions({ trigger: "DM", matchType: "AI_INTENT", intent: "Wants a quote" })).toThrow();
    expect(() => validateCommentRuleOptions({ trigger: "COMMENT", matchType: "AI_INTENT", intent: " " })).toThrow();
    expect(() => validateCommentRuleOptions({ trigger: "COMMENT", matchType: "AI_INTENT", intent: "Wants a quote" })).not.toThrow();
  });

  it("allows a WhatsApp continuation only in a private comment reply", () => {
    expect(() => validateCommentRuleOptions({ trigger: "COMMENT", replyVia: "COMMENT", waNumberId: "number" })).toThrow();
    expect(() => validateCommentRuleOptions({ trigger: "COMMENT", replyVia: "DM", waText: "Hello" })).toThrow();
    expect(() => validateCommentRuleOptions({ trigger: "COMMENT", replyVia: "DM", waNumberId: "number", waText: "Hello" })).not.toThrow();
  });

  it("limits rotation to comment rules with a first public reply", async () => {
    const publicReplyVariants = ["We sent the information."];
    expect(() => validateCommentRuleOptions({ trigger: "DM", publicReplyVariants })).toThrow();
    expect(() => validateCommentRuleOptions({ trigger: "COMMENT", replyVia: "DM", publicReplyVariants })).toThrow();
    await createRule("tenant-a", {
      name: "Comment rotation", trigger: "COMMENT", replyVia: "DM", matchType: "ANY",
      responseText: "The private response", publicReply: "  Check your inbox.  ", publicReplyVariants,
    });
    expect(mocks.ruleCreate).toHaveBeenCalledWith({ data: expect.objectContaining({
      tenantId: "tenant-a", publicReply: "Check your inbox.", publicReplyVariants,
    }) });
  });

  it("keeps rotation when toggling a rule, and clears it when an older editor removes the public note", async () => {
    mocks.ruleFindFirst.mockResolvedValue({
      id: "rule-a", trigger: "COMMENT", replyVia: "DM", matchType: "ANY", enabled: true,
      publicReply: "Check your inbox.", publicReplyVariants: ["The details are in your inbox."],
    });
    await updateRule("tenant-a", "rule-a", { enabled: false });
    expect(mocks.ruleUpdate).toHaveBeenLastCalledWith({ where: { id: "rule-a", tenantId: "tenant-a" }, data: { enabled: false } });
    await updateRule("tenant-a", "rule-a", { publicReply: null });
    expect(mocks.ruleUpdate).toHaveBeenLastCalledWith({ where: { id: "rule-a", tenantId: "tenant-a" }, data: { publicReply: null, publicReplyVariants: [] } });
  });

  it("refuses a WhatsApp number belonging to another workspace before saving", async () => {
    mocks.numberFindFirst.mockResolvedValue(null);
    await expect(createRule("tenant-a", {
      name: "Product question", trigger: "COMMENT", replyVia: "DM", matchType: "ANY",
      responseText: "Message us here", waNumberId: "number-b",
    })).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.numberFindFirst).toHaveBeenCalledWith({
      where: { id: "number-b", tenantId: "tenant-a", status: "ACTIVE" }, select: { id: true },
    });
    expect(mocks.ruleCreate).not.toHaveBeenCalled();
  });

  it("persists validated intent and continuation fields on the owning tenant", async () => {
    mocks.numberFindFirst.mockResolvedValue({ id: "number-a" });
    mocks.ruleCreate.mockResolvedValue({ id: "rule-a" });
    await createRule("tenant-a", {
      name: "Product question", trigger: "COMMENT", replyVia: "DM", matchType: "AI_INTENT",
      responseText: "Message us here", intent: "  Wants a price  ", waNumberId: "number-a", waText: "  Price please  ",
    });
    expect(mocks.ruleCreate).toHaveBeenCalledWith({ data: expect.objectContaining({
      tenantId: "tenant-a", matchType: "AI_INTENT", intent: "Wants a price", waNumberId: "number-a", waText: "Price please",
    }) });
  });

  it("allows disabling a rule after its connected number becomes unavailable", async () => {
    mocks.ruleFindFirst.mockResolvedValue({
      id: "rule-a", name: "Rule", trigger: "COMMENT", replyVia: "DM", matchType: "ANY",
      responseText: "Hello", enabled: true, waNumberId: "old-number", waText: "hello",
    });
    await updateRule("tenant-a", "rule-a", { enabled: false });
    expect(mocks.numberFindFirst).not.toHaveBeenCalled();
    expect(mocks.ruleUpdate).toHaveBeenCalledWith({ where: { id: "rule-a", tenantId: "tenant-a" }, data: { enabled: false } });
  });
});

describe("existing rule editor updates", () => {
  beforeEach(() => vi.clearAllMocks());

  it("keeps the full editor payload tenant-bound and does not recreate the rule", async () => {
    mocks.ruleFindFirst.mockResolvedValue({ id: "rule-a", trigger: "COMMENT", replyVia: "DM", matchType: "ANY", enabled: true, platform: "FACEBOOK", waNumberId: null, waText: null });
    mocks.numberFindFirst.mockResolvedValue({ id: "number-a" });
    const input = { name: "  Edited rule  ", trigger: "COMMENT", replyVia: "DM", matchType: "AI_INTENT", keywords: [], responseText: "  Your price  ", enabled: true, order: 4, platform: "FACEBOOK", postIds: ["post-a", "post-a"], publicReply: "  Check your inbox  ", intent: "  Wants a quote  ", waNumberId: "number-a", waText: "  Hello  " };
    await updateRule("tenant-a", "rule-a", input);
    expect(mocks.ruleFindFirst).toHaveBeenCalledWith({ where: { id: "rule-a", tenantId: "tenant-a" } });
    expect(mocks.ruleUpdate).toHaveBeenCalledWith({ where: { id: "rule-a", tenantId: "tenant-a" }, data: { ...input, name: "Edited rule", responseText: "Your price", postIds: ["post-a"], publicReply: "Check your inbox", intent: "Wants a quote", waText: "Hello" } });
    expect(mocks.ruleCreate).not.toHaveBeenCalled();
  });

  it("does not consult or update another workspace's rule", async () => {
    mocks.ruleFindFirst.mockResolvedValue(null);
    await expect(updateRule("tenant-a", "foreign-rule", { responseText: "Hello" })).rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.ruleUpdate).not.toHaveBeenCalled();
  });

  it("permits clearing a WhatsApp continuation when the Facebook rule remains enabled", async () => {
    mocks.ruleFindFirst.mockResolvedValue({ id: "rule-a", trigger: "COMMENT", replyVia: "DM", matchType: "ANY", enabled: true, platform: "FACEBOOK", waNumberId: "old-number", waText: "Hello" });
    vi.mocked(assertChannelAvailable).mockImplementation(async channel => {
      if (channel === "WHATSAPP") throw new Error("WhatsApp is disabled");
    });
    try {
      await updateRule("tenant-a", "rule-a", { waNumberId: null, waText: null });
      expect(assertChannelAvailable).toHaveBeenCalledExactlyOnceWith("FACEBOOK", "tenant-a");
      expect(mocks.ruleUpdate).toHaveBeenCalledWith({ where: { id: "rule-a", tenantId: "tenant-a" }, data: { waNumberId: null, waText: null } });
    } finally {
      vi.mocked(assertChannelAvailable).mockResolvedValue(undefined);
    }
  });
});

describe("once-per-sender editor options", () => {
  beforeEach(() => vi.clearAllMocks());

  it("persists the comment-only option on create and edit for the authenticated tenant", async () => {
    await createRule("tenant-a", { name: "Once", trigger: "COMMENT", replyVia: "DM", responseText: "Details", oncePerSender: true });
    expect(mocks.ruleCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ tenantId: "tenant-a", oncePerSender: true }) });
    mocks.ruleFindFirst.mockResolvedValue({ id: "rule-a", trigger: "COMMENT", replyVia: "DM", enabled: true, platform: "FACEBOOK", waNumberId: null, oncePerSender: true });
    await updateRule("tenant-a", "rule-a", { oncePerSender: false });
    expect(mocks.ruleUpdate).toHaveBeenCalledWith({ where: { id: "rule-a", tenantId: "tenant-a" }, data: { oncePerSender: false } });
  });

  it("rejects enabling the option for a DM rule", async () => {
    await expect(createRule("tenant-a", { name: "Wrong trigger", trigger: "DM", responseText: "Details", oncePerSender: true })).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.ruleCreate).not.toHaveBeenCalled();
  });

  it("lets an older editor change a comment rule to DM without retaining an invisible comment restriction", async () => {
    mocks.ruleFindFirst.mockResolvedValue({ id: "rule-a", trigger: "COMMENT", replyVia: "DM", enabled: true, platform: "INSTAGRAM", waNumberId: null, oncePerSender: true });
    await updateRule("tenant-a", "rule-a", { trigger: "DM" });
    expect(mocks.ruleUpdate).toHaveBeenCalledWith({ where: { id: "rule-a", tenantId: "tenant-a" }, data: expect.objectContaining({ trigger: "DM", oncePerSender: false }) });
  });
});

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
          messaging: [{ sender: { id: "u9" }, recipient: { id: "acct1" }, message: { mid: "ig-mid", text: "price?" } }],
        },
      ],
    });
    expect(events).toEqual([{ igUserId: "acct1", trigger: "DM", text: "price?", senderId: "u9", providerMessageId: "ig-mid" }]);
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
  beforeEach(() => { vi.clearAllMocks(); mocks.ingest.mockResolvedValue({ messageId: "m1" }); });

  it("persists a signed inbound DM while rollout is disabled and skips outbound rule dispatch", async () => {
    const { isChannelAvailable } = await import("./channelAvailability.service");
    mocks.accountFindMany.mockResolvedValue([{ tenantId: "t1" }]);
    vi.mocked(isChannelAvailable).mockResolvedValueOnce(false);
    expect(await processInstagramEvents([{ igUserId: "acct1", trigger: "DM", text: "hello", senderId: "user1", providerMessageId: "signed-message" }])).toMatchObject([{ status: "no_match" }]);
    expect(mocks.ingest).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "t1", providerMessageId: "signed-message" }));
    expect(mocks.ruleFindMany).not.toHaveBeenCalled();
  });

  it("returns no_account when the IG id isn't connected", async () => {
    mocks.accountFindMany.mockResolvedValue([]);
    const out = await processInstagramEvents([
      { igUserId: "x", trigger: "DM", text: "hi", senderId: "u1", providerMessageId: "ig-mid" },
    ]);
    expect(out[0].status).toBe("no_account");
  });

  it("resolves the matching rule for a connected account", async () => {
    mocks.accountFindMany.mockResolvedValue([{ tenantId: "t1" }]);
    mocks.ruleFindMany.mockResolvedValue([
      { id: "r1", trigger: "DM", replyVia: "DM", matchType: "CONTAINS", keywords: ["price"], responseText: "₹999", enabled: true, order: 0 },
    ]);
    const out = await processInstagramEvents([
      { igUserId: "acct1", trigger: "DM", text: "what is the price?", senderId: "u1", providerMessageId: "ig-mid" },
    ]);
    expect(out[0]).toMatchObject({ status: "matched", ruleId: "r1", reply: "₹999", replyVia: "DM" });
  });

  it("returns no_match when no rule applies", async () => {
    mocks.accountFindMany.mockResolvedValue([{ tenantId: "t1" }]);
    mocks.ruleFindMany.mockResolvedValue([]);
    const out = await processInstagramEvents([
      { igUserId: "acct1", trigger: "DM", text: "hello", senderId: "u1", providerMessageId: "ig-mid" },
    ]);
    expect(out[0].status).toBe("no_match");
  });
});

describe("Instagram signed-DM boundary", () => {
  it("ignores missing message IDs, self echoes, deletions and inconsistent receiving IDs", () => {
    const event = { sender: { id: "user" }, recipient: { id: "IG1" }, message: { mid: "signed-mid", text: "hello" } };
    for (const patch of [
      { message: { text: "no id" } }, { sender: { id: "IG1" } }, { recipient: { id: "other" } },
      { message: { ...event.message, is_echo: true } }, { message: { ...event.message, is_self: true } }, { message: { ...event.message, is_deleted: true } },
    ]) expect(parseInstagramWebhook({ entry: [{ id: "IG1", messaging: [{ ...event, ...patch }] }] })).toEqual([]);
  });
  it("retains unsupported attachments as an honest placeholder without a media URL", () => {
    const events = parseInstagramWebhook({ entry: [{ id: "IG1", messaging: [{ sender: { id: "user" }, recipient: { id: "IG1" }, message: { mid: "attachment-mid", attachments: [{ type: "video", payload: { url: "https://private.example/token" } }] } }] }] });
    expect(events[0]).toMatchObject({ unsupportedMedia: true, providerMessageId: "attachment-mid", text: expect.stringContaining("Open it in Instagram") });
    expect(JSON.stringify(events)).not.toContain("private.example");
  });
  it("does not choose a tenant from an ambiguous connected account or run automation on a replay", async () => {
    const event = { igUserId: "IG1", trigger: "DM" as const, senderId: "user", providerMessageId: "mid", text: "hi" };
    mocks.accountFindMany.mockResolvedValueOnce([{ tenantId: "t1" }, { tenantId: "foreign" }]);
    const before = mocks.ingest.mock.calls.length;
    await expect(processInstagramEvents([event])).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.ingest.mock.calls.length).toBe(before);
    mocks.accountFindMany.mockResolvedValueOnce([{ tenantId: "t1" }]); mocks.ingest.mockResolvedValueOnce({ duplicate: true });
    expect((await processInstagramEvents([event]))[0].status).toBe("duplicate");
  });
  it("propagates ingestion failure for webhook retry", async () => {
    mocks.accountFindMany.mockResolvedValueOnce([{ tenantId: "t1" }]); mocks.ingest.mockRejectedValueOnce(new Error("storage unavailable"));
    await expect(processInstagramEvents([{ igUserId: "IG1", trigger: "DM", senderId: "user", providerMessageId: "mid", text: "hi" }])).rejects.toThrow("storage unavailable");
  });
});

// These regression fixtures model an enabled channel rollout; dedicated rollout tests cover denial.
vi.mock("./channelAvailability.service", () => ({
  assertChannelAvailable: vi.fn(async () => {}), isChannelAvailable: vi.fn(async () => true),
  getEffectiveChannelAvailability: vi.fn(async () => ({ channels: { WHATSAPP: true, INSTAGRAM: true, FACEBOOK: true, WEBCHAT: true, TELEGRAM: false }, updatedAt: null })),
}));
