import crypto from "node:crypto";
import jwt, { type JwtPayload, type SignOptions } from "jsonwebtoken";
import bcryptjs from "bcryptjs";
import { UserRole, ApiError, ErrorCodes } from "@nexaflow/shared";
import { prisma } from "@nexaflow/db";
import { hasLocalPassword } from "../lib/localPassword";

export interface TokenPayload {
  tokenUse?: "access";
  userId: string;
  role: UserRole;
  tenantId?: string;
  authSessionVersion?: number;
  /** Redis-bound browser session for the configured split web origins. */
  platformSessionId?: string;
  /**
   * Impersonation claims (set only when a SUPER_ADMIN started an
   * impersonation session). The token presents as the *target* (userId
   * + role + tenantId), so existing tenant-scoped queries Just Work —
   * but the real actor is preserved here so the audit trail can stamp
   * who's behind the keyboard and the dangerous-action gate can refuse
   * irreversible mutations.
   */
  actorUserId?: string;
  actorRole?: UserRole;
  actorAuthSessionVersion?: number;
  /** Present only for customer-consented, single-use PIN support sessions. */
  supportAccessGrantId?: string;
  iat?: number;
  exp?: number;
}

export interface RefreshTokenPayload {
  tokenUse?: "refresh";
  userId: string;
  jti: string;
  authSessionVersion?: number;
  /** When this sign-in started (ms). Carried across refreshes (ADR-087). */
  ss?: number;
  iat?: number;
  exp?: number;
}

const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
const REFRESH_TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60;
const roles = new Set<string>(Object.values(UserRole));

type SessionClaims = JwtPayload & { userId: string; iat: number; exp: number };
type VerifiedAccessToken = TokenPayload & SessionClaims;
type VerifiedRefreshToken = RefreshTokenPayload & SessionClaims;

function isId(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isSessionVersion(value: unknown): boolean {
  return value === undefined || (typeof value === "number" && Number.isSafeInteger(value) && value >= 0);
}

function hasSessionClaims(payload: JwtPayload | string): payload is SessionClaims {
  return typeof payload !== "string" && isId(payload.userId) &&
    isSessionVersion(payload.authSessionVersion) &&
    typeof payload.iat === "number" && Number.isSafeInteger(payload.iat) && payload.iat > 0 &&
    typeof payload.exp === "number" && Number.isSafeInteger(payload.exp) && payload.exp > payload.iat;
}

function isAccessToken(payload: JwtPayload | string): payload is VerifiedAccessToken {
  if (!hasSessionClaims(payload)) return false;
  // Legacy access tokens had a role and no refresh claims. Keep accepting
  // their exact shape while requiring new tokens to match their purpose.
  return (payload.tokenUse === undefined || payload.tokenUse === "access") &&
    payload.jti === undefined && payload.ss === undefined && roles.has(payload.role) &&
    (payload.tenantId === undefined || isId(payload.tenantId)) &&
    (payload.platformSessionId === undefined || isId(payload.platformSessionId)) &&
    (payload.actorUserId === undefined
      ? payload.actorRole === undefined && payload.actorAuthSessionVersion === undefined
      : isId(payload.actorUserId) && isSessionVersion(payload.actorAuthSessionVersion) &&
        (payload.actorRole === UserRole.SUPER_ADMIN ||
          (payload.actorRole === UserRole.WHITE_LABEL_ADMIN && isId(payload.supportAccessGrantId)))) &&
    (payload.supportAccessGrantId === undefined || (isId(payload.actorUserId) && isId(payload.supportAccessGrantId)));
}

function isRefreshToken(payload: JwtPayload | string): payload is VerifiedRefreshToken {
  if (!hasSessionClaims(payload)) return false;
  return (payload.tokenUse === undefined || payload.tokenUse === "refresh") &&
    isId(payload.jti) && (payload.ss === undefined || (Number.isSafeInteger(payload.ss) && payload.ss >= 0)) &&
    payload.role === undefined && payload.tenantId === undefined && payload.platformSessionId === undefined &&
    payload.actorUserId === undefined && payload.actorRole === undefined &&
    payload.actorAuthSessionVersion === undefined && payload.supportAccessGrantId === undefined;
}

export type AccessSessionIdentity = Pick<TokenPayload, "userId" | "authSessionVersion" | "actorUserId" | "actorAuthSessionVersion">;

async function matchesSessionVersion(userId: string, expectedVersion = 0): Promise<boolean> {
  // Use the primary even when authorization context is cached or replica reads are enabled.
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { authSessionVersion: true } });
  return Boolean(user && (user.authSessionVersion ?? 0) === expectedVersion);
}

export async function isAccessSessionCurrent(identity: AccessSessionIdentity): Promise<boolean> {
  const [subjectCurrent, actorCurrent] = await Promise.all([
    matchesSessionVersion(identity.userId, identity.authSessionVersion),
    identity.actorUserId ? matchesSessionVersion(identity.actorUserId, identity.actorAuthSessionVersion) : true,
  ]);
  return subjectCurrent && actorCurrent;
}

export class AuthService {
  private jwtSecret: string;

  constructor() {
    this.jwtSecret = process.env.JWT_SECRET ?? "";
    if (!this.jwtSecret) {
      throw new Error(
        "JWT_SECRET environment variable is not set. Please set it in .env file.",
      );
    }
    if (this.jwtSecret.length < 32) {
      console.warn(
        "⚠️  JWT_SECRET is less than 32 characters. Use a stronger secret in production.",
      );
    }
  }

  get accessTokenTtl(): number {
    return ACCESS_TOKEN_TTL_SECONDS;
  }

  get refreshTokenTtl(): number {
    return REFRESH_TOKEN_TTL_SECONDS;
  }

  generateAccessToken(
    userId: string,
    role: UserRole,
    tenantId?: string,
    platformSessionId?: string,
    authSessionVersion = 0,
  ): string {
    const payload: TokenPayload = {
      tokenUse: "access",
      userId,
      role,
      authSessionVersion,
      ...(tenantId && { tenantId }),
      ...(platformSessionId && { platformSessionId }),
    };
    const options: SignOptions = {
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
      algorithm: "HS256",
    };
    return jwt.sign(payload, this.jwtSecret, options);
  }

  /**
   * Mint a short-lived (15-minute) impersonation token. The token's
   * subject is the *target* user — so all tenant-scoped routes apply
   * exactly as if the target had logged in — but it carries actorUserId
   * + actorRole so audit + dangerous-action gating know who's behind it.
   */
  generateImpersonationToken(args: {
    actorUserId: string;
    actorRole: UserRole;
    targetUserId: string;
    targetRole: UserRole;
    targetTenantId?: string;
    supportAccessGrantId?: string;
    platformSessionId?: string;
    targetAuthSessionVersion?: number;
    actorAuthSessionVersion?: number;
  }): string {
    const payload: TokenPayload = {
      tokenUse: "access",
      userId: args.targetUserId,
      role: args.targetRole,
      actorUserId: args.actorUserId,
      actorRole: args.actorRole,
      authSessionVersion: args.targetAuthSessionVersion ?? 0,
      actorAuthSessionVersion: args.actorAuthSessionVersion ?? 0,
      ...(args.supportAccessGrantId && {
        supportAccessGrantId: args.supportAccessGrantId,
      }),
      ...(args.targetTenantId && { tenantId: args.targetTenantId }),
      ...(args.platformSessionId && { platformSessionId: args.platformSessionId }),
    };
    const options: SignOptions = {
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
      algorithm: "HS256",
    };
    return jwt.sign(payload, this.jwtSecret, options);
  }

  generateRefreshToken(userId: string, sessionStartedAt: number = Date.now(), authSessionVersion = 0): { token: string; jti: string } {
    const jti = crypto.randomUUID();
    const payload: RefreshTokenPayload = { tokenUse: "refresh", userId, jti, ss: sessionStartedAt, authSessionVersion };
    const options: SignOptions = {
      expiresIn: REFRESH_TOKEN_TTL_SECONDS,
      algorithm: "HS256",
    };
    const token = jwt.sign(payload, this.jwtSecret, options);
    return { token, jti };
  }

  verifyAccessToken(token: string): VerifiedAccessToken {
    try {
      const payload = jwt.verify(token, this.jwtSecret, { algorithms: ["HS256"] });
      if (isAccessToken(payload)) return payload;
    } catch (err) {
      if (err instanceof jwt.TokenExpiredError) {
        throw new ApiError(
          ErrorCodes.TOKEN_EXPIRED,
          401,
          "Access token has expired.",
        );
      }
    }
    throw new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Invalid access token.");
  }

  verifyRefreshToken(token: string): VerifiedRefreshToken {
    try {
      const payload = jwt.verify(token, this.jwtSecret, { algorithms: ["HS256"] });
      if (isRefreshToken(payload)) return payload;
    } catch (err) {
      if (err instanceof jwt.TokenExpiredError) {
        throw new ApiError(
          ErrorCodes.TOKEN_EXPIRED,
          401,
          "Refresh token has expired. Please log in again.",
        );
      }
    }
    throw new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Invalid refresh token.");
  }

  async hashPassword(password: string): Promise<string> {
    const salt = await bcryptjs.genSalt(12);
    return bcryptjs.hash(password, salt);
  }

  async comparePassword(password: string, hash: string): Promise<boolean> {
    if (!hasLocalPassword(hash)) return false;
    return bcryptjs.compare(password, hash);
  }

  generateUrlSafeToken(): { raw: string; hash: string } {
    const raw = crypto.randomBytes(32).toString("base64url");
    const hash = crypto.createHash("sha256").update(raw).digest("hex");
    return { raw, hash };
  }

  hashOpaqueToken(raw: string): string {
    return crypto.createHash("sha256").update(raw).digest("hex");
  }
}

export const authService = new AuthService();
