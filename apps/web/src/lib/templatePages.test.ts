import { describe, expect, it } from "vitest";
import { TEMPLATE_STARTERS } from "../../app/templates/templateStarters";
import { relatedTemplates, repeatsAnotherTemplate, templatePageDescription, templatePageTitle, templateTranslations } from "./templatePages";

const get = (id: string) => TEMPLATE_STARTERS.find(template => template.id === id)!;

describe("public template pages", () => {
  it("gives every page its own title and a description that fits a search result", () => {
    const titles = TEMPLATE_STARTERS.map(templatePageTitle);
    const descriptions = TEMPLATE_STARTERS.map(templatePageDescription);
    expect(new Set(titles).size).toBe(titles.length);
    expect(new Set(descriptions).size).toBe(descriptions.length);
    for (const text of descriptions) { expect(text.length).toBeGreaterThan(60); expect(text.length).toBeLessThanOrEqual(160); }
  });

  it("names a Hindi template in English too, and links its languages both ways", () => {
    expect(templatePageTitle(get("support-case-assigned-hi"))).toMatch(/^[A-Za-z ]+: WhatsApp template in Hindi$/);
    expect(templateTranslations(get("support-case-assigned")).map(t => t.id)).toContain("support-case-assigned-hi");
    expect(templateTranslations(get("support-case-assigned-hi")).map(t => t.id)).toContain("support-case-assigned");
  });

  it("links every template page from another template page", () => {
    const linked = new Set(TEMPLATE_STARTERS.flatMap(template => relatedTemplates(template).map(other => other.id)));
    expect(TEMPLATE_STARTERS.filter(template => !linked.has(template.id))).toEqual([]);
    for (const template of TEMPLATE_STARTERS) expect(relatedTemplates(template)).not.toContain(template);
  });

  it("lists only the first of the templates that share one wording", () => {
    expect(repeatsAnotherTemplate(get("shopify-template-cod-confirmation"))).toBe(false);
    expect(repeatsAnotherTemplate(get("woocommerce-template-cod-confirmation"))).toBe(true);
    expect(TEMPLATE_STARTERS.filter(repeatsAnotherTemplate).length).toBeLessThan(20);
  });
});
