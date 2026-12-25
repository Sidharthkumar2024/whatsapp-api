import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ tenant: vi.fn(), numbers: vi.fn(), ads: vi.fn(), products: vi.fn(), identity: vi.fn(), fetch: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: {
  tenant: { findUnique: m.tenant }, wabaNumber: { findMany: m.numbers }, metaAdsConnection: { findUnique: m.ads }, catalogProduct: { findMany: m.products },
} }));
vi.mock("./wabaNumber.service", () => ({ resolveSendIdentity: m.identity }));
vi.mock("../lib/tokenCrypto", () => ({ decryptTokenIfNeeded: (value: string) => value }));

import { fetchMetaCatalogProducts, listLinkedMetaCatalogs, pushCatalogToMeta } from "./commerceCatalogMeta.service";

const product = { retailerId: "TEE-1", title: "Blue tee", description: null, price: 79905, currency: "inr", imageUrl: "https://cdn.example.com/a.jpg", availability: "IN_STOCK" };
const denied = () => Response.json({ error: { code: 200, message: "secret detail" } }, { status: 403 });

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", m.fetch);
  m.tenant.mockResolvedValue({ name: "Demo shop", wabaId: "10001" });
  m.numbers.mockResolvedValue([{ id: "n1", wabaId: null, isPrimary: true, displayPhoneNumber: "+91 90000 00001" }]);
  m.identity.mockResolvedValue({ phoneNumberId: "p1", accessToken: "wa-token" });
  m.ads.mockResolvedValue({ accessToken: "ads-token" });
  m.products.mockResolvedValue([product, { ...product, retailerId: "TEE-2" }, { ...product, retailerId: "TEE-3", imageUrl: null }]);
});
afterEach(() => vi.unstubAllGlobals());

describe("Meta catalog", () => {
  it("lists the catalogs linked to the workspace's WhatsApp account", async () => {
    m.fetch.mockResolvedValue(Response.json({ data: [{ id: "900001", name: "Main" }, { id: "bad" }] }));
    await expect(listLinkedMetaCatalogs("t1")).resolves.toEqual([{ id: "900001", name: "Main" }]);
    expect(m.numbers).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: "t1", status: "ACTIVE" } }));
    expect(m.fetch.mock.calls[0][0]).toContain("/10001/product_catalogs?");
  });

  it("sends products with a photo, keeps the link of known ones and reports refusals", async () => {
    m.fetch.mockResolvedValueOnce(Response.json({ data: [{ retailer_id: "TEE-2" }] }))
      .mockResolvedValueOnce(Response.json({ handles: ["h"], validation_status: [{ retailer_id: "TEE-2", errors: [{ message: "Image too small" }] }] }));
    await expect(pushCatalogToMeta("t1", "c1", "900001")).resolves.toEqual({ sent: 1, missingPhoto: 1, rejected: [{ sku: "TEE-2", reason: "Image too small" }] });
    const [url, init] = m.fetch.mock.calls[1];
    expect(url).toMatch(/\/900001\/items_batch$/);
    const items = JSON.parse(init.body.get("requests")).map((row: { data: Record<string, unknown> }) => row.data);
    expect(items[0]).toMatchObject({ id: "TEE-1", price: "799.05 INR", brand: "Demo shop", link: expect.stringMatching(/^https:\/\/wa\.me\/919000000001\?text=/) });
    expect(items[1]).not.toHaveProperty("link");
    expect(items).toHaveLength(2);
  });

  it("tries the Ads connection when WhatsApp has no catalog access, and never puts a token in an address", async () => {
    m.fetch.mockResolvedValueOnce(denied()).mockResolvedValueOnce(Response.json({ data: [{ retailer_id: "A" }], paging: { next: "x", cursors: { after: "c2" } } }))
      .mockResolvedValueOnce(Response.json({ data: [{ retailer_id: "B" }] }));
    await expect(fetchMetaCatalogProducts("t1", "900001")).resolves.toHaveLength(2);
    expect(m.fetch.mock.calls.map(call => call[1].headers.Authorization)).toEqual(["Bearer wa-token", "Bearer ads-token", "Bearer ads-token"]);
    expect(m.fetch.mock.calls.every(call => !/token/.test(call[0]))).toBe(true);
    m.fetch.mockReset(); m.fetch.mockImplementation(async () => denied());
    await expect(fetchMetaCatalogProducts("t1", "900001")).rejects.toThrow(/allow catalog access/);
  });

  it("does not call Meta when no product can be sent", async () => {
    m.products.mockResolvedValue([{ ...product, imageUrl: "http://localhost/a.jpg" }]);
    await expect(pushCatalogToMeta("t1", "c1", "900001")).rejects.toThrow(/photo/);
    expect(m.fetch).not.toHaveBeenCalled();
  });
});
