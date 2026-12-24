import { Response, NextFunction } from "express";
import {
  ApiError,
  ErrorCodes,
  Permission,
  Permissions,
  RolePermissions,
  UserRole,
} from "@nexaflow/shared";
import { RequestWithAuth } from "./auth";

export function hasPermission(role: UserRole, perm: Permission): boolean {
  const granted = RolePermissions[role];
  return granted?.includes(perm) ?? false;
}

export const PlatformCapabilities = {
  READ: "platform:read",
  TENANT_MUTATE: "platform:tenant_mutate",
  OPERATIONS_MUTATE: "platform:operations_mutate",
  FINANCE_MUTATE: "platform:finance_mutate",
  SUPPORT_MUTATE: "platform:support_mutate",
  STAFF_MUTATE: "platform:staff_mutate",
} as const;

export type PlatformCapability =
  (typeof PlatformCapabilities)[keyof typeof PlatformCapabilities];
export type PlatformOperatorRole =
  | "OWNER"
  | "OPERATIONS"
  | "FINANCE"
  | "SUPPORT"
  | "AUDITOR";

const PLATFORM_CAPABILITY_MATRIX: Record<
  PlatformOperatorRole,
  readonly PlatformCapability[]
> = {
  OWNER: Object.values(PlatformCapabilities),
  OPERATIONS: [
    PlatformCapabilities.READ,
    PlatformCapabilities.TENANT_MUTATE,
    PlatformCapabilities.OPERATIONS_MUTATE,
    PlatformCapabilities.SUPPORT_MUTATE,
  ],
  FINANCE: [PlatformCapabilities.READ, PlatformCapabilities.FINANCE_MUTATE],
  SUPPORT: [PlatformCapabilities.READ, PlatformCapabilities.SUPPORT_MUTATE],
  AUDITOR: [PlatformCapabilities.READ],
};

export function platformRoleHasCapability(
  role: string | null | undefined,
  capability: PlatformCapability,
): boolean {
  const effective = (role ?? "OWNER") as PlatformOperatorRole;
  return PLATFORM_CAPABILITY_MATRIX[effective]?.includes(capability) ?? false;
}

const SAFE_PLATFORM_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Classify control-plane mutations centrally. Unknown mutations deliberately
 * require OWNER so adding a new SuperAdmin endpoint cannot accidentally grant
 * it to every operator role. Read access is available to all platform roles;
 * returned secrets are already redacted by their owning services.
 */
export function platformCapabilityForRequest(
  method: string,
  fullPath: string,
): PlatformCapability | null {
  const verb = method.toUpperCase();
  if (SAFE_PLATFORM_METHODS.has(verb)) {
    return PlatformCapabilities.READ;
  }

  const path = fullPath.split(/[?#]/, 1)[0].toLowerCase();
  // Express routes are case-insensitive by default. Platform plaintext reveal
  // stays owner-only before the broader vault operations classification.
  if (verb === "POST" && /^\/api\/v1\/secret-vault\/[^/]+\/reveal\/?$/.test(path)) return null;
  if (path.startsWith("/api/v1/platform-staff")) {
    return PlatformCapabilities.STAFF_MUTATE;
  }
  if (
    (verb === "POST" && /^\/api\/v1\/admin\/partner-overview\/[^/]+\/credit\/?$/.test(path)) ||
    (verb === "PUT" && /^\/api\/v1\/admin\/partner-tiers\/partners\/[^/]+\/tier-fee\/?$/.test(path)) ||
    /\/(payments|recharge-requests|credit-lines|rates|currencies|currency-rates|plan-pricing)(\/|$)/.test(
      path,
    ) ||
    /\/api\/v1\/(wallets|partner-commissions|wallet-risk|customer\/wallets|billing)(\/|$)/.test(
      path,
    )
  ) {
    return PlatformCapabilities.FINANCE_MUTATE;
  }
  if (
    /\/(support-tickets|review-requests|number-migrations|compliance-escalations)(\/|$)/.test(
      path,
    ) ||
    /\/api\/v1\/(support-access|admin\/impersonate)(\/|$)/.test(path)
  ) {
    return PlatformCapabilities.SUPPORT_MUTATE;
  }
  if (
    /\/(provider-routes|announcements|platform-operations|platform-monitor|platform-settings|storage-config|google-login-config|smtp-config|ai-routing)(\/|$)/.test(
      path,
    ) ||
    /\/api\/v1\/(domains|secret-vault|ai-providers)(\/|$)/.test(path)
  ) {
    return PlatformCapabilities.OPERATIONS_MUTATE;
  }
  if (
    (verb === "POST" && /^\/api\/v1\/admin\/partner-health\/[^/]+\/domain-countdown\/?$/.test(path)) ||
    /\/api\/v1\/tenants(\/|$)/.test(path) ||
    /\/admin\/(products|managed-services|credit-rules|languages|cms|ai-prompts|ai-template-categories|template-starters|chatbot-starters)(\/|$)/.test(
      path,
    )
  ) {
    return PlatformCapabilities.TENANT_MUTATE;
  }

  // Owner-only: security controls, destructive/novel platform mutations and
  // future endpoints that have not yet been deliberately classified.
  return null;
}

export function platformRoleCanAccessRequest(
  role: string | null | undefined,
  method: string,
  fullPath: string,
): boolean {
  const effective = role ?? "OWNER";
  if (effective === "OWNER") return true;
  const capability = platformCapabilityForRequest(method, fullPath);
  return (
    capability !== null && platformRoleHasCapability(effective, capability)
  );
}

/** Additive platform policy for routers also used by tenant/partner actors. */
export function requirePlatformRequestPolicy(req: RequestWithAuth, _res: Response, next: NextFunction) {
  if (!req.userId || !req.userRole) return next(new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Authentication required."));
  if (req.userRole === UserRole.SUPER_ADMIN && !platformRoleCanAccessRequest(req.platformRole, req.method, `${req.baseUrl}${req.path}`)) {
    return next(new ApiError(ErrorCodes.FORBIDDEN, 403, "Your platform operator role does not permit this action."));
  }
  next();
}

export function requireRole(...allowed: UserRole[]) {
  return (req: RequestWithAuth, _res: Response, next: NextFunction) => {
    if (!req.userId || !req.userRole) {
      return next(
        new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Authentication required."),
      );
    }
    if (!allowed.includes(req.userRole)) {
      return next(
        new ApiError(
          ErrorCodes.FORBIDDEN,
          403,
          `Role ${req.userRole} is not permitted for this resource.`,
        ),
      );
    }
    if (
      req.userRole === UserRole.SUPER_ADMIN &&
      !platformRoleCanAccessRequest(
        req.platformRole,
        req.method,
        `${req.baseUrl}${req.path}`,
      )
    ) {
      return next(
        new ApiError(
          ErrorCodes.FORBIDDEN,
          403,
          "Your platform operator role does not permit this action.",
        ),
      );
    }
    next();
  };
}

/** Explicit platform capability guard for actions whose category cannot be
 * inferred at the router-level boundary. Non-SuperAdmin callers are rejected. */
export function requirePlatformCapability(capability: PlatformCapability) {
  return (req: RequestWithAuth, _res: Response, next: NextFunction) => {
    if (!req.userId || req.userRole !== UserRole.SUPER_ADMIN) {
      return next(
        new ApiError(ErrorCodes.FORBIDDEN, 403, "Platform access required."),
      );
    }
    if (!platformRoleHasCapability(req.platformRole, capability)) {
      return next(
        new ApiError(
          ErrorCodes.FORBIDDEN,
          403,
          "Your platform operator role does not permit this capability.",
        ),
      );
    }
    next();
  };
}

/**
 * Gate a partner-tenant route on the member's partner sub-role (T-030b).
 * Additive to the platform-role checks: mount AFTER requireRole/permission.
 * Back-compat: a null partnerRole on a WHITE_LABEL_ADMIN (e.g. an owner
 * predating this feature, or a not-yet-refreshed cache) is treated as OWNER
 * so no existing partner owner is locked out.
 */
export function requirePartnerRole(...allowed: string[]) {
  return (req: RequestWithAuth, _res: Response, next: NextFunction) => {
    if (!req.userId) {
      return next(
        new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Authentication required."),
      );
    }
    // This guard governs partner SUB-roles only. Non-partner platform roles
    // (e.g. SUPER_ADMIN accessing white-label config) are governed by their
    // own requireRole/requirePermission checks and pass straight through.
    if (req.userRole !== UserRole.WHITE_LABEL_ADMIN) {
      return next();
    }
    // A partner member with no sub-role (predates this feature / stale cache)
    // is treated as OWNER so no existing owner is locked out.
    const effective = req.partnerRole ?? "OWNER";
    if (!allowed.includes(effective)) {
      return next(
        new ApiError(
          ErrorCodes.FORBIDDEN,
          403,
          "Your partner role does not permit this action.",
        ),
      );
    }
    next();
  };
}

export const PartnerCapabilities = {
  PORTFOLIO_MANAGE: "partner:portfolio_manage",
  SUPPORT_MANAGE: "partner:support_manage",
  FINANCE_MANAGE: "partner:finance_manage",
  BRANDING_MANAGE: "partner:branding_manage",
  TEAM_MANAGE: "partner:team_manage",
  DEVELOPER_MANAGE: "partner:developer_manage",
  PROFILE_SELF: "partner:profile_self",
} as const;

export type PartnerCapability =
  (typeof PartnerCapabilities)[keyof typeof PartnerCapabilities];
export type PartnerSubRole = "OWNER" | "ADMIN" | "STAFF";

const PARTNER_CAPABILITY_MATRIX: Record<
  PartnerSubRole,
  readonly PartnerCapability[]
> = {
  OWNER: Object.values(PartnerCapabilities),
  ADMIN: [
    PartnerCapabilities.PORTFOLIO_MANAGE,
    PartnerCapabilities.SUPPORT_MANAGE,
    PartnerCapabilities.PROFILE_SELF,
  ],
  STAFF: [PartnerCapabilities.SUPPORT_MANAGE, PartnerCapabilities.PROFILE_SELF],
};

/** Pure product permission decision used by middleware and regression tests. */
export function partnerRoleHasCapability(
  role: string | null | undefined,
  capability: PartnerCapability,
): boolean {
  const effective = (role ?? "OWNER") as PartnerSubRole;
  return PARTNER_CAPABILITY_MATRIX[effective]?.includes(capability) ?? false;
}

/** Capability-based partner guard. Non-partner platform roles continue to use
 * their normal role/permission checks and pass through this additive layer. */
export function requirePartnerCapability(capability: PartnerCapability) {
  return (req: RequestWithAuth, _res: Response, next: NextFunction) => {
    if (!req.userId) {
      return next(
        new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Authentication required."),
      );
    }
    if (req.userRole !== UserRole.WHITE_LABEL_ADMIN) return next();
    if (!partnerRoleHasCapability(req.partnerRole, capability)) {
      return next(
        new ApiError(
          ErrorCodes.FORBIDDEN,
          403,
          "Your partner role does not permit this workspace capability.",
        ),
      );
    }
    next();
  };
}

export function requirePermission(...required: Permission[]) {
  return (req: RequestWithAuth, _res: Response, next: NextFunction) => {
    if (!req.userId || !req.userRole) {
      return next(
        new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Authentication required."),
      );
    }
    // A custom role can only remove permissions from the base role (ADR-073).
    const trimmed = req.customRole?.permissions;
    const missing = required.filter((p) => !hasPermission(req.userRole!, p) || (trimmed !== undefined && !trimmed.includes(p)));
    if (missing.length > 0) {
      return next(
        new ApiError(
          ErrorCodes.FORBIDDEN,
          403,
          `Missing required permission(s): ${missing.join(", ")}`,
        ),
      );
    }
    next();
  };
}

export { Permissions };

/**
 * Refuses CSV/file exports for members whose custom role blocks exports or
 * hides phone numbers (ADR-073). Members without a custom role pass.
 */
export function requireExportAllowed(req: RequestWithAuth, _res: Response, next: NextFunction) {
  if (req.customRole && !req.customRole.allowExport) {
    return next(new ApiError(ErrorCodes.FORBIDDEN, 403, "Your role does not allow exports. Ask an admin."));
  }
  next();
}
