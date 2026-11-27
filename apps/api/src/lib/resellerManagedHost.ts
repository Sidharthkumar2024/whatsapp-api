import { ApiError, ErrorCodes, NEXADLY_ORIGINS } from "@nexaflow/shared";
import { splitBrowserNamespace } from "./webOrigins";

export const RESELLER_HOST_PREFIX = "reseller-";
export const RESELLER_HOST_SUFFIX = `.${new URL(NEXADLY_ORIGINS.home).hostname}`;
export const MANAGED_RESELLER_TOKEN_PREFIX = "managed-reseller-v1-";
export const MANAGED_RESELLER_TENANT_WHERE = {
  type: "WHITE_LABEL", status: "ACTIVE", partnerModel: "RESELLER",
  partnerTier: { is: { code: "RESELLER", isActive: true, whiteLabel: false } },
} as const;

export function isManagedResellerHostname(hostname: string): boolean {
  if (!hostname.startsWith(RESELLER_HOST_PREFIX) || !hostname.endsWith(RESELLER_HOST_SUFFIX)) return false;
  const label = hostname.slice(0, -RESELLER_HOST_SUFFIX.length);
  const slug = label.slice(RESELLER_HOST_PREFIX.length);
  return label.length <= 63 && slug === slug.trim() && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(slug);
}

export function managedResellerDomainsEnabled(): boolean {
  return process.env.MANAGED_RESELLER_DOMAINS_ENABLED === "true" && splitBrowserNamespace() === "nexadly";
}

export function assertUnmanagedHostname(normalizedHostname: string): void {
  if (`https://${normalizedHostname}` === NEXADLY_ORIGINS.partner) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "This hostname is reserved for the Nexadly partner portal.");
  }
  if (normalizedHostname.startsWith(RESELLER_HOST_PREFIX) && normalizedHostname.endsWith(RESELLER_HOST_SUFFIX)) {
    const label = normalizedHostname.slice(0, -RESELLER_HOST_SUFFIX.length);
    if (!label.includes(".")) {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "This hostname is reserved for Nexadly-managed reseller subdomains.");
    }
  }
}

export function assertExternallyManagedDomain(domain: { verificationToken: string }): void {
  if (typeof domain.verificationToken === "string" && domain.verificationToken.startsWith(MANAGED_RESELLER_TOKEN_PREFIX)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "This subdomain is managed by Nexadly.");
  }
}
