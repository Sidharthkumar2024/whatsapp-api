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

function hasPermission(role: UserRole, perm: Permission): boolean {
  const granted = RolePermissions[role];
  return granted?.includes(perm) ?? false;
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

export function requirePermission(...required: Permission[]) {
  return (req: RequestWithAuth, _res: Response, next: NextFunction) => {
    if (!req.userId || !req.userRole) {
      return next(
        new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Authentication required."),
      );
    }
    const missing = required.filter((p) => !hasPermission(req.userRole!, p));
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
