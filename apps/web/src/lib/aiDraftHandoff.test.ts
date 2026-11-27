// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { handOffAiDraft, takeAiDraft, templateFromBroadcast } from "./aiDraftHandoff";

beforeEach(() => window.sessionStorage.clear());

describe("AI draft handoff", () => {
  it("is read once by the right editor", () => {
    handOffAiDraft("quick_reply", { shortcut: "/parking", title: "Parking", body: "Free parking behind us." }, 1000);
    expect(takeAiDraft("template", 2000)).toBeNull();
    expect(takeAiDraft("quick_reply", 2000)).toEqual({ shortcut: "/parking", title: "Parking", body: "Free parking behind us." });
    expect(takeAiDraft("quick_reply", 2000)).toBeNull();
  });

  it("drops drafts older than ten minutes", () => {
    handOffAiDraft("campaign", { name: "Diwali" }, 0);
    expect(takeAiDraft("campaign", 10 * 60 * 1000 + 1)).toBeNull();
    expect(window.sessionStorage.length).toBe(0);
  });

  it("cleans up odd stored values", () => {
    window.sessionStorage.setItem("nx_ai_draft", JSON.stringify({ target: "template", at: 0, draft: { name: 5, category: "AUTH", body: "Hi {{1}}", examples: ["Asha", 7] } }));
    expect(takeAiDraft("template", 1)).toEqual({ name: "", category: "MARKETING", body: "Hi {{1}}", examples: ["Asha", ""] });
    window.sessionStorage.setItem("nx_ai_draft", "{not json");
    expect(takeAiDraft("template", 1)).toBeNull();
  });

  it("turns a broadcast into a marketing template", () => {
    expect(templateFromBroadcast("Diwali Offer 2026!", "Hi! 20% off.")).toEqual({ name: "diwali_offer_2026", category: "MARKETING", body: "Hi! 20% off.", examples: [] });
    expect(templateFromBroadcast("!!!", "Hi")).toMatchObject({ name: "broadcast_message" });
  });
});
