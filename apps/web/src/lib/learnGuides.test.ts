import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { LEARN_CATEGORIES, LEARN_GUIDES } from "../../app/learn/guides";

describe("Learn content integrity", () => {
  it("keeps category, related-guide and step references valid", () => {
    const ids = new Set(LEARN_GUIDES.map((guide) => guide.id));
    expect(ids.size).toBe(LEARN_GUIDES.length);
    for (const category of LEARN_CATEGORIES) for (const id of category.guideIds) expect(ids.has(id), `${category.id}: ${id}`).toBe(true);
    for (const guide of LEARN_GUIDES) {
      expect(guide.details?.prerequisites?.length, guide.id).toBeGreaterThan(0);
      expect(guide.details?.stepTitles?.length, guide.id).toBe(guide.steps.length);
      for (const id of guide.details?.relatedGuideIds ?? []) expect(ids.has(id), `${guide.id}: ${id}`).toBe(true);
      for (const visual of guide.details?.visuals ?? []) {
        expect(visual.afterStep).toBeGreaterThan(0);
        expect(visual.afterStep).toBeLessThanOrEqual(guide.steps.length);
        const asset = fileURLToPath(new URL(`../../public${visual.src}`, import.meta.url));
        expect(existsSync(asset), visual.src).toBe(true);
      }
    }
  });

  it("describes the current Calling switch and simulation without promising live audio", () => {
    const guide = LEARN_GUIDES.find((item) => item.id === "whatsapp-calling")!;
    expect(guide.details?.availability?.description).toContain("Live browser audio is not implemented");
    expect(guide.steps[1]).toContain("Check calling status");
    expect(guide.steps[3]).toContain("The demo uses no audio or WhatsApp connection.");
    expect(guide.details?.visuals).toHaveLength(2);
    expect(guide.links[0].href).toBe("/whatsapp-numbers");
  });
});
