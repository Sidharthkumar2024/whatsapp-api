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

  it("distinguishes activated inbound browser calling from settings, demo and live acceptance", () => {
    const guide = LEARN_GUIDES.find((item) => item.id === "whatsapp-calling")!;
    expect(guide.details?.availability?.description).toContain("off by default");
    expect(guide.details?.availability?.description).toContain("Live Meta call delivery and audio have not been verified");
    expect(guide.details?.availability?.description).toContain("does not establish native Android or iPhone calling support");
    expect(guide.steps[1]).toContain("Check calling status");
    expect(guide.steps[2]).toContain("server confirms Meta’s acceptance");
    expect(guide.steps[3]).toContain("Hang up stops local audio immediately");
    expect(guide.steps[4]).toContain("latest 50 calls visible to your role");
    expect(guide.steps[4]).toContain("End unconfirmed");
    expect(guide.steps[5]).toContain("The demo uses no audio or WhatsApp connection.");
    expect(guide.details?.roles).toEqual(["Business administrator", "Team lead", "Agent"]);
    expect(guide.details?.visuals).toHaveLength(2);
    expect(guide.details?.visuals?.[1].afterStep).toBe(6);
    expect(guide.links[0].href).toBe("/whatsapp-numbers");
  });
});
