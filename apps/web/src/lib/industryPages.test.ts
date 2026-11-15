import { describe, expect, it } from "vitest";
import { INDUSTRIES, industryBySlug } from "../components/marketing/industries";
import { featurePages } from "../components/marketing/data";
import { TEMPLATE_STARTERS } from "../../app/templates/templateStarters";

describe("industry pages (ADR-089)", () => {
  it("has ten unique pages, each with its own starter templates", () => {
    expect(INDUSTRIES).toHaveLength(10);
    expect(new Set(INDUSTRIES.map((i) => i.slug)).size).toBe(10);
    expect(new Set(INDUSTRIES.map((i) => i.starterKey)).size).toBe(10);
    for (const i of INDUSTRIES) {
      expect(i.slug).toMatch(/^[a-z]+(-[a-z]+)*$/);
      expect(TEMPLATE_STARTERS.filter((t) => t.industry === i.starterKey).length, i.slug).toBeGreaterThan(0);
      expect(i.useCases.length, i.slug).toBeGreaterThanOrEqual(3);
      expect(i.chat.length, i.slug).toBeGreaterThanOrEqual(2);
    }
  });

  it("only links to feature pages that exist", () => {
    for (const i of INDUSTRIES) {
      for (const u of i.useCases) {
        const slug = u.href.replace(/^\/features\//, "");
        expect(u.href.startsWith("/features/") && slug in featurePages, `${i.slug}: ${u.href}`).toBe(true);
      }
    }
  });

  it("finds pages by slug", () => {
    expect(industryBySlug("clinics")?.name).toBe("Clinics & healthcare");
    expect(industryBySlug("nope")).toBeUndefined();
  });
});
