import { ApiError, ErrorCodes, NEXADLY_ORIGINS } from "@nexaflow/shared";

export const RESELLER_HOST_PREFIX = "reseller-";
export const RESELLER_HOST_SUFFIX = `.${new URL(NEXADLY_ORIGINS.home).hostname}`;
export const MANAGED_RESELLER_TOKEN_PREFIX = "managed-reseller-v1-";

export function assertUnmanagedHostname(normalizedHostname: string): void {
  if (normalizedHostname.startsWith(RESELLER_HOST_PREFIX) && normalizedHostname.endsWith(RESELLER_HOST_SUFFIX)) {
    const label = normalizedHostname.slice(0, -RESELLER_HOST_SUFFIX.length);
    if (!label.includes(".")) {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "This hostname is reserved for Nexadly-managed reseller subdomains.");
    }
  }
}

export function assertExternallyManagedDomain(domain: { verificationToken: string }): void {
  if (domain.verificationToken.startsWith(MANAGED_RESELLER_TOKEN_PREFIX)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "This subdomain is managed by Nexadly.");
  }
}
