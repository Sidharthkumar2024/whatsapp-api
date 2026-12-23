import { describe, expect, it } from "vitest";
import { liveMessageEligible, matchYouTubeLiveRule, parseYouTubeLiveRules, youtubeLiveRuleSchema, youtubeLiveSettingsSchema } from "./youtubeLiveChatCore";
const rule = { key: "price", name: "Price", enabled: true, matchType: "CONTAINS" as const, keywords: ["price"], replyText: "Our price list is on our website.", priority: 2 };
describe("approved YouTube live keyword decisions", () => {
  it("applies stable priority, exact versus contains and skips stop requests", () => {
    expect(matchYouTubeLiveRule([rule, { ...rule, key: "exact", priority: 0, matchType: "EXACT", keywords: ["price please"] }], " PRICE PLEASE ")?.key).toBe("exact");
    expect(matchYouTubeLiveRule([rule], "What is the price?")?.key).toBe("price");
    expect(matchYouTubeLiveRule([{ ...rule, enabled: false }], "price")).toBeNull();
    expect(matchYouTubeLiveRule([rule], "stop price messages")).toBeNull();
  });
  it("does not turn malformed stored JSON into permissive rules", () => {
    expect(parseYouTubeLiveRules([{ ...rule, replyText: "" }])).toEqual([]);
    expect(parseYouTubeLiveRules("not rules")).toEqual([]);
  });
  it("rejects oversized text, duplicate keys and unsupported catch-all or DM rules", () => {
    expect(youtubeLiveRuleSchema.safeParse({ ...rule, replyText: "अ".repeat(201) }).success).toBe(false);
    expect(youtubeLiveRuleSchema.safeParse({ ...rule, matchType: "ANY" }).success).toBe(false);
    expect(youtubeLiveRuleSchema.safeParse({ ...rule, private: true }).success).toBe(false);
    expect(youtubeLiveSettingsSchema.safeParse({ videoId: "video000001", enabled: false, dailyCap: 20, expectedRevision: 0, rules: [rule, rule] }).success).toBe(false);
  });
  it("excludes pre-enable history, stale messages and implausibly future messages", () => {
    const now = new Date("2026-12-05T10:00:00Z"), enabled = new Date("2026-12-05T09:59:00Z");
    expect(liveMessageEligible(new Date("2026-12-05T09:58:59Z"), enabled, now)).toBe(false);
    expect(liveMessageEligible(new Date("2026-12-05T09:59:30Z"), enabled, now)).toBe(true);
    expect(liveMessageEligible(new Date("2026-12-05T10:01:00Z"), enabled, now)).toBe(false);
    expect(liveMessageEligible(new Date("invalid"), enabled, now)).toBe(false);
    expect(liveMessageEligible(now, null, now)).toBe(false);
  });
});
