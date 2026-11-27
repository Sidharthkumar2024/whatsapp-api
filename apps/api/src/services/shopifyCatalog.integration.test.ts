import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@nexaflow/db";
import { encryptToken } from "../lib/tokenCrypto";
import { shopifyBindingProof } from "../lib/shopifyDomain";
const provider = vi.hoisted(() => ({ resolve: vi.fn(), query: vi.fn() }));
vi.mock("./integrationEvents.service", () => ({ resolveShopifyOAuth: provider.resolve, shopifyAdminQuery: provider.query }));
import { importShopifyCatalog } from "./shopifyCatalog.service";

const prefix = `shopify-catalog-fixture-${randomUUID()}`;
const appSecret = "fixture-shopify-catalog-secret-at-least-32-characters";
const domain = "catalog-fixture.myshopify.com";
const accessToken = "fixture-only-oauth-token";
let tenantId = ""; let userId = ""; let integrationId = ""; let catalogId = ""; let secretId = ""; let ciphertext = "";
const variant = (id: string) => ({ id: `gid://shopify/ProductVariant/${id}`, title: "Blue", sku: "SHARED-SKU", price: "123.45", inventoryQuantity: 4,
  inventoryPolicy: "DENY", availableForSale: true, updatedAt: "2026-11-27T00:00:00Z", media: { nodes: [] },
  product: { id: "gid://shopify/Product/99", title: "T-shirt", description: "Description", status: "ACTIVE", featuredMedia: null } });
const response = () => new Response(JSON.stringify({ data: { shop: { currencyCode: "INR" }, currentAppInstallation: { accessScopes: [{ handle: "read_products" }] },
  productVariants: { nodes: [variant("101"), variant("102")], pageInfo: { hasNextPage: false, endCursor: null } } } }));

describe.skipIf(process.env.NEXAFLOW_SHOPIFY_CATALOG_DB_TEST !== "1")("Shopify catalog import on isolated PostgreSQL", () => {
  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (url.hostname !== "127.0.0.1" || !/^\/nexaflow_commerce_shopify_[a-z\d_]+$/.test(url.pathname)) throw new Error("An isolated local Shopify catalog database is required");
    vi.stubEnv("SHOPIFY_CLIENT_SECRET", appSecret);
    const tenant = await prisma.tenant.create({ data: { name: prefix, type: "BUSINESS", status: "ACTIVE" } }); tenantId = tenant.id;
    const user = await prisma.user.create({ data: { tenantId, name: "Fixture owner", email: `${prefix}@example.test`, password: "not-a-login-hash", role: "BUSINESS_ADMIN", status: "ACTIVE" } }); userId = user.id;
    ciphertext = encryptToken(JSON.stringify({ accessToken, shopDomain: domain, shopifyProof: shopifyBindingProof(appSecret, tenantId, domain, accessToken) }));
    const secret = await prisma.secretVaultEntry.create({ data: { tenantId, scope: "CUSTOMER", provider: "CUSTOM", label: prefix, ciphertext, last4: "oken", createdByUserId: userId } }); secretId = secret.id;
    const integration = await prisma.integration.create({ data: { tenantId, provider: "SHOPIFY", label: prefix, authMethod: "OAUTH", status: "CONNECTED", secretId, externalAccountLabel: domain } }); integrationId = integration.id;
    const catalog = await prisma.commerceCatalog.create({ data: { tenantId, name: prefix, metaCatalogId: "existing-meta-catalog", status: "CONNECTED" } }); catalogId = catalog.id;
  });
  beforeEach(async () => {
    vi.clearAllMocks();
    await prisma.user.update({ where: { id: userId }, data: { status: "ACTIVE" } });
    await prisma.integration.update({ where: { id: integrationId }, data: { status: "CONNECTED", secretId } });
    await prisma.secretVaultEntry.update({ where: { id: secretId }, data: { ciphertext } });
    provider.resolve.mockResolvedValue({ domain, accessToken, secretId }); provider.query.mockImplementation(async () => response());
  });
  afterEach(async () => {
    await prisma.catalogProduct.deleteMany({ where: { tenantId } });
    await prisma.integrationObjectLink.deleteMany({ where: { tenantId } });
  });
  afterAll(async () => {
    if (tenantId) {
      await prisma.commerceCatalog.deleteMany({ where: { tenantId } });
      await prisma.tenant.deleteMany({ where: { id: tenantId, name: prefix } });
    }
    vi.unstubAllEnvs(); await prisma.$disconnect();
  });

  it("serializes repeated imports, preserves manual/Meta products and never adopts a matching foreign namespace", async () => {
    await prisma.catalogProduct.createMany({ data: [
      { tenantId, catalogId, retailerId: "SHARED-SKU", title: "Keep manual SKU", price: 1 },
      { tenantId, catalogId, retailerId: `SHOPIFY:${integrationId.toUpperCase()}:102`, title: "Keep Meta/manual namespace", price: 2 },
    ] });
    const results = await Promise.all([importShopifyCatalog({ tenantId, userId }, integrationId, { catalogId }), importShopifyCatalog({ tenantId, userId }, integrationId, { catalogId })]);
    expect(results.reduce((sum, row) => sum + row.imported, 0)).toBe(1);
    expect(results.reduce((sum, row) => sum + row.unchanged, 0)).toBe(1);
    expect(results.every(row => row.conflicts === 1)).toBe(true);
    const products = await prisma.catalogProduct.findMany({ where: { tenantId, catalogId } });
    expect(products).toHaveLength(3);
    expect(products.find(row => row.retailerId === "SHARED-SKU")).toMatchObject({ title: "Keep manual SKU", price: 1 });
    expect(products.find(row => row.retailerId.endsWith(":102"))).toMatchObject({ title: "Keep Meta/manual namespace", price: 2 });
    expect(await prisma.integrationObjectLink.count({ where: { tenantId, integrationId, remoteId: "gid://shopify/ProductVariant/101" } })).toBe(1);
    expect(await prisma.commerceCatalog.findUniqueOrThrow({ where: { id: catalogId } })).toMatchObject({ metaCatalogId: "existing-meta-catalog", status: "CONNECTED" });
    expect(await prisma.auditLog.count({ where: { tenantId, resource: "ShopifyCatalogImport" } })).toBe(2);
  });

  it.each(["disconnected", "rotated", "suspended"])("does not save provider results after the account becomes %s", async mode => {
    provider.query.mockImplementation(async () => {
      if (mode === "disconnected") await prisma.integration.update({ where: { id: integrationId }, data: { status: "DISABLED" } });
      if (mode === "rotated") await prisma.secretVaultEntry.update({ where: { id: secretId }, data: { ciphertext: encryptToken("invalid rotated fixture") } });
      if (mode === "suspended") await prisma.user.update({ where: { id: userId }, data: { status: "SUSPENDED" } });
      return response();
    });
    await expect(importShopifyCatalog({ tenantId, userId }, integrationId, { catalogId })).rejects.toMatchObject({ statusCode: mode === "suspended" ? 403 : 409 });
    expect(await prisma.catalogProduct.count({ where: { tenantId, catalogId } })).toBe(0);
    expect(await prisma.integrationObjectLink.count({ where: { tenantId, integrationId } })).toBe(0);
  });
});
