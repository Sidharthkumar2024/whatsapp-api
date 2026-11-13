import type { AuthUserPublic } from "@nexaflow/shared";

const operatorLinks = {
  OPERATIONS: new Set([
    "/dashboard", "/tenants", "/partner-overview", "/platform-settings",
    "/display-name-status", "/number-migrations", "/platform-health",
    "/platform-monitor", "/provider-routes", "/platform-operations", "/audit-logs",
    "/platform-staff", "/platform-support", "/domains", "/secret-vault",
    "/storage-config", "/google-login-config", "/smtp-config",
    "/template-starters",
  ]),
  FINANCE: new Set([
    "/dashboard", "/partner-overview", "/billing", "/wallets", "/rates",
    "/recharge-requests", "/plan-pricing", "/products", "/currency-rates",
    "/payments", "/audit-logs", "/platform-staff",
  ]),
  SUPPORT: new Set([
    "/dashboard", "/tenants", "/partner-overview", "/number-migrations",
    "/platform-monitor", "/audit-logs", "/platform-staff", "/platform-support",
  ]),
};

// This controls shortcuts only. The API remains responsible for authorization.
export function showPlatformLink(
  role: AuthUserPublic["platformRole"],
  href: string,
): boolean {
  if (!role || role === "OWNER" || role === "AUDITOR") return true;
  return operatorLinks[role].has(href);
}

export function canEditPlatformOperations(role: AuthUserPublic["platformRole"]): boolean {
  return !role || role === "OWNER" || role === "OPERATIONS";
}
