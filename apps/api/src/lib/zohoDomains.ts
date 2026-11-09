import { ApiError, ErrorCodes } from "@nexaflow/shared";

// Zoho CRM's regional accounts servers and the matching API domains.
const apiSuffixByAccountsHost = new Map([
  ["accounts.zoho.com", "com"],
  ["accounts.zoho.in", "in"],
  ["accounts.zoho.eu", "eu"],
  ["accounts.zoho.com.au", "com.au"],
  ["accounts.zoho.jp", "jp"],
  ["accounts.zoho.ca", "ca"],
  ["accounts.zohocloud.ca", "ca"],
  ["accounts.zoho.sa", "sa"],
  ["accounts.zoho.com.cn", "com.cn"],
]);
const apiOrigins = new Set(
  [...new Set(apiSuffixByAccountsHost.values())].flatMap((suffix) =>
    ["", "www.", "sandbox.", "developer."].map((prefix) => `https://${prefix}zohoapis.${suffix}`),
  ),
);

function parseHttpsOrigin(raw: string): URL | null {
  try {
    const url = new URL(raw);
    if (
      url.protocol === "https:" && !url.username && !url.password &&
      url.pathname === "/" && !url.search && !url.hash
    ) {
      return url;
    }
  } catch {
    // The caller reports an invalid Zoho region.
  }
  return null;
}

function zohoAccountsRegion(raw?: string) {
  const url = parseHttpsOrigin(raw?.trim() || "https://accounts.zoho.com");
  const apiSuffix = url && apiSuffixByAccountsHost.get(url.hostname);
  if (!url || url.port || !apiSuffix) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Unsupported Zoho accounts region.");
  }
  return { origin: url.origin, apiSuffix };
}

export function normalizeZohoAccountsUrl(raw?: string): string {
  return zohoAccountsRegion(raw).origin;
}

export function resolveZohoCrmApiOrigin(apiDomain?: string, accountsUrl?: string): string {
  const requested = apiDomain?.trim();
  if (!requested) {
    return `https://www.zohoapis.${zohoAccountsRegion(accountsUrl).apiSuffix}`;
  }
  const url = parseHttpsOrigin(requested);
  if (!url || !apiOrigins.has(url.origin)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Unsupported Zoho CRM API origin.");
  }
  return url.origin;
}
