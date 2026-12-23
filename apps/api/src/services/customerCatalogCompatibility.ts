import { CUSTOMER_ANNUAL_CATALOG_REVISION } from "./customerCatalogRevision";

/** Publication is a second step after the running public API proves selector support. */
export async function verifyCustomerCatalogSelector(apiOrigin: string, request: typeof fetch = fetch) {
  const origin = new URL(apiOrigin);
  if (origin.protocol !== "https:" || origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash) {
    throw new Error("Catalog publication requires the configured canonical HTTPS API origin.");
  }
  const url = new URL("/api/v1/pricing/plans", origin);
  const response = await request(url, { redirect: "error", cache: "no-store", signal: AbortSignal.timeout(10_000) });
  try {
    if (!response.ok || response.headers.get("x-nexaflow-catalog-selector") !== CUSTOMER_ANNUAL_CATALOG_REVISION) {
      throw new Error("Deploy and verify the catalog-selector API before publishing prices. Retain that image as the financial-safe rollback target.");
    }
  } finally {
    await response.body?.cancel();
  }
}
