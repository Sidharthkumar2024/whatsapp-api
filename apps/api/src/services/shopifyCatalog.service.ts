import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { Prisma, prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, Permissions, RolePermissions, type UserRole } from "@nexaflow/shared";
import { z } from "zod";
import { decryptToken } from "../lib/tokenCrypto";
import { verifiedShopifyDomain } from "../lib/shopifyDomain";
import { resolveShopifyOAuth, shopifyAdminQuery } from "./integrationEvents.service";

export const SHOPIFY_CATALOG_PAGE_SIZE = 50;
const responseLimit = 1_048_576;
const cursorLifetimeMs = 30 * 60_000;
const maxInteger = 2_147_483_647;

// Validated against Shopify Admin GraphQL 2026-10. Only product reads; no publish or mutation.
export const SHOPIFY_CATALOG_QUERY = `query NexaFlowShopifyCatalog($after: String) {
  shop { currencyCode }
  currentAppInstallation { accessScopes { handle } }
  productVariants(first: 50, after: $after, sortKey: ID) {
    nodes {
      id title sku price inventoryQuantity inventoryPolicy updatedAt availableForSale
      media(first: 1) { nodes { ... on MediaImage { image { url } } } }
      product { id title description status featuredMedia { ... on MediaImage { image { url } } } }
    }
    pageInfo { hasNextPage endCursor }
  }
}`;

export const SHOPIFY_CATALOG_ACCESS_QUERY = `query NexaFlowShopifyCatalogAccess {
  shop { currencyCode }
  currentAppInstallation { accessScopes { handle } }
}`;

const image = z.object({ image: z.object({ url: z.string().max(2048) }).nullable().optional() });
const variantSchema = z.object({
  id: z.string().regex(/^gid:\/\/shopify\/ProductVariant\/[1-9]\d{0,29}$/),
  title: z.string().max(10_000), sku: z.string().max(10_000).nullable(), price: z.string().max(80),
  inventoryQuantity: z.number().int().min(-maxInteger - 1).max(maxInteger).nullable(),
  inventoryPolicy: z.enum(["DENY", "CONTINUE"]), availableForSale: z.boolean(),
  updatedAt: z.string().datetime({ offset: true }),
  media: z.object({ nodes: z.array(image).max(1) }),
  product: z.object({
    id: z.string().regex(/^gid:\/\/shopify\/Product\/[1-9]\d{0,29}$/),
    title: z.string().min(1).max(10_000), description: z.string().max(responseLimit),
    status: z.enum(["ACTIVE", "DRAFT", "ARCHIVED"]), featuredMedia: image.nullable(),
  }),
});
const envelope = z.object({
  errors: z.array(z.object({ extensions: z.object({ code: z.string().optional() }).optional() })).max(50).optional(),
  data: z.object({
    shop: z.object({ currencyCode: z.string().regex(/^[A-Z]{3}$/) }),
    currentAppInstallation: z.object({ accessScopes: z.array(z.object({ handle: z.string().max(100) })).max(500) }).nullable(),
    productVariants: z.object({ nodes: z.array(z.unknown()).max(SHOPIFY_CATALOG_PAGE_SIZE), pageInfo: z.object({
      hasNextPage: z.boolean(), endCursor: z.string().min(1).max(2048).nullable(),
    }) }).optional(),
  }).optional(),
});
const cursorSchema = z.object({
  v: z.literal(1), tenant: z.string(), integration: z.string(), catalog: z.string(),
  account: z.string(), after: z.string().min(1).max(2048), expires: z.number().int(),
}).strict();

export type ShopifyCatalogActor = { tenantId: string; userId: string; ipAddress?: string; userAgent?: string };
type OAuth = NonNullable<Awaited<ReturnType<typeof resolveShopifyOAuth>>>;
type Db = Pick<Prisma.TransactionClient, "user" | "integration" | "commerceCatalog" | "secretVaultEntry">;
const providerFailure = () => new ApiError(ErrorCodes.BAD_REQUEST, 502, "Shopify products could not be read. Try again later.");
const reconnect = () => new ApiError(ErrorCodes.FORBIDDEN, 403, "Reconnect Shopify with product read access before importing a catalog.");
const changedAccount = () => new ApiError(ErrorCodes.CONFLICT, 409, "The Shopify connection or account changed. Refresh the connection before importing.");
const appSecret = () => process.env.SHOPIFY_CLIENT_SECRET?.trim() ?? "";
const integrationWhere = (tenantId: string, integrationId: string) => ({
  id: integrationId, tenantId, provider: "SHOPIFY" as const, status: "CONNECTED" as const,
  authMethod: "OAUTH", tenant: { status: "ACTIVE" as const },
});

async function assertActor(db: Pick<Db, "user">, actor: ShopifyCatalogActor) {
  const user = await db.user.findFirst({
    where: { id: actor.userId, tenantId: actor.tenantId, status: "ACTIVE", tenant: { status: "ACTIVE" } },
    select: { role: true, customRole: { select: { tenantId: true, permissions: true } } },
  });
  const required = [Permissions.COMMERCE_MANAGE, Permissions.INTEGRATION_MANAGE];
  if (!user || required.some(permission => !RolePermissions[user.role as UserRole]?.includes(permission) ||
      user.customRole && (user.customRole.tenantId !== actor.tenantId || !user.customRole.permissions.includes(permission)))) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Current integration and commerce permissions are required.");
  }
}

async function assertCurrentConnection(db: Db, actor: ShopifyCatalogActor, integrationId: string, oauth: OAuth) {
  const integration = await db.integration.findFirst({
    where: { ...integrationWhere(actor.tenantId, integrationId), secretId: oauth.secretId }, select: { id: true },
  });
  const secret = integration && await db.secretVaultEntry.findFirst({
    where: { id: oauth.secretId, tenantId: actor.tenantId, status: "ACTIVE" }, select: { ciphertext: true },
  });
  if (!secret) throw changedAccount();
  try {
    const raw = decryptToken(secret.ciphertext);
    if (verifiedShopifyDomain(appSecret(), actor.tenantId, raw) !== oauth.domain || JSON.parse(raw).accessToken !== oauth.accessToken) throw changedAccount();
  } catch { throw changedAccount(); }
}

function accountKey(oauth: OAuth) { return createHash("sha256").update(`${oauth.domain}:${oauth.secretId}`).digest("hex"); }
function continuation(actor: ShopifyCatalogActor, integrationId: string, catalogId: string, oauth: OAuth, after: string) {
  const payload = Buffer.from(JSON.stringify({ v: 1, tenant: actor.tenantId, integration: integrationId, catalog: catalogId,
    account: accountKey(oauth), after, expires: Date.now() + cursorLifetimeMs })).toString("base64url");
  return `${payload}.${createHmac("sha256", appSecret()).update(payload).digest("base64url")}`;
}
function decodeContinuation(token: string | undefined, actor: ShopifyCatalogActor, integrationId: string, catalogId: string, oauth: OAuth) {
  if (!token) return null;
  const invalid = () => new ApiError(ErrorCodes.BAD_REQUEST, 400, "This catalog continuation is invalid or expired. Start the import again.");
  if (token.length > 4096 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(token)) throw invalid();
  const [payload, signature] = token.split(".");
  const expected = createHmac("sha256", appSecret()).update(payload).digest();
  const supplied = Buffer.from(signature, "base64url");
  if (supplied.length !== expected.length || !timingSafeEqual(expected, supplied)) throw invalid();
  try {
    const cursor = cursorSchema.parse(JSON.parse(Buffer.from(payload, "base64url").toString("utf8")));
    if (cursor.tenant !== actor.tenantId || cursor.integration !== integrationId || cursor.catalog !== catalogId ||
        cursor.account !== accountKey(oauth) || cursor.expires <= Date.now()) throw invalid();
    return cursor.after;
  } catch { throw invalid(); }
}

/** Catalog/order money currently uses two-decimal minor units. Other exponents fail closed. */
export function shopifyCatalogPrice(value: string, currency: string): number {
  const currencies = (Intl as typeof Intl & { supportedValuesOf(key: "currency"): string[] }).supportedValuesOf("currency");
  if (!currencies.includes(currency) || new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits !== 2) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 422, "Catalog import currently supports store currencies with two decimal places. No products were imported.");
  }
  if (!/^\d{1,10}(?:\.\d{1,12})?$/.test(value)) throw new Error("Invalid product price");
  const [whole, fraction = ""] = value.split(".");
  if (/[1-9]/.test(fraction.slice(2))) throw new Error("Invalid product precision");
  const minor = BigInt(whole) * 100n + BigInt(fraction.slice(0, 2).padEnd(2, "0"));
  if (minor > BigInt(maxInteger)) throw new Error("Product price exceeds catalog limit");
  return Number(minor);
}

function imageUrl(value: string | undefined) {
  try {
    const url = new URL(value ?? "");
    return url.protocol === "https:" && !url.username && !url.password &&
      (url.hostname === "cdn.shopify.com" || url.hostname.endsWith(".shopify.com")) ? url.href : null;
  } catch { return null; }
}

async function responseData(response: Response) {
  if (response.status === 401 || response.status === 403) throw reconnect();
  if (response.status === 429) throw new ApiError(ErrorCodes.TOO_MANY_REQUESTS, 429, "Shopify is busy. Wait before importing the next batch.");
  if (!response.ok || !response.body) throw providerFailure();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > responseLimit) { await reader.cancel(); throw providerFailure(); }
      chunks.push(value);
    }
    const parsed = envelope.safeParse(JSON.parse(Buffer.concat(chunks).toString("utf8")));
    if (!parsed.success) throw providerFailure();
    if (parsed.data.errors?.length) {
      if (parsed.data.errors.some(error => error.extensions?.code === "ACCESS_DENIED")) throw reconnect();
      if (parsed.data.errors.some(error => error.extensions?.code === "THROTTLED")) throw new ApiError(ErrorCodes.TOO_MANY_REQUESTS, 429, "Shopify is busy. Wait before importing the next batch.");
      throw providerFailure();
    }
    const data = parsed.data.data;
    if (!data) throw providerFailure();
    if (!data.currentAppInstallation?.accessScopes.some(scope => scope.handle === "read_products")) throw reconnect();
    return data;
  } catch (error) { if (error instanceof ApiError) throw error; throw providerFailure(); }
}

export async function getShopifyCatalogImport(actor: ShopifyCatalogActor, integrationId: string) {
  await assertActor(prisma, actor);
  const integration = await prisma.integration.findFirst({
    where: { id: integrationId, tenantId: actor.tenantId, provider: "SHOPIFY", tenant: { status: "ACTIVE" } },
    select: { status: true, authMethod: true, config: true, secretId: true, tokenExpiresAt: true },
  });
  if (!integration) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Shopify connection not found.");
  const catalogs = await prisma.commerceCatalog.findMany({ where: { tenantId: actor.tenantId }, select: { id: true, name: true }, orderBy: { name: "asc" }, take: 100 });
  let shopDomain: string | null = null;
  let reconnectRequired = integration.status !== "CONNECTED" || integration.authMethod !== "OAUTH";
  let providerReady = false;
  const reasons: string[] = [];
  if (!reconnectRequired) {
    try {
      const oauth = await resolveShopifyOAuth({ tenantId: actor.tenantId, integrationId }, AbortSignal.timeout(15_000));
      if (!oauth) throw reconnect();
      shopDomain = oauth.domain;
      const access = await responseData(await shopifyAdminQuery(oauth, SHOPIFY_CATALOG_ACCESS_QUERY, {}, AbortSignal.timeout(10_000)));
      shopifyCatalogPrice("0", access.shop.currencyCode);
      await assertCurrentConnection(prisma, actor, integrationId, oauth);
      providerReady = true;
    } catch (error) {
      reconnectRequired = error instanceof ApiError && error.statusCode === 403;
      reasons.push(error instanceof ApiError ? error.message : "Shopify readiness could not be checked. Try again later.");
    }
  } else reasons.push("Reconnect Shopify to verify your store and grant product read access.");
  if (!catalogs.length) reasons.push("Create a catalog in Commerce before importing Shopify products.");
  return { canImport: providerReady && catalogs.length > 0, reconnectRequired, reasons, catalogs, shopDomain, limits: { variantsPerPage: SHOPIFY_CATALOG_PAGE_SIZE } };
}

export async function importShopifyCatalog(actor: ShopifyCatalogActor, integrationId: string, input: { catalogId: string; after?: string }) {
  await assertActor(prisma, actor);
  const catalog = await prisma.commerceCatalog.findFirst({ where: { id: input.catalogId, tenantId: actor.tenantId }, select: { id: true } });
  if (!catalog) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Catalog not found.");
  let oauth: OAuth | null;
  try { oauth = await resolveShopifyOAuth({ tenantId: actor.tenantId, integrationId }, AbortSignal.timeout(15_000)); }
  catch { throw reconnect(); }
  if (!oauth) throw reconnect();
  const after = decodeContinuation(input.after, actor, integrationId, input.catalogId, oauth);
  let data: Awaited<ReturnType<typeof responseData>>;
  try { data = await responseData(await shopifyAdminQuery(oauth, SHOPIFY_CATALOG_QUERY, { after }, AbortSignal.timeout(20_000))); }
  catch (error) { if (error instanceof ApiError) throw error; throw providerFailure(); }
  // Validate currency before any write, even when the response contains no variants.
  shopifyCatalogPrice("0", data.shop.currencyCode);
  const page = data.productVariants;
  if (!page) throw providerFailure();
  if (page.pageInfo.hasNextPage && (!page.pageInfo.endCursor || page.pageInfo.endCursor === after)) throw providerFailure();
  const connection = oauth;
  const persist = () => prisma.$transaction(async tx => {
    await assertActor(tx, actor);
    const claimed = await tx.integration.updateMany({ where: { ...integrationWhere(actor.tenantId, integrationId), secretId: connection.secretId }, data: { lastSyncedAt: new Date() } });
    if (!claimed.count) throw changedAccount();
    await assertCurrentConnection(tx, actor, integrationId, connection);
    const currentCatalog = await tx.commerceCatalog.updateMany({ where: { id: input.catalogId, tenantId: actor.tenantId }, data: { updatedAt: new Date() } });
    if (!currentCatalog.count) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Catalog not found.");
    const summary = { imported: 0, updated: 0, unchanged: 0, skipped: 0, conflicts: 0 };
    const objectType = `shopify_catalog_variant:${input.catalogId}`;
    for (const raw of page.nodes) {
      const parsed = variantSchema.safeParse(raw);
      if (!parsed.success) { summary.skipped += 1; continue; }
      const variant = parsed.data;
      const retailerId = `SHOPIFY:${integrationId.toUpperCase()}:${variant.id.split("/").at(-1)}`;
      const link = await tx.integrationObjectLink.findFirst({ where: { tenantId: actor.tenantId, integrationId, objectType, remoteId: variant.id } });
      const existing = await tx.catalogProduct.findFirst({ where: { tenantId: actor.tenantId, catalogId: input.catalogId, retailerId } });
      if (link && (!existing || existing.id !== link.localId)) { summary.conflicts += 1; continue; }
      if (existing && !link) { summary.conflicts += 1; continue; }
      if (!existing && variant.product.status !== "ACTIVE") { summary.skipped += 1; continue; }
      let price: number;
      try { price = shopifyCatalogPrice(variant.price, data.shop.currencyCode); } catch { summary.skipped += 1; continue; }
      const values = {
        title: (variant.title === "Default Title" ? variant.product.title : `${variant.product.title} · ${variant.title}`).trim().slice(0, 200),
        description: variant.product.description.trim().slice(0, 2000) || null, price, currency: data.shop.currencyCode,
        imageUrl: imageUrl(variant.media.nodes[0]?.image?.url ?? variant.product.featuredMedia?.image?.url),
        availability: variant.product.status !== "ACTIVE" || !variant.availableForSale ? "OUT_OF_STOCK" as const
          : variant.inventoryQuantity !== null && variant.inventoryQuantity <= 0 && variant.inventoryPolicy === "CONTINUE" ? "PREORDER" as const : "IN_STOCK" as const,
      };
      const contentHash = createHash("sha256").update(JSON.stringify({ ...values, sku: variant.sku, quantity: variant.inventoryQuantity, updatedAt: variant.updatedAt })).digest("hex");
      if (existing && link?.contentHash === contentHash && Object.entries(values).every(([field, value]) => existing[field as keyof typeof values] === value)) { summary.unchanged += 1; continue; }
      let localId: string;
      if (existing) {
        await tx.catalogProduct.updateMany({ where: { id: existing.id, tenantId: actor.tenantId, catalogId: input.catalogId, retailerId }, data: values });
        localId = existing.id; summary.updated += 1;
      } else {
        const product = await tx.catalogProduct.create({ data: { tenantId: actor.tenantId, catalogId: input.catalogId, retailerId, ...values }, select: { id: true } });
        localId = product.id; summary.imported += 1;
      }
      const mapping = { localId, remoteUpdatedAt: new Date(variant.updatedAt), contentHash,
        metadata: { source: "SHOPIFY", catalogId: input.catalogId, shopDomain: connection.domain, productId: variant.product.id, variantId: variant.id,
          sku: variant.sku, inventoryQuantity: variant.inventoryQuantity } };
      if (link) await tx.integrationObjectLink.updateMany({ where: { id: link.id, tenantId: actor.tenantId, integrationId, objectType }, data: mapping });
      else await tx.integrationObjectLink.create({ data: { tenantId: actor.tenantId, integrationId, objectType, remoteId: variant.id, ...mapping } });
    }
    await tx.integrationSyncRun.create({ data: { tenantId: actor.tenantId, integrationId, direction: "IMPORT_CATALOG",
      status: summary.skipped || summary.conflicts ? "PARTIAL" : "SUCCEEDED", completedAt: new Date(), summary: { catalogId: input.catalogId, ...summary } } });
    await tx.auditLog.create({ data: { tenantId: actor.tenantId, userId: actor.userId, ipAddress: actor.ipAddress, userAgent: actor.userAgent,
      action: "UPDATE", resource: "ShopifyCatalogImport", resourceId: input.catalogId, newValues: JSON.stringify(summary) } });
    return summary;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 15_000 });
  for (let attempt = 0; ; attempt += 1) {
    try {
      const summary = await persist();
      return { ...summary, hasMore: page.pageInfo.hasNextPage,
        nextCursor: page.pageInfo.hasNextPage ? continuation(actor, integrationId, input.catalogId, connection, page.pageInfo.endCursor!) : null };
    } catch (error) {
      if (attempt >= 2 || !(error instanceof Prisma.PrismaClientKnownRequestError) || !["P2034", "P2002"].includes(error.code)) throw error;
    }
  }
}
