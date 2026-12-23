import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CONNECTOR_CATALOG } from "../../../api/src/services/integrationCatalog";
import { INTEGRATION_PAGES, integrationBySlug, integrationLogo } from "../content/integrationPages";
import { SOLUTIONS } from "../content/solutions";
import { featurePages } from "../components/marketing/data";
import { industryBySlug } from "../components/marketing/industries";
import { sampleAddress } from "../components/marketing/pages/BrandPreview";
import { monthlyMargin } from "../components/marketing/pages/EarningsPlanner";

describe("public solution and integration pages", () => {
  it("has a page for every finished connector and none for a missing one", () => {
    const shown = INTEGRATION_PAGES.flatMap(({ connector }) => connector ?? []).sort();
    expect(shown).toEqual(CONNECTOR_CATALOG.filter(({ codeComplete }) => codeComplete).map(({ provider }) => provider).sort());
  });
  it("uses unique addresses and logos that exist", () => {
    expect(new Set(INTEGRATION_PAGES.map(({ slug }) => slug)).size).toBe(INTEGRATION_PAGES.length);
    for (const item of INTEGRATION_PAGES) {
      const logo = integrationLogo(item);
      if (logo) expect(existsSync(new URL(`../../public${logo}`, import.meta.url)), logo).toBe(true);
    }
  });
  it("links solutions only to pages that exist", () => {
    for (const item of SOLUTIONS) {
      for (const { href } of item.steps) expect(href.replace("/features/", "") in featurePages, href).toBe(true);
      for (const slug of item.integrations) expect(integrationBySlug(slug), slug).toBeDefined();
      for (const slug of item.industries) expect(industryBySlug(slug), slug).toBeDefined();
    }
  });
  it("makes a safe sample address and a correct margin", () => {
    expect(sampleAddress("Café & Co.")).toBe("chat.cafe-co.example");
    expect(sampleAddress("  ")).toBe("chat.yourbrand.example");
    expect(monthlyMargin({ clients: 10, price: 3000, cost: 1500, fixed: 5000 })).toBe(10_000);
    expect(monthlyMargin({ clients: 1, price: 100, cost: 500, fixed: 0 })).toBe(-400);
  });
});
