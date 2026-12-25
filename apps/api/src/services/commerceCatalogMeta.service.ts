import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { decryptTokenIfNeeded } from "../lib/tokenCrypto";
import { META_GRAPH_BASE } from "../lib/metaGraph";
import { resolveSendIdentity } from "./wabaNumber.service";
import type { MetaCatalogProduct } from "./commerceCatalogSync";

// =====================================================================
// Meta catalog fetch boundary — the single creds-gated seam that pulls products
// from and sends them to a Meta product catalog via the Graph API. Uses the
// tenant's WhatsApp connection, then Meta Ads. Pure mapping lives in
// commerceCatalogSync; this only does auth + paginated HTTP.
// =====================================================================

const FIELDS = "retailer_id,name,description,price,currency,image_url,availability";
const MAX_PAGES = 20;

interface CommercePreferences {
  catalogVisible: boolean;
  cartEnabled: boolean;
}

async function commerceNumber(tenantId: string, numberId: string) {
  const identity = await resolveSendIdentity(tenantId, numberId);
  if (!identity) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Select a connected WhatsApp number.");
  return {
    headers: { Authorization: `Bearer ${identity.accessToken}` },
    url: `${META_GRAPH_BASE}/${encodeURIComponent(identity.phoneNumberId)}/whatsapp_commerce_settings`,
  };
}

async function readCommercePreferences(connection: Awaited<ReturnType<typeof commerceNumber>>): Promise<CommercePreferences> {
  const response = await fetch(connection.url, { headers: connection.headers, signal: AbortSignal.timeout(10_000), redirect: "error" });
  const body = await response.json().catch(() => null) as { data?: Array<{ is_catalog_visible?: boolean; is_cart_enabled?: boolean }> } | null;
  const settings = body?.data?.[0];
  if (!response.ok || typeof settings?.is_catalog_visible !== "boolean" || typeof settings.is_cart_enabled !== "boolean") {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 502, "Meta did not return the commerce settings. Check the selected number's connection.");
  }
  return { catalogVisible: settings.is_catalog_visible, cartEnabled: settings.is_cart_enabled };
}

export async function getMetaCommercePreferences(tenantId: string, numberId: string) {
  return readCommercePreferences(await commerceNumber(tenantId, numberId));
}

export async function updateMetaCommercePreferences(tenantId: string, numberId: string, values: CommercePreferences) {
  const connection = await commerceNumber(tenantId, numberId);
  const params = new URLSearchParams({ is_catalog_visible: String(values.catalogVisible), is_cart_enabled: String(values.cartEnabled) });
  const response = await fetch(`${connection.url}?${params}`, { method: "POST", headers: connection.headers, signal: AbortSignal.timeout(10_000), redirect: "error" });
  const body = await response.json().catch(() => null) as { success?: boolean } | null;
  if (!response.ok || body?.success !== true) throw new ApiError(ErrorCodes.BAD_REQUEST, 502, "Meta could not save the commerce settings.");
  return readCommercePreferences(connection);
}

interface GraphBody {
  data?: unknown;
  paging?: { next?: string; cursors?: { after?: string } };
  error?: { code?: number; message?: string };
  validation_status?: Array<{ retailer_id?: string; errors?: Array<{ message?: string }> }>;
}

/** Meta refused this token; another connection of the same workspace may still be allowed. */
class CatalogAccessDenied extends ApiError {
  constructor() {
    super(ErrorCodes.BAD_REQUEST, 409, "Meta did not allow access to this catalog. Connect WhatsApp or Meta Ads again, allow catalog access, and check the catalog belongs to the same business.");
  }
}

/** What Meta said, in words the business can act on. */
export function metaCatalogError(status: number, code?: number): ApiError {
  if (code === 190 || code === 10 || status === 401 || status === 403 || (code !== undefined && code >= 200 && code < 300)) return new CatalogAccessDenied();
  if (status === 429 || code === 4 || code === 17 || code === 80014) return new ApiError(ErrorCodes.TOO_MANY_REQUESTS, 429, "Meta is busy. Wait a few minutes, then try again.");
  if (code === 100) return new ApiError(ErrorCodes.BAD_REQUEST, 400, "Meta could not find this catalog or accept the request. Choose the catalog again.");
  return new ApiError(ErrorCodes.BAD_REQUEST, 502, "Meta could not complete the catalog request. Try again later.");
}

async function graphRequest(token: string, path: string, params: Record<string, string>, method: "GET" | "POST" = "GET"): Promise<GraphBody> {
  const query = new URLSearchParams(params);
  const response = await fetch(`${META_GRAPH_BASE}/${path}${method === "GET" ? `?${query}` : ""}`, {
    method, headers: { Authorization: `Bearer ${token}` }, ...(method === "POST" ? { body: query } : {}),
    signal: AbortSignal.timeout(method === "POST" ? 30_000 : 20_000), redirect: "error",
  }).catch(() => { throw new ApiError(ErrorCodes.BAD_REQUEST, 502, "Meta could not be reached. Try again later."); });
  const body = await response.json().catch(() => null) as GraphBody | null;
  if (!response.ok || !body || body.error) throw metaCatalogError(response.status, body?.error?.code);
  return body;
}

async function workspaceNumbers(tenantId: string) {
  const [tenant, numbers] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true, wabaId: true } }),
    prisma.wabaNumber.findMany({
      where: { tenantId, status: "ACTIVE" }, orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }], take: 20,
      select: { id: true, wabaId: true, isPrimary: true, displayPhoneNumber: true },
    }),
  ]);
  const connections: Array<{ wabaId: string | null; token: string; phone: string | null }> = [];
  for (const number of numbers) {
    const identity = await resolveSendIdentity(tenantId, number.id).catch(() => null);
    if (identity) connections.push({ wabaId: number.wabaId ?? (number.isPrimary ? tenant?.wabaId ?? null : null), token: identity.accessToken, phone: number.displayPhoneNumber });
  }
  return { name: tenant?.name ?? "", connections };
}

/** Runs with each Meta connection of the workspace until one is allowed. */
async function withCatalogToken<T>(tenantId: string, tokens: string[], run: (token: string) => Promise<T>): Promise<T> {
  const ads = await prisma.metaAdsConnection.findUnique({ where: { tenantId }, select: { accessToken: true } });
  const adsToken = ads ? decryptTokenIfNeeded(ads.accessToken) : null;
  const candidates = [...new Set([...tokens, ...(adsToken ? [adsToken] : [])])];
  if (!candidates.length) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Connect your WhatsApp number or Meta Ads first.");
  for (const [index, token] of candidates.entries()) {
    try { return await run(token); }
    catch (error) { if (!(error instanceof CatalogAccessDenied) || index === candidates.length - 1) throw error; }
  }
  throw new CatalogAccessDenied();
}

/** The Meta catalogs already linked to the workspace's WhatsApp accounts, so nobody has to copy an ID. */
export async function listLinkedMetaCatalogs(tenantId: string): Promise<Array<{ id: string; name: string }>> {
  const { connections } = await workspaceNumbers(tenantId);
  const accounts = new Map(connections.filter(row => row.wabaId && /^\d{5,30}$/.test(row.wabaId)).map(row => [row.wabaId!, row.token]));
  if (!accounts.size) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Connect your WhatsApp number first.");
  const found = new Map<string, string>();
  for (const [wabaId, token] of accounts) {
    const body = await graphRequest(token, `${wabaId}/product_catalogs`, { fields: "id,name", limit: "50" });
    for (const row of Array.isArray(body.data) ? body.data as Array<{ id?: unknown; name?: unknown }> : []) {
      if (typeof row?.id === "string" && /^\d{5,30}$/.test(row.id)) found.set(row.id, typeof row.name === "string" && row.name.trim() ? row.name.trim().slice(0, 120) : row.id);
    }
  }
  return [...found].map(([id, name]) => ({ id, name }));
}

async function readProducts(token: string, metaCatalogId: string, fields: string): Promise<MetaCatalogProduct[]> {
  const out: MetaCatalogProduct[] = [];
  let after: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const body = await graphRequest(token, `${encodeURIComponent(metaCatalogId)}/products`, { fields, limit: "100", ...(after ? { after } : {}) });
    if (Array.isArray(body.data)) out.push(...body.data as MetaCatalogProduct[]);
    const next = body.paging?.next ? body.paging.cursors?.after : undefined;
    if (!next || next === after) return out;
    after = next;
  }
  throw new ApiError(ErrorCodes.BAD_REQUEST, 413, `This catalog has more than ${MAX_PAGES * 100} products. Manage it in Commerce Manager.`);
}

/** Fetch all products of a Meta catalog. */
export async function fetchMetaCatalogProducts(tenantId: string, metaCatalogId: string): Promise<MetaCatalogProduct[]> {
  const { connections } = await workspaceNumbers(tenantId);
  return withCatalogToken(tenantId, connections.map(row => row.token), token => readProducts(token, metaCatalogId, FIELDS));
}

export interface MetaPushResult { sent: number; missingPhoto: number; rejected: Array<{ sku: string; reason: string }> }

/**
 * Sends the catalog's products to Meta so they can be shared in WhatsApp
 * (ADR-152). Meta checks the items after accepting them. Products that already
 * exist there keep their own web link and brand.
 */
export async function pushCatalogToMeta(tenantId: string, catalogId: string, metaCatalogId: string): Promise<MetaPushResult> {
  const products = await prisma.catalogProduct.findMany({ where: { tenantId, catalogId }, orderBy: { createdAt: "asc" }, take: MAX_PAGES * 100 });
  if (!products.length) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Add a product first.");
  const { name, connections } = await workspaceNumbers(tenantId);
  const phone = connections.map(row => row.phone?.replace(/\D/g, "")).find(Boolean);
  const ready = products.filter(product => /^https:\/\//i.test(product.imageUrl ?? ""));
  const missingPhoto = products.length - ready.length;
  if (!ready.length) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Meta needs a photo for every product. Add photos, then send again.");
  if (!phone) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Connect your WhatsApp number first.");

  return withCatalogToken(tenantId, connections.map(row => row.token), async token => {
    const existing = new Set((await readProducts(token, metaCatalogId, "retailer_id")).map(row => row.retailer_id));
    const requests = ready.map(product => ({ method: "UPDATE", data: {
      id: product.retailerId,
      title: product.title.slice(0, 200),
      description: (product.description?.trim() || product.title).slice(0, 5000),
      availability: product.availability === "OUT_OF_STOCK" ? "out of stock" : product.availability === "PREORDER" ? "available for order" : "in stock",
      price: `${Math.floor(product.price / 100)}.${String(product.price % 100).padStart(2, "0")} ${product.currency.toUpperCase()}`,
      image: [{ url: product.imageUrl }],
      // Meta requires a page for a new item. A chat with this product filled in works without a website.
      ...(existing.has(product.retailerId) ? {} : {
        condition: "new", brand: name.trim().slice(0, 100) || "Store",
        link: `https://wa.me/${phone}?text=${encodeURIComponent(`Hi, I am interested in ${product.title.slice(0, 200)}`)}`,
      }),
    } }));
    const rejected: MetaPushResult["rejected"] = [];
    for (let start = 0; start < requests.length; start += 500) {
      const body = await graphRequest(token, `${encodeURIComponent(metaCatalogId)}/items_batch`, {
        item_type: "PRODUCT_ITEM", allow_upsert: "true", requests: JSON.stringify(requests.slice(start, start + 500)),
      }, "POST");
      for (const row of body.validation_status ?? []) {
        if (row.retailer_id && row.errors?.length) rejected.push({ sku: row.retailer_id, reason: String(row.errors[0]?.message ?? "Not accepted by Meta").slice(0, 200) });
      }
    }
    return { sent: requests.length - rejected.length, missingPhoto, rejected };
  });
}
