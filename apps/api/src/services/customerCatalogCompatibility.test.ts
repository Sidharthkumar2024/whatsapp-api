import { describe, expect, it, vi } from "vitest";
import { verifyCustomerCatalogSelector } from "./customerCatalogCompatibility";
import { CUSTOMER_ANNUAL_CATALOG_REVISION } from "./customerCatalogRevision";

describe("selector-capable API publication checkpoint", () => {
  it("accepts the running selector version without following redirects or using a cached response", async () => {
    const request = vi.fn().mockResolvedValue(new Response("{}", { headers: { "x-nexaflow-catalog-selector": CUSTOMER_ANNUAL_CATALOG_REVISION } }));
    await verifyCustomerCatalogSelector("https://api.example.test", request);
    expect(request).toHaveBeenCalledWith(new URL("https://api.example.test/api/v1/pricing/plans"), expect.objectContaining({ redirect: "error", cache: "no-store" }));
  });

  it.each([
    new Response("{}"), new Response("{}", { headers: { "x-nexaflow-catalog-selector": "old" } }),
    new Response("{}", { status: 503, headers: { "x-nexaflow-catalog-selector": CUSTOMER_ANNUAL_CATALOG_REVISION } }),
  ])("refuses publication when the live API cannot prove compatibility", async response => {
    await expect(verifyCustomerCatalogSelector("https://api.example.test", vi.fn().mockResolvedValue(response))).rejects.toThrow("selector API");
  });

  it.each(["http://api.example.test", "https://user:password@api.example.test", "https://api.example.test/path", "https://api.example.test/?other=1"])("does not request a noncanonical origin %s", async value => {
    const request = vi.fn();
    await expect(verifyCustomerCatalogSelector(value, request)).rejects.toThrow("canonical HTTPS");
    expect(request).not.toHaveBeenCalled();
  });
});
