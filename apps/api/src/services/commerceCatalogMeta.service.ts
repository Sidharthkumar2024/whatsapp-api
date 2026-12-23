import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { decryptTokenIfNeeded } from "../lib/tokenCrypto";
import { META_GRAPH_BASE } from "../lib/metaGraph";
import { resolveSendIdentity } from "./wabaNumber.service";
import type { MetaCatalogProduct } from "./commerceCatalogSync";

// =====================================================================
// Meta catalog fetch boundary — the single creds-gated seam that pulls products
// from a Meta product catalog via the Graph API. Reuses the tenant's existing
// Meta connection token (same source as Meta Ads). Pure mapping lives in
// commerceCatalogSync; this only does auth + paginated HTTP.
// =====================================================================

const GRAPH = "https://graph.facebook.com/v19.0";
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

interface GraphPage {
  data?: MetaCatalogProduct[];
  paging?: { next?: string };
  error?: { message?: string };
}

/** Fetch all products for a Meta catalog (paginated). Throws if no Meta token. */
export async function fetchMetaCatalogProducts(
  tenantId: string,
  metaCatalogId: string,
): Promise<MetaCatalogProduct[]> {
  const conn = await prisma.metaAdsConnection.findUnique({ where: { tenantId } });
  const token = conn ? decryptTokenIfNeeded(conn.accessToken) : null;
  if (!token) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "No Meta connection. Connect a Meta account (Ads) to sync the catalog.",
    );
  }

  const out: MetaCatalogProduct[] = [];
  let url: string | null =
    `${GRAPH}/${encodeURIComponent(metaCatalogId)}/products` +
    `?fields=${FIELDS}&limit=100&access_token=${encodeURIComponent(token)}`;

  for (let page = 0; page < MAX_PAGES && url; page++) {
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    const body = (await res.json().catch(() => ({}))) as GraphPage;
    if (!res.ok || body.error) {
      throw new ApiError(
        ErrorCodes.INTERNAL_SERVER_ERROR,
        502,
        `Meta catalog fetch failed: ${body.error?.message ?? `HTTP ${res.status}`}`,
      );
    }
    if (Array.isArray(body.data)) out.push(...body.data);
    url = body.paging?.next ?? null;
  }
  return out;
}
