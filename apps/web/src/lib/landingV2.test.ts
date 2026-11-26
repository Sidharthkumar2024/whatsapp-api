import { describe, expect, it } from "vitest";
import { FAQS, MARQUEE, STORIES } from "../components/marketing/v2/landingContent";
import { CHANNEL_STRIP, CHIP_GLYPHS, GRID, HERO_SCENES, NAV_LINKS, ORBIT_INNER } from "../components/marketing/v3/content";

describe("landing page content", () => {
  it("has unique sections with four points each", () => {
    expect(new Set(STORIES.map((s) => s.id)).size).toBe(STORIES.length);
    for (const s of STORIES) {
      expect(s.points, s.id).toHaveLength(4);
      expect(s.title.trim() && s.highlight.trim() && s.text.trim(), s.id).toBeTruthy();
      if (s.id !== "inbox") expect(s.scene, s.id).toBeDefined();
    }
  });

  it("has no duplicate labels", () => {
    const lists = [
      MARQUEE.map((m) => m.label), CHANNEL_STRIP.map((c) => c.label), GRID.map((g) => g.title),
      FAQS.map((f) => f.q), HERO_SCENES.map((h) => h.scene),
    ];
    for (const list of lists) expect(new Set(list).size).toBe(list.length);
  });

  it("links the header to sections that exist", () => {
    const ids = new Set(["features", "pricing", "faq", ...STORIES.map((s) => s.id)]);
    for (const link of NAV_LINKS) expect(ids.has(link.href.slice(1)), link.href).toBe(true);
  });

  it("gives marks only to names the page shows", () => {
    const shown = new Set([...STORIES.flatMap((s) => s.chips ?? []), ...CHANNEL_STRIP.map((c) => c.label), ...ORBIT_INNER.map((c) => c.label)]);
    for (const name of Object.keys(CHIP_GLYPHS)) expect(shown.has(name), name).toBe(true);
  });
});
