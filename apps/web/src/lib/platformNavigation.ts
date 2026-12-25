import type { AuthUserPublic } from "@nexaflow/shared";

const operatorLinks = {
  OPERATIONS: new Set([
    "/dashboard", "/tenants", "/white-label-customers", "/partner-overview", "/platform-settings",
    "/display-name-status", "/number-migrations", "/platform-health",
    "/platform-monitor", "/provider-routes", "/platform-operations", "/audit-logs",
    "/platform-staff", "/platform-support", "/domains", "/secret-vault", "/partner-health", "/number-health", "/announcements",
    "/storage-config", "/google-login-config", "/smtp-config",
    "/template-starters", "/chatbot-starters", "/ai-providers", "/ai-routing", "/ai-prompts", "/ai-template-categories", "/cms", "/languages",
  ]),
  FINANCE: new Set([
    "/dashboard", "/partner-overview", "/billing", "/wallets", "/rates",
    "/recharge-requests", "/plan-pricing", "/products", "/currency-rates",
    "/payments", "/invoices", "/audit-logs", "/platform-staff", "/partner-health", "/platform-health",
    "/partner-tiers", "/partner-commissions", "/credit-rules", "/customer-referrals",
  ]),
  SUPPORT: new Set([
    "/dashboard", "/tenants", "/white-label-customers", "/partner-overview", "/number-migrations",
    "/platform-monitor", "/audit-logs", "/platform-staff", "/platform-support", "/partner-health", "/platform-health", "/number-health",
  ]),
};

// This controls shortcuts only. The API remains responsible for authorization.
export function showPlatformLink(
  role: AuthUserPublic["platformRole"],
  href: string,
): boolean {
  if (!role || role === "OWNER") return true;
  if (href === "/app-keys") return false;
  if (role === "AUDITOR") return true;
  return operatorLinks[role].has(href);
}

export function canEditPlatformOperations(role: AuthUserPublic["platformRole"]): boolean {
  return !role || role === "OWNER" || role === "OPERATIONS";
}

export function canRevealPlatformSecrets(role: AuthUserPublic["platformRole"]): boolean {
  return !role || role === "OWNER";
}

export function canManagePlatformFinance(role: AuthUserPublic["platformRole"]): boolean {
  return !role || role === "OWNER" || role === "FINANCE";
}

export function canUsePlatformSupport(role: AuthUserPublic["platformRole"]): boolean {
  return !role || role === "OWNER" || role === "OPERATIONS" || role === "SUPPORT";
}

export function canManagePlatformFeatureOverrides(role: AuthUserPublic["platformRole"]): boolean {
  return !role || role === "OWNER";
}

/** Key local editors by the verified actor and its current authorization view. */
export function platformActorUiKey(user: AuthUserPublic, permissions?: readonly string[]) {
  return JSON.stringify([user.id, user.tenantId, user.role, user.platformRole ?? null, user.partnerRole ?? null,
    permissions ? [...permissions].sort() : null]);
}
