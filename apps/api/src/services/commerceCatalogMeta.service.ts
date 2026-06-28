import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { decryptTokenIfNeeded } from "../lib/tokenCrypto";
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
    const res = await fetch(url);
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
