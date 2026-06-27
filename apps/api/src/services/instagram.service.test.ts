import { describe, expect, it, vi } from "vitest";

vi.mock("@nexaflow/db", () => ({ prisma: {} }));

import { matchAutoReply, type AutoReplyRule } from "./instagram.service";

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
