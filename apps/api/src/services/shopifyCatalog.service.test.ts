import { beforeEach, describe, expect, it, vi } from "vitest";
import { encryptToken } from "../lib/tokenCrypto";
import { shopifyBindingProof } from "../lib/shopifyDomain";
const mocks = vi.hoisted(() => ({
  resolve: vi.fn(), query: vi.fn(), transaction: vi.fn(), actor: vi.fn(), integration: vi.fn(), claim: vi.fn(),
  catalog: vi.fn(), catalogs: vi.fn(), catalogClaim: vi.fn(), secret: vi.fn(),
  findProduct: vi.fn(), createProduct: vi.fn(), updateProduct: vi.fn(), findLink: vi.fn(), createLink: vi.fn(), updateLink: vi.fn(), audit: vi.fn(), syncRun: vi.fn(),
}));
vi.mock("@nexaflow/db", async original => ({ ...await original<typeof import("@nexaflow/db")>(), prisma: {
  user: { findFirst: mocks.actor }, integration: { findFirst: mocks.integration, updateMany: mocks.claim },
  commerceCatalog: { findFirst: mocks.catalog, findMany: mocks.catalogs, updateMany: mocks.catalogClaim },
  secretVaultEntry: { findFirst: mocks.secret }, $transaction: mocks.transaction,
} }));
vi.mock("./integrationEvents.service", () => ({ resolveShopifyOAuth: mocks.resolve, shopifyAdminQuery: mocks.query }));
import { getShopifyCatalogImport, importShopifyCatalog, SHOPIFY_CATALOG_PAGE_SIZE, SHOPIFY_CATALOG_QUERY, shopifyCatalogPrice } from "./shopifyCatalog.service";

const actor = { tenantId: "tenant-a", userId: "owner-a" };
const integrationId = "clshopifyconnection00000001";
const catalogId = "clcatalog00000000000000001";
const domain = "fixture.myshopify.com";
const appSecret = "fixture-shopify-client-secret-at-least-32-chars";
const oauth = { domain, accessToken: "fixture-only-token", secretId: "secret-a" };
const variant = { id: "gid://shopify/ProductVariant/101", title: "Blue", sku: "SHARED-SKU", price: "123.45", inventoryQuantity: 4,
  inventoryPolicy: "DENY", availableForSale: true, updatedAt: "2026-11-27T00:00:00Z", media: { nodes: [] },
  product: { id: "gid://shopify/Product/99", title: "T-shirt", description: "Description", status: "ACTIVE", featuredMedia: { image: { url: "https://cdn.shopify.com/fixture.jpg" } } } };
const page = (nodes: unknown[] = [variant], options = {}) => ({ data: { shop: { currencyCode: "INR" },
  currentAppInstallation: { accessScopes: [{ handle: "read_products" }] }, productVariants: { nodes, pageInfo: { hasNextPage: false, endCursor: null } }, ...options } });
const response = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
let products: Array<Record<string, unknown>>;
let links: Array<Record<string, unknown>>;
const tx = {
  user: { findFirst: mocks.actor }, integration: { findFirst: mocks.integration, updateMany: mocks.claim },
  commerceCatalog: { updateMany: mocks.catalogClaim }, secretVaultEntry: { findFirst: mocks.secret },
  catalogProduct: { findFirst: mocks.findProduct, create: mocks.createProduct, updateMany: mocks.updateProduct },
  integrationObjectLink: { findFirst: mocks.findLink, create: mocks.createLink, updateMany: mocks.updateLink },
  integrationSyncRun: { create: mocks.syncRun }, auditLog: { create: mocks.audit },
};
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("SHOPIFY_CLIENT_SECRET", appSecret);
  products = []; links = [];
  mocks.actor.mockResolvedValue({ role: "BUSINESS_ADMIN", customRole: null });
  mocks.integration.mockResolvedValue({ id: integrationId, status: "CONNECTED", authMethod: "OAUTH", secretId: oauth.secretId, config: { shopifyGrantedScopes: ["read_products"] }, tokenExpiresAt: null });
  mocks.claim.mockResolvedValue({ count: 1 }); mocks.catalogClaim.mockResolvedValue({ count: 1 });
  mocks.catalog.mockResolvedValue({ id: catalogId }); mocks.catalogs.mockResolvedValue([{ id: catalogId, name: "Own catalog" }]);
  mocks.resolve.mockResolvedValue(oauth);
  mocks.secret.mockResolvedValue({ ciphertext: encryptToken(JSON.stringify({ ...oauth, shopDomain: domain, shopifyProof: shopifyBindingProof(appSecret, actor.tenantId, domain, oauth.accessToken) })) });
  mocks.query.mockImplementation(async () => response(page()));
  mocks.transaction.mockImplementation(async run => run(tx));
  mocks.findProduct.mockImplementation(async ({ where }) => products.find(row => Object.entries(where).every(([key, value]) => row[key] === value)) ?? null);
  mocks.findLink.mockImplementation(async ({ where }) => links.find(row => Object.entries(where).every(([key, value]) => row[key] === value)) ?? null);
  mocks.createProduct.mockImplementation(async ({ data }) => { const row = { id: `product-${products.length}`, ...data }; products.push(row); return row; });
  mocks.createLink.mockImplementation(async ({ data }) => { const row = { id: `link-${links.length}`, ...data }; links.push(row); return row; });
  mocks.updateProduct.mockImplementation(async ({ where, data }) => { Object.assign(products.find(row => row.id === where.id)!, data); return { count: 1 }; });
  mocks.updateLink.mockImplementation(async ({ where, data }) => { Object.assign(links.find(row => row.id === where.id)!, data); return { count: 1 }; });
});

describe("exact Shopify catalog money", () => {
  it("uses integer two-decimal money without rounding or accepting overflow", () => {
    expect(shopifyCatalogPrice("123.45", "INR")).toBe(12345);
    expect(shopifyCatalogPrice("1.2300", "USD")).toBe(123);
    for (const value of ["1.2301", "-1", "1e3", "21474836.48", "NaN"]) expect(() => shopifyCatalogPrice(value, "INR")).toThrow();
    for (const currency of ["JPY", "BHD", "ZZZ"]) expect(() => shopifyCatalogPrice("1", currency)).toThrow("two decimal places");
  });
});

describe("bounded explicit Shopify catalog import", () => {
  it("imports namespaced variants, preserves a matching manual SKU and is idempotent", async () => {
    products.push({ id: "manual", tenantId: actor.tenantId, catalogId, retailerId: "SHARED-SKU", title: "Keep this manual product" });
    expect(await importShopifyCatalog(actor, integrationId, { catalogId })).toMatchObject({ imported: 1, updated: 0, unchanged: 0, hasMore: false });
    expect(products[0].title).toBe("Keep this manual product");
    expect(products[1]).toMatchObject({ retailerId: `SHOPIFY:${integrationId.toUpperCase()}:101`, price: 12345, currency: "INR", availability: "IN_STOCK" });
    expect(await importShopifyCatalog(actor, integrationId, { catalogId })).toMatchObject({ imported: 0, unchanged: 1 });
    expect(mocks.createProduct).toHaveBeenCalledTimes(1);
    expect(mocks.query).toHaveBeenCalledWith(oauth, SHOPIFY_CATALOG_QUERY, { after: null }, expect.any(AbortSignal));
    expect(SHOPIFY_CATALOG_PAGE_SIZE).toBe(50);
  });

  it("updates only its mapped product and marks archived imports unavailable", async () => {
    await importShopifyCatalog(actor, integrationId, { catalogId });
    mocks.query.mockResolvedValueOnce(response(page([{ ...variant, price: "200.00", product: { ...variant.product, status: "ARCHIVED" } }])));
    expect(await importShopifyCatalog(actor, integrationId, { catalogId })).toMatchObject({ updated: 1 });
    expect(products[0]).toMatchObject({ price: 20000, availability: "OUT_OF_STOCK" });
    expect(mocks.updateProduct).toHaveBeenCalledWith(expect.objectContaining({ where: { id: products[0].id, tenantId: actor.tenantId, catalogId, retailerId: products[0].retailerId } }));
  });

  it("does not adopt an unowned namespace collision or overwrite Meta/manual rows", async () => {
    products.push({ id: "unmapped", tenantId: actor.tenantId, catalogId, retailerId: `SHOPIFY:${integrationId.toUpperCase()}:101`, title: "Do not replace" });
    expect(await importShopifyCatalog(actor, integrationId, { catalogId })).toMatchObject({ imported: 0, conflicts: 1 });
    expect(products[0].title).toBe("Do not replace");
    expect(mocks.createLink).not.toHaveBeenCalled(); expect(mocks.updateProduct).not.toHaveBeenCalled();
  });

  it("checks catalog ownership and current actor permissions before contacting Shopify", async () => {
    mocks.catalog.mockResolvedValueOnce(null);
    await expect(importShopifyCatalog(actor, integrationId, { catalogId })).rejects.toMatchObject({ statusCode: 404 });
    mocks.actor.mockResolvedValueOnce({ role: "AGENT", customRole: null });
    await expect(importShopifyCatalog(actor, integrationId, { catalogId })).rejects.toMatchObject({ statusCode: 403 });
    expect(mocks.resolve).not.toHaveBeenCalled(); expect(mocks.query).not.toHaveBeenCalled();
  });

  it("rechecks disconnect, revoked actor and rotated token state after provider reads", async () => {
    mocks.claim.mockResolvedValueOnce({ count: 0 });
    await expect(importShopifyCatalog(actor, integrationId, { catalogId })).rejects.toMatchObject({ statusCode: 409 });
    mocks.actor.mockResolvedValueOnce({ role: "BUSINESS_ADMIN", customRole: null }).mockResolvedValueOnce(null);
    await expect(importShopifyCatalog(actor, integrationId, { catalogId })).rejects.toMatchObject({ statusCode: 403 });
    mocks.secret.mockResolvedValueOnce({ ciphertext: encryptToken(JSON.stringify({ ...oauth, accessToken: "rotated", shopDomain: domain })) });
    await expect(importShopifyCatalog(actor, integrationId, { catalogId })).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.createProduct).not.toHaveBeenCalled();
  });

  it("binds continuation to the integration, tenant and chosen catalog before another provider request", async () => {
    mocks.query.mockResolvedValueOnce(response(page([variant], { productVariants: { nodes: [variant], pageInfo: { hasNextPage: true, endCursor: "shopify-page-1" } } })));
    const first = await importShopifyCatalog(actor, integrationId, { catalogId });
    expect(first.nextCursor).toBeTruthy();
    mocks.query.mockClear();
    await expect(importShopifyCatalog(actor, integrationId, { catalogId: "other-catalog", after: first.nextCursor! })).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.query).not.toHaveBeenCalled();
    mocks.query.mockResolvedValueOnce(response(page([{ ...variant, id: "gid://shopify/ProductVariant/102" }])));
    expect(await importShopifyCatalog(actor, integrationId, { catalogId, after: first.nextCursor! })).toMatchObject({ imported: 1, hasMore: false });
    expect(mocks.query).toHaveBeenLastCalledWith(oauth, SHOPIFY_CATALOG_QUERY, { after: "shopify-page-1" }, expect.any(AbortSignal));
  });

  it("uses actual availability, skips malformed money or fractional stock and never publishes", async () => {
    mocks.query.mockResolvedValueOnce(response(page([
      { ...variant, inventoryQuantity: 0, inventoryPolicy: "CONTINUE" },
      { ...variant, id: "gid://shopify/ProductVariant/102", price: "0.001" },
      { ...variant, id: "gid://shopify/ProductVariant/103", inventoryQuantity: 1.5 },
      { ...variant, id: "gid://shopify/ProductVariant/104", inventoryQuantity: null },
    ])));
    expect(await importShopifyCatalog(actor, integrationId, { catalogId })).toMatchObject({ imported: 2, skipped: 2 });
    expect(products[0].availability).toBe("PREORDER"); expect(products[1].availability).toBe("IN_STOCK");
    expect(SHOPIFY_CATALOG_QUERY).not.toMatch(/mutation|publish|webhookSubscription/);
  });

  it("rejects unsupported store currency, scope denial, throttling and provider errors without leaking raw messages", async () => {
    for (const [body, code] of [
      [page([], { shop: { currencyCode: "JPY" } }), 422],
      [page([], { currentAppInstallation: { accessScopes: [{ handle: "read_orders" }] } }), 403],
      [{ errors: [{ message: "sensitive provider detail", extensions: { code: "THROTTLED" } }] }, 429],
      [{ errors: [{ message: "sensitive provider detail" }] }, 502],
    ] as const) {
      mocks.query.mockResolvedValueOnce(response(body));
      await expect(importShopifyCatalog(actor, integrationId, { catalogId })).rejects.toMatchObject({ statusCode: code });
    }
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("treats config scope claims as informational and checks the live grant for readiness", async () => {
    mocks.query.mockResolvedValueOnce(response(page([], { currentAppInstallation: { accessScopes: [{ handle: "read_orders" }] } })));
    expect(await getShopifyCatalogImport(actor, integrationId)).toMatchObject({ canImport: false, reconnectRequired: true });
    const ready = await getShopifyCatalogImport(actor, integrationId);
    expect(ready).toMatchObject({ canImport: true, catalogs: [{ id: catalogId, name: "Own catalog" }] });
    expect(JSON.stringify(ready)).not.toContain(oauth.accessToken);
  });

  it("rejects oversized provider pages and repeated cursors without saving a partial import", async () => {
    mocks.query.mockResolvedValueOnce(new Response(" ".repeat(1_048_577)));
    await expect(importShopifyCatalog(actor, integrationId, { catalogId })).rejects.toMatchObject({ statusCode: 502 });
    mocks.query.mockResolvedValueOnce(response(page(Array.from({ length: 51 }, () => variant))));
    await expect(importShopifyCatalog(actor, integrationId, { catalogId })).rejects.toMatchObject({ statusCode: 502 });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
});
