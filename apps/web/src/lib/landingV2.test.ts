import { describe, expect, it } from "vitest";
import { CHANNELS, EVERYTHING, FAQS, MARQUEE, STORIES } from "../components/marketing/v2/landingContent";

describe("landing page v2 content", () => {
  it("has unique sections with four points each", () => {
    expect(new Set(STORIES.map((s) => s.id)).size).toBe(STORIES.length);
    for (const s of STORIES) {
      expect(s.points, s.id).toHaveLength(4);
      expect(s.title.trim() && s.highlight.trim() && s.text.trim(), s.id).toBeTruthy();
      if (s.id !== "inbox") expect(s.scene, s.id).toBeDefined();
    }
  });

  it("has no duplicate labels", () => {
    for (const list of [MARQUEE.map((m) => m.label), CHANNELS.map((c) => c.label), EVERYTHING.map((e) => e.title), FAQS.map((f) => f.q)]) {
      expect(new Set(list).size).toBe(list.length);
    }
  });
});
