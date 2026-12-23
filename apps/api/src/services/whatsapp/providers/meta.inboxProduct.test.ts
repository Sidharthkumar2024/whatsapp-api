import { afterEach, expect, it, vi } from "vitest";
import { metaProvider } from "./meta";
afterEach(() => vi.unstubAllGlobals());
it("sends a native single-product interactive payload with the exact verified catalog and retailer ID", async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json({ messages: [{ id: "wamid.product" }] })); vi.stubGlobal("fetch", fetcher);
  expect(await metaProvider.sendProduct!({ phoneNumberId: "12345", accessToken: "fixture-token", to: "919900000001", body: "Product details", catalogId: "67890", productRetailerId: "SKU-Exact" })).toEqual({ providerMessageId: "wamid.product" });
  expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ messaging_product: "whatsapp", to: "919900000001", type: "interactive", interactive: { type: "product", body: { text: "Product details" }, action: { catalog_id: "67890", product_retailer_id: "SKU-Exact" } } });
});
