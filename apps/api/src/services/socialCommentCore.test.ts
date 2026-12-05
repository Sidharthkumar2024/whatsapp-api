import { afterEach, describe, expect, it, vi } from "vitest";
import { COMMENT_ELIGIBILITY_MS, commentEligible, matchesSocialComment, socialCommentAccountFingerprint, socialCommentRuleSchema, socialCommentSettingsSchema, socialCommentsEnabled, stopComment } from "./socialCommentCore";

afterEach(() => vi.unstubAllEnvs());
describe("public comment eligibility and explicit policy", () => {
  it("is off by default and accepts only the explicit flag", () => {
    vi.stubEnv("YOUTUBE_COMMENT_REPLIES_ENABLED", ""); expect(socialCommentsEnabled()).toBe(false);
    vi.stubEnv("YOUTUBE_COMMENT_REPLIES_ENABLED", "1"); expect(socialCommentsEnabled()).toBe(false);
    vi.stubEnv("YOUTUBE_COMMENT_REPLIES_ENABLED", "true"); expect(socialCommentsEnabled()).toBe(true);
  });
  it("defaults new rules off and rejects hidden fields, excessive caps and invalid video identifiers", () => {
    const rule = { name: "Pricing", matchType: "EXACT", keywords: ["price"], replyText: "Visit our website.", expectedRevision: 0 };
    expect(socialCommentRuleSchema.parse(rule).enabled).toBe(false);
    expect(socialCommentRuleSchema.safeParse({ ...rule, tenantId: "other" }).success).toBe(false);
    const settings = { enabled: true, allOwnVideos: false, videoIds: ["video000001"], dailyCap: 10, expectedRevision: 0 };
    expect(socialCommentSettingsSchema.parse(settings).consent).toBe(false);
    expect(socialCommentSettingsSchema.safeParse({ ...settings, dailyCap: 51 }).success).toBe(false);
    expect(socialCommentSettingsSchema.safeParse({ ...settings, videoIds: ["https://elsewhere.test"] }).success).toBe(false);
  });
  it("matches only enabled exact or contains rules and recognizes STOP separately", () => {
    const rule = { enabled: true, matchType: "EXACT", keywords: [" Price "] };
    expect(matchesSocialComment(rule, " PRICE ")).toBe(true);
    expect(matchesSocialComment(rule, "price please")).toBe(false);
    expect(matchesSocialComment({ ...rule, matchType: "CONTAINS" }, "Price please")).toBe(true);
    expect(matchesSocialComment({ ...rule, enabled: false }, "price")).toBe(false);
    for (const text of ["STOP please", "unsubscribe", "Do not reply", "don't reply", " no more messages "]) expect(stopComment(text)).toBe(true);
    expect(stopComment("stopping by to ask a question")).toBe(false);
  });
  it("never enrolls pre-enable, older than seven-day or future comments", () => {
    const now = new Date("2026-12-04T12:00:00Z"), enabled = new Date(now.getTime() - 1000);
    expect(commentEligible(enabled, enabled, now)).toBe(true);
    expect(commentEligible(new Date(enabled.getTime() - 1), enabled, now)).toBe(false);
    expect(commentEligible(new Date(now.getTime() - COMMENT_ELIGIBILITY_MS - 1), new Date(0), now)).toBe(false);
    expect(commentEligible(new Date(now.getTime() + 60_001), enabled, now)).toBe(false);
    expect(commentEligible(now, null, now)).toBe(false);
    expect(commentEligible(new Date("invalid"), enabled, now)).toBe(false);
  });
  it("binds policy to the exact account, grant actor, channel and encrypted credential", () => {
    const account = { id: "a", tenantId: "t", platform: "YOUTUBE", status: "CONNECTED", externalId: "channel", oauthRefreshToken: "encrypted", oauthGrantedScopes: ["b", "a"], oauthAuthorizedUserId: "u", oauthGrantedAt: new Date(0) };
    const saved = socialCommentAccountFingerprint(account);
    expect(socialCommentAccountFingerprint({ ...account, oauthGrantedScopes: ["a", "b"] })).toBe(saved);
    for (const patch of [{ externalId: "foreign" }, { tenantId: "other" }, { oauthRefreshToken: "rotated" }, { oauthAuthorizedUserId: "other" }, { oauthGrantedScopes: [] }]) expect(socialCommentAccountFingerprint({ ...account, ...patch })).not.toBe(saved);
    expect(saved).not.toContain("encrypted");
  });
});
