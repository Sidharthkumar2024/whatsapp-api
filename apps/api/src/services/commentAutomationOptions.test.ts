import { describe, expect, it } from "vitest";
import { buildCommentModerationCalls, validateEnhancedCommentOptions } from "./commentAutomationOptions";

describe("provider-specific comment options", () => {
  it.each(["INSTAGRAM", "ALL"])("rejects unsupported likes for %s instead of accepting a nonworking control", platform => {
    expect(() => validateEnhancedCommentOptions({ trigger: "COMMENT", platform, autoLike: true })).toThrow(/Facebook Page/);
  });
  it("keeps hide independent of native messaging and uses each provider's hide parameter", () => {
    expect(() => validateEnhancedCommentOptions({ trigger: "COMMENT", platform: "INSTAGRAM", replyVia: "COMMENT", autoHide: true })).not.toThrow();
    expect(buildCommentModerationCalls("INSTAGRAM", "ig_comment", { autoHide: true })).toEqual([{ kind: "hide", path: "ig_comment", body: { hide: true } }]);
    expect(buildCommentModerationCalls("FACEBOOK", "page_comment", { autoHide: true, autoLike: true })).toEqual([
      { kind: "hide", path: "page_comment", body: { is_hidden: true } }, { kind: "like", path: "page_comment/likes", body: {} },
    ]);
  });
  it("requires a private comment reply and one explicit native target", () => {
    expect(() => validateEnhancedCommentOptions({ trigger: "DM", replyVia: "DM", continuationType: "AI_AGENT", continuationTargetId: "agent" })).toThrow(/comment rule/);
    expect(() => validateEnhancedCommentOptions({ trigger: "COMMENT", replyVia: "COMMENT", continuationType: "VISUAL_FLOW", continuationTargetId: "flow" })).toThrow(/private DM/);
    expect(() => validateEnhancedCommentOptions({ trigger: "COMMENT", replyVia: "DM", continuationType: "AI_AGENT" })).toThrow(/Choose/);
  });
  it("does not combine a native route with an unsolicited WhatsApp destination", () => {
    expect(() => validateEnhancedCommentOptions({ trigger: "COMMENT", replyVia: "DM", continuationType: "AI_AGENT", continuationTargetId: "agent", waNumberId: "number" })).toThrow(/or a WhatsApp link/);
    expect(() => validateEnhancedCommentOptions({ trigger: "COMMENT", replyVia: "DM", continuationType: "AI_AGENT", continuationTargetId: "agent" })).not.toThrow();
  });
});
