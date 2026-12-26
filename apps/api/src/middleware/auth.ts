import { Request, Response, NextFunction } from "express";
import { ApiError, ErrorCodes, UserRole } from "@nexaflow/shared";
import { prisma } from "@nexaflow/db";
import { authService, isAccessSessionCurrent } from "../services/auth.service";
import {
  getAuthContext,
  setAuthContext,
  type CachedAuthContext,
  type CustomRoleRules,
} from "../lib/redis";
import { assertNotDangerousAction } from "../services/impersonation.service";
import { isPlatformSessionActive } from "../services/platformSession.service";
import { assertCustomerOriginTenant, getCustomerWebOrigin } from "../lib/customerWebOrigin";

export interface RequestWithAuth extends Request {
  tenantId?: string;
  userId?: string;
  userRole?: UserRole;
  /** Partner sub-role (T-030b); set on partner-tenant requests. Undefined for
   *  non-partner users. See requirePartnerRole in rbac.ts. */
  partnerRole?: string | null;
  /** Platform operator sub-role. Null on non-SuperAdmin users; legacy null
   * SUPER_ADMIN accounts are interpreted as OWNER by the RBAC layer. */
  platformRole?: string | null;
  /** Custom role rules (ADR-073); null when the member has none. */
  customRole?: CustomRoleRules | null;
  /**
   * When the request is being made under an impersonation session,
   * `actorUserId` is the real SUPER_ADMIN behind the keyboard. `userId`
   * + `userRole` + `tenantId` still reflect the *target* so existing
   * tenant-scoped queries work unchanged.
   */
  actorUserId?: string;
  actorRole?: UserRole;
  /** True when this request is impersonating (i.e. actorUserId is set). */
  impersonating?: boolean;
  platformSessionId?: string;
  authSessionVersion?: number;
}

export function extractToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header) return null;
  const [scheme, token] = header.split(" ");
  if (scheme !== "Bearer" || !token) return null;
  return token;
}

const verifiedAccess = new WeakMap<Request, Promise<ReturnType<typeof authService.verifyAccessToken>>>();

function requestAccess(req: RequestWithAuth, token: string) {
  const verified = verifiedAccess.get(req);
  if (verified) return verified;
  const access = authenticateAccess(req, token);
  verifiedAccess.set(req, access);
  return access;
}

async function authenticateAccess(req: RequestWithAuth, token: string) {
  const payload = authService.verifyAccessToken(token);
  if (!await isAccessSessionCurrent(payload)) {
    throw new ApiError(ErrorCodes.TOKEN_REVOKED, 401, "Session has been revoked.");
  }
  const cookieVersion = (payload.actorUserId ? payload.actorAuthSessionVersion : payload.authSessionVersion) ?? 0;
  if (payload.platformSessionId && !await isPlatformSessionActive(payload.platformSessionId, payload.actorUserId ?? payload.userId, cookieVersion)) {
    throw new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Browser session has expired.");
  }
  req.platformSessionId = payload.platformSessionId;
  req.authSessionVersion = payload.authSessionVersion ?? 0;
  req.userId = payload.userId;
  req.userRole = payload.role;
  req.tenantId = payload.tenantId;
  req.actorUserId = payload.actorUserId;
  req.actorRole = payload.actorRole;
  req.impersonating = Boolean(payload.actorUserId);
  return payload;
}

export const authMiddleware = async (
  req: RequestWithAuth,
  _res: Response,
  next: NextFunction,
): Promise<void> => {
  const token = extractToken(req);
  if (!token) {
    return next();
  }
  try {
    await requestAccess(req, token);
  } catch {
    // Optional auth — silently skip on invalid token. requireAuth will enforce.
  }
  next();
};

async function loadAuthContextFromDb(
  userId: string,
): Promise<CachedAuthContext | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      status: true,
      role: true,
      partnerRole: true,
      platformRole: true,
      tenantId: true,
      assignedTeamId: true,
      tenant: { select: { status: true, parentTenant: { select: { status: true } } } },
      customRole: { select: { tenantId: true, permissions: true, chatScope: true, maskPhone: true, allowExport: true, numberIds: true, signReplies: true, sessionHours: true, crmScope: true } },
    },
  });
  if (!user) return null;
  return {
    userStatus: user.status,
    role: user.role,
    partnerRole: user.partnerRole ?? null,
    platformRole: user.platformRole ?? null,
    tenantId: user.tenantId ?? null,
    tenantStatus: user.tenant?.status ?? null,
    parentTenantStatus: user.tenant?.parentTenant?.status ?? null,
    custom: customRoleRules(user.role, user.tenantId, user.customRole, user.assignedTeamId),
    revokedAt: null,
  };
}

/**
 * Custom role rules for a member (ADR-073). Only TEAM_LEAD and AGENT members
 * carry one. A role from another tenant should never be linked; if it is,
 * the member gets no permissions rather than the role's.
 */
export function customRoleRules(
  role: string,
  tenantId: string | null,
  customRole: {
    tenantId: string; permissions: string[]; chatScope: string; maskPhone: boolean; allowExport: boolean;
    numberIds?: string[]; signReplies?: boolean; sessionHours?: number | null; crmScope?: string | null;
  } | null | undefined,
  assignedTeamId: string | null = null,
): CustomRoleRules | null {
  if (!customRole || (role !== UserRole.TEAM_LEAD && role !== UserRole.AGENT)) return null;
  if (customRole.tenantId !== tenantId) return { permissions: [], chatScope: "assigned", maskPhone: true, allowExport: false, numberIds: ["-"], signReplies: false, sessionHours: 1, crmScope: "none" };
  // Agents only ever see their own chats; "team" can't widen that (ADR-087).
  const chatScope = role === UserRole.AGENT || customRole.chatScope === "assigned"
    ? "assigned" : customRole.chatScope === "team" ? "team" : "all";
  return {
    permissions: customRole.permissions,
    chatScope,
    maskPhone: customRole.maskPhone,
    allowExport: customRole.allowExport && !customRole.maskPhone,
    teamId: assignedTeamId,
    numberIds: customRole.numberIds ?? [],
    signReplies: customRole.signReplies ?? false,
    sessionHours: customRole.sessionHours ?? null,
    ...(customRole.crmScope ? { crmScope: customRole.crmScope } : {}),
  };
}

async function resolveAuthContext(
  userId: string,
): Promise<CachedAuthContext | null> {
  const cached = await getAuthContext(userId);
  if (cached) return cached;
  const fresh = await loadAuthContextFromDb(userId);
  if (fresh) await setAuthContext(userId, fresh);
  return fresh;
}

function authContextAllowsRequest(
  ctx: CachedAuthContext,
  tokenIat: number,
): { allowed: boolean; reason?: string } {
  if (ctx.userStatus !== "ACTIVE") {
    return { allowed: false, reason: "User account is not active." };
  }
  if (ctx.tenantStatus && ctx.tenantStatus !== "ACTIVE") {
    return { allowed: false, reason: "Tenant is suspended or deleted." };
  }
  if (ctx.revokedAt && tokenIat * 1000 < ctx.revokedAt) {
    return { allowed: false, reason: "Session has been revoked." };
  }
  return { allowed: true };
}

export const PARTNER_PAUSED_MESSAGE =
  "This account is read-only while your provider's account is paused. Nothing has been deleted; contact your provider.";
const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * A customer sold by a partner whose own account is suspended keeps read
 * access, but every change is refused. Sign-in/out stay available, and a Super
 * Admin working inside the account (impersonation) is not blocked.
 */
export function partnerPausedReadOnly(ctx: Pick<CachedAuthContext, "parentTenantStatus">, req: Pick<RequestWithAuth, "method" | "originalUrl" | "actorRole">): boolean {
  if (!ctx.parentTenantStatus || ctx.parentTenantStatus === "ACTIVE") return false;
  if (READ_METHODS.has(req.method)) return false;
  if (req.originalUrl.startsWith("/api/v1/auth/")) return false;
  if (req.actorRole === "SUPER_ADMIN") return false;
  return true;
}

export const requireAuth = async (
  req: RequestWithAuth,
  _res: Response,
  next: NextFunction,
): Promise<void> => {
  const token = extractToken(req);
  if (!token) {
    return next(
      new ApiError(
        ErrorCodes.UNAUTHORIZED,
        401,
        "Authentication required. Provide a Bearer token.",
      ),
    );
  }
  try {
    const payload = await requestAccess(req, token);
    const ctx = await resolveAuthContext(payload.userId);
    if (!ctx) {
      return next(
        new ApiError(ErrorCodes.UNAUTHORIZED, 401, "User no longer exists."),
      );
    }
    const decision = authContextAllowsRequest(ctx, payload.iat);
    if (!decision.allowed) {
      return next(
        new ApiError(
          ErrorCodes.UNAUTHORIZED,
          401,
          decision.reason ?? "Not authorized.",
        ),
      );
    }
    if (partnerPausedReadOnly(ctx, req)) {
      return next(new ApiError(ErrorCodes.FORBIDDEN, 403, PARTNER_PAUSED_MESSAGE));
    }
    await assertCustomerOriginTenant(getCustomerWebOrigin(req), ctx.tenantId);
    // The database-backed context is authoritative for mutable identity
    // fields. This makes a team-member demotion effective on the next request
    // instead of leaving the old JWT role active for up to 15 minutes.
    req.userRole = ctx.role as UserRole;
    req.tenantId = ctx.tenantId ?? undefined;
    // Expose the partner sub-role for requirePartnerRole guards.
    req.partnerRole = ctx.partnerRole ?? null;
    req.platformRole = ctx.platformRole ?? null;
    req.customRole = ctx.custom ?? null;
    next();
  } catch (err) {
    next(err);
  }
};

export const requireTenantScope = (
  req: RequestWithAuth,
  _res: Response,
  next: NextFunction,
): void => {
  if (!req.userId) {
    return next(
      new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Authentication required."),
    );
  }
  if (!req.tenantId) {
    return next(
      new ApiError(
        ErrorCodes.MULTI_TENANT_VIOLATION,
        400,
        "Tenant context required for this resource.",
      ),
    );
  }
  next();
};

export const blockDangerousImpersonationActions = (
  req: RequestWithAuth,
  _res: Response,
  next: NextFunction,
): void => {
  try {
    assertNotDangerousAction({
      impersonating: req.impersonating,
      method: req.method,
      path: req.path,
    });
    next();
  } catch (err) {
    next(err);
  }
};
