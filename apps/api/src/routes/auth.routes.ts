import { attachCustomerReferral } from "../services/customerReferral.service";
import { clearTrustedDevices, createTrustedDevice, recordLoginEvent, useTrustedDevice, type SignInMethod } from "../services/signInSecurity.service";
import { Router, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { prisma } from "@nexaflow/db";
import {
  ApiError,
  ErrorCodes,
  UserRole,
  UserStatus,
  AuthTokens,
  AuthUserPublic,
  PlanName,
} from "@nexaflow/shared";
import { authService } from "../services/auth.service";
import {
  storeRefreshToken,
  isRefreshTokenActive,
  isRefreshTokenBlacklisted,
  revokeRefreshToken,
  invalidateAuthContext,
  clearLoginFails,
  getLoginFailCount,
  getLoginThrottleConfig,
  recordLoginFail,
} from "../lib/redis";
import { logAudit, extractRequestMeta } from "../services/audit.service";
import {
  sendEmail,
  buildPasswordResetEmail,
  buildVerifyEmailEmail,
  buildWelcomeEmail,
} from "../services/email.service";
import { getWebUrl } from "../services/platformSettings.service";
import { requireAuth, RequestWithAuth , PARTNER_PAUSED_MESSAGE } from "../middleware/auth";
import { redisRateLimit } from "../middleware/redisRateLimit";
import {
  gateTwoFactor,
  verifyUserToken,
  maybeSendLoginOtp,
} from "../services/twoFactor.service";
import { notifyLogin } from "../services/whatsappNotification.service";
import { recordLoginFailureSignal } from "../services/securitySignal.service";
import { loginWebOrigin, signupWebOrigin } from "../lib/webOrigins";
import { assertCustomerOriginTenant, customerOriginTenantWhere, getCustomerWebOrigin } from "../lib/customerWebOrigin";
import { captureException } from "../lib/observability";
import { disconnectAccountSessionVersion } from "../lib/realtime";
import { normalizeRequestedPlanName, provisionDirectWorkspace } from "../services/directSignup.service";
import { attachReferral } from "../services/partnerReferral.service";
import { sessionOverLimit } from "../services/customRole.service";
import { asleepPartnerForOrigin, partnerForOrigin, pausedMessage } from "../services/partnerDomainSleep.service";
import { buildPartnerVerifyEmail, provisionPartnerTrialWorkspace, SIGNUPS_CLOSED } from "../services/partnerSignup.service";
import {
  activateResellerRegistration, activateWhiteLabelRegistration, isResellerSetupToken, isWhiteLabelSetupToken,
} from "../services/resellerRegistration.service";

const router = Router();
const resellerActivationLimit = redisRateLimit({ name: "reseller-activation", windowMs: 60_000, max: 10 });

// ----------------------------------------------------------------------------
// Validation schemas
// ----------------------------------------------------------------------------

const loginSchema = z.object({
  email: z.string().email("Invalid email address"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  // Optional TOTP code; required only when the account has 2FA enabled.
  twoFactorCode: z.string().trim().max(32).optional(),
  // Trusted devices (ADR-079): a token from an earlier "trust this device",
  // and whether to trust this browser after a successful two-step sign-in.
  trustedDeviceToken: z.string().trim().max(200).optional(),
  rememberDevice: z.boolean().optional(),
});

const signupSchema = z.object({
  email: z.string().email("Invalid email address"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  name: z.string().min(1, "Name is required").max(120),
  companyName: z.string().min(1, "Company name is required").max(120),
  selectedPlanName: z.string().trim().min(1).max(80).optional(),
  referralCode: z.string().trim().max(16).optional(),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(1, "Refresh token is required"),
});

const requestResetSchema = z.object({
  email: z.string().email("Invalid email address"),
});

const resetSchema = z.object({
  token: z.string().min(1),
  newPassword: z.string().min(8),
});

const verifyEmailSchema = z.object({
  token: z.string().min(1),
});

const resendVerificationSchema = z.object({
  email: z.string().email("Invalid email address"),
});

// ----------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------

export function toPublicUser(u: {
  id: string;
  email: string;
  name: string;
  role: string;
  status: string;
  tenantId: string | null;
  partnerRole?: string | null;
  platformRole?: string | null;
  emailVerified: Date | null;
}): AuthUserPublic {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role as UserRole,
    status: u.status as UserStatus,
    tenantId: u.tenantId,
    partnerRole:
      u.role === UserRole.WHITE_LABEL_ADMIN
        ? ((u.partnerRole ?? "OWNER") as "OWNER" | "ADMIN" | "STAFF")
        : null,
    platformRole:
      u.role === UserRole.SUPER_ADMIN
        ? ((u.platformRole ?? "OWNER") as
            | "OWNER"
            | "OPERATIONS"
            | "FINANCE"
            | "SUPPORT"
            | "AUDITOR")
        : null,
    emailVerified: u.emailVerified !== null,
  };
}

async function issueTokens(
  userId: string,
  role: UserRole,
  tenantId: string | null,
  authSessionVersion: number,
  sessionStartedAt?: number,
): Promise<AuthTokens> {
  const accessToken = authService.generateAccessToken(
    userId,
    role,
    tenantId ?? undefined,
    undefined,
    authSessionVersion,
  );
  const { token: refreshToken, jti } = authService.generateRefreshToken(userId, sessionStartedAt, authSessionVersion);
  await storeRefreshToken(jti, userId, authService.refreshTokenTtl);
  return {
    accessToken,
    refreshToken,
    expiresIn: authService.accessTokenTtl,
  };
}

function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) {
    const detail = result.error.issues
      .map((e) => `${e.path.join(".") || "body"}: ${e.message}`)
      .join(", ");
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      `Validation failed: ${detail}`,
    );
  }
  return result.data;
}

function invalidPasswordResetLink(): ApiError {
  return new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Reset link is invalid or expired.");
}

async function sendFreshVerificationEmail(
  user: { id: string; email: string; tenantId: string | null },
  requestedPlan?: string | null,
  partnerSite?: { origin: string; brandName: string },
): Promise<void> {
  const { raw, hash } = authService.generateUrlSafeToken();
  await prisma.emailVerificationToken.create({
    data: {
      userId: user.id,
      tenantId: user.tenantId,
      tokenHash: hash,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    },
  });
  const params = new URLSearchParams({ token: raw });
  if (requestedPlan && requestedPlan !== PlanName.STARTER) {
    params.set("billing", "1");
    params.set("plan", requestedPlan);
  }
  // A sign-up on a partner's domain verifies on that domain, in its name.
  const verifyUrl = `${partnerSite?.origin ?? signupWebOrigin()}/verify-email?${params}`;
  const email = partnerSite
    ? { ...buildPartnerVerifyEmail(user.email, verifyUrl, partnerSite.brandName), tenantId: user.tenantId ?? undefined, brandedAuthentication: true }
    : buildVerifyEmailEmail(user.email, verifyUrl);
  try {
    await sendEmail({ ...email, authentication: true });
  } catch (err) {
    captureException(err, { operation: "send_verification_email" });
    throw new ApiError(
      ErrorCodes.EMAIL_DELIVERY_UNAVAILABLE,
      503,
      "We couldn't send the verification email. Please try again in a few minutes.",
    );
  }
}

async function recoverSignupPlanIntent(user: { id: string; tenantId: string | null }): Promise<string | null> {
  if (!user.tenantId) return null;

  // Pending workspaces already have a Free subscription. The signup event
  // retains the selected plan separately, including for existing accounts.
  const signup = await prisma.auditLog.findFirst({
    where: { tenantId: user.tenantId, userId: user.id, action: "SIGNUP", resource: "User", resourceId: user.id },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { newValues: true },
  });
  if (!signup?.newValues) return null;

  let requestedPlan: unknown;
  try {
    requestedPlan = JSON.parse(signup.newValues)?.requestedPlan;
  } catch {
    return null;
  }
  if (typeof requestedPlan === "string" && !normalizeRequestedPlanName(requestedPlan)) {
    const exact = await prisma.plan.findUnique({ where: { id: requestedPlan }, select: { id: true, priceInPaisa: true } });
    if (exact && exact.priceInPaisa > 0) return exact.id;
  }
  const planName = normalizeRequestedPlanName(typeof requestedPlan === "string" ? requestedPlan : undefined);
  if (!planName || planName === PlanName.STARTER) return null;

  const plan = await prisma.plan.findFirst({ where: { name: planName, priceInPaisa: { gt: 0 } }, select: { id: true } });
  return plan ? planName : null;
}

// ----------------------------------------------------------------------------
// POST /api/v1/auth/signup
// Creates a new tenant + business admin user, sends verification email.
// ----------------------------------------------------------------------------

router.post(
  "/signup",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { email, password, name, companyName, selectedPlanName, referralCode } =
        parseBody(signupSchema, req.body);
      const site = getCustomerWebOrigin(req);
      if ((site && (!site.partnerPortal || site.asleep)) || await asleepPartnerForOrigin(req.get("origin"))) {
        throw new ApiError(ErrorCodes.FORBIDDEN, 403, SIGNUPS_CLOSED);
      }

      // On a partner's custom domain the business becomes that partner's
      // trial customer, not a direct customer of the platform.
      const sitePartner = await partnerForOrigin(req.get("origin"));
      if (site && sitePartner?.id !== site.tenantId) {
        throw new ApiError(ErrorCodes.FORBIDDEN, 403, SIGNUPS_CLOSED);
      }
      if (sitePartner) {
        const origin = new URL(req.get("origin")!).origin;
        const site = { origin, brandName: sitePartner.branding?.brandName || sitePartner.name };
        const result = await provisionPartnerTrialWorkspace({
          partner: sitePartner, email, name, companyName,
          passwordHash: await authService.hashPassword(password),
          meta: extractRequestMeta(req),
        });
        await sendFreshVerificationEmail(result.user, null, site);
        res.status(result.kind === "created" ? 201 : 200).json({
          success: true,
          data: {
            user: toPublicUser(result.user),
            message: result.kind === "created"
              ? "Your free trial is ready. Check your email to verify your address before signing in."
              : "Account already exists but is not verified. We sent a fresh verification link.",
          },
        });
        return;
      }

      const passwordHash = await authService.hashPassword(password);
      const signup = await provisionDirectWorkspace({
        email, name, companyName, passwordHash, selectedPlanName,
        meta: extractRequestMeta(req),
      });
      if (signup.kind === "pending") {
        const exact = selectedPlanName && !normalizeRequestedPlanName(selectedPlanName) ? await prisma.plan.findUnique({ where: { id: selectedPlanName }, select: { id: true, priceInPaisa: true } }) : null;
        const planIntent = exact && exact.priceInPaisa > 0 ? exact.id : normalizeRequestedPlanName(selectedPlanName)
          ?? await recoverSignupPlanIntent(signup.user);
        await sendFreshVerificationEmail(signup.user, planIntent);
        res.status(200).json({
          success: true,
          data: {
            user: toPublicUser(signup.user),
            message: "Account already exists but is not verified. We sent a fresh verification link.",
          },
        });
        return;
      }
      const { user, freePlan, requestedPlan } = signup;
      // Best effort: a bad or stale referral code never blocks a signup.
      if (referralCode && user.tenantId) {
        // Partner referral first; otherwise a business's refer-and-earn link (ADR-080).
        const partnerTagged = await attachReferral(user.tenantId, referralCode).catch((err) => { captureException(err, { area: "referral" }); return false; });
        if (!partnerTagged) {
          await attachCustomerReferral(user.tenantId, referralCode).catch((err) => captureException(err, { area: "customer-referral" }));
        }
      }

      await sendFreshVerificationEmail(user, normalizeRequestedPlanName(selectedPlanName) ?? (requestedPlan && requestedPlan.priceInPaisa > 0 ? requestedPlan.id : null));

      res.status(201).json({
        success: true,
        data: {
          user: toPublicUser(user),
          selectedPlan: {
            id: freePlan.id,
            name: freePlan.name,
            displayName: freePlan.displayName,
          },
          message: requestedPlan && requestedPlan.priceInPaisa > 0
            ? `Your free account was created. Verify your email to sign in and request ${requestedPlan.displayName} from Billing.`
            : "Your free account was created. Check your email to verify your address before signing in.",
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

// ----------------------------------------------------------------------------
// POST /api/v1/auth/resend-verification
// Sends a fresh verification email for pending accounts.
// ----------------------------------------------------------------------------

router.post(
  "/resend-verification",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { email } = parseBody(resendVerificationSchema, req.body);
      const site = getCustomerWebOrigin(req);
      const user = await prisma.user.findFirst({
        where: { email: email.toLowerCase(), ...(site ? { tenant: customerOriginTenantWhere(site) } : {}) },
      });

      if (user?.status === UserStatus.PENDING_EMAIL_VERIFICATION) {
        const sitePartner = await partnerForOrigin(req.get("origin"));
        const ownTenant = sitePartner && user.tenantId
          ? await prisma.tenant.findFirst({ where: { id: user.tenantId, parentTenantId: sitePartner.id }, select: { id: true } })
          : null;
        const partnerSite = sitePartner && ownTenant
          ? { origin: new URL(req.get("origin")!).origin, brandName: sitePartner.branding?.brandName || sitePartner.name }
          : undefined;
        await sendFreshVerificationEmail(user, partnerSite ? null : await recoverSignupPlanIntent(user), partnerSite);
        if (user.tenantId) {
          await logAudit({
            tenantId: user.tenantId,
            userId: user.id,
            action: "EMAIL_VERIFICATION_RESENT",
            resource: "User",
            resourceId: user.id,
            ...extractRequestMeta(req),
          });
        }
      }

      res.json({
        success: true,
        data: {
          message:
            "If the account is waiting for verification, a fresh email has been sent.",
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

// ----------------------------------------------------------------------------
// POST /api/v1/auth/login
// ----------------------------------------------------------------------------

let activePasswordLogins = 0;

router.post(
  "/login",
  async (req: Request, res: Response, next: NextFunction) => {
    if (activePasswordLogins >= 12) {
      res.setHeader("Retry-After", String(10 + Math.floor(Math.random() * 10)));
      res.status(503).json({ success: false, error: { code: "LOGIN_BUSY", message: "Sign-in is busy. Try again shortly." } });
      return;
    }
    activePasswordLogins += 1;
    try {
      const { email, password, twoFactorCode, trustedDeviceToken, rememberDevice } = parseBody(
        loginSchema,
        req.body,
      );
      const meta = extractRequestMeta(req);
      const site = getCustomerWebOrigin(req);

      // Per-account throttle (T-091). Pre-check before the bcrypt call so we
      // refuse to burn CPU on a locked-out address.
      const throttleCfg = getLoginThrottleConfig();
      const existingFails = await getLoginFailCount(email);
      if (existingFails >= throttleCfg.max) {
        res.setHeader("Retry-After", String(throttleCfg.windowSeconds + Math.floor(Math.random() * 30)));
        void recordLoginFailureSignal({
          ipAddress: meta.ipAddress,
          reason: "THROTTLED",
          userAgent: meta.userAgent,
        }).catch(() => undefined);
        throw new ApiError(
          ErrorCodes.TOO_MANY_REQUESTS,
          429,
          `Too many failed login attempts. Try again in ${Math.ceil(throttleCfg.windowSeconds / 60)} minutes.`,
        );
      }

      const user = await prisma.user.findFirst({
        where: { email: email.toLowerCase(), ...(site ? { tenant: customerOriginTenantWhere(site) } : {}) },
      });

      const invalidCredentials = new ApiError(
        ErrorCodes.INVALID_CREDENTIALS,
        401,
        "Invalid email or password.",
      );

      if (!user) {
        // Record the fail even when the account doesn't exist — otherwise
        // attackers can enumerate addresses for free.
        await recordLoginFail(email);
        void recordLoginFailureSignal({
          ipAddress: meta.ipAddress,
          reason: "UNKNOWN_ACCOUNT",
          userAgent: meta.userAgent,
        }).catch(() => undefined);
        throw invalidCredentials;
      }

      const passwordOk = await authService.comparePassword(
        password,
        user.password,
      );
      if (!passwordOk) {
        const failResult = await recordLoginFail(email);
        if (user.tenantId) {
          await logAudit({
            tenantId: user.tenantId,
            userId: user.id,
            action: failResult.thresholdHit
              ? "LOGIN_THROTTLED"
              : "LOGIN_FAILED",
            resource: "User",
            resourceId: user.id,
            ...meta,
          });
        }
        void recordLoginFailureSignal({
          ipAddress: meta.ipAddress,
          reason: "PASSWORD",
          userAgent: meta.userAgent,
        }).catch(() => undefined);
        await recordLoginEvent({ userId: user.id, tenantId: user.tenantId, ok: false, method: "password", reason: "password", req });
        throw invalidCredentials;
      }

      if (user.status === UserStatus.SUSPENDED) {
        throw new ApiError(
          ErrorCodes.FORBIDDEN,
          403,
          "This account is suspended. Contact support.",
        );
      }
      if (user.status === UserStatus.DELETED) {
        throw invalidCredentials;
      }
      if (user.status === UserStatus.PENDING_EMAIL_VERIFICATION) {
        throw new ApiError(
          ErrorCodes.EMAIL_NOT_VERIFIED,
          403,
          "Please verify your email before logging in.",
        );
      }

      // A partner's custom domain that is asleep: its customers can't sign in
      // there. The partner's own team still can, to fix it.
      if (!site) {
        const asleep = await asleepPartnerForOrigin(req.get("origin"));
        if (asleep && user.tenantId !== asleep.id) {
          throw new ApiError(ErrorCodes.FORBIDDEN, 403, pausedMessage(asleep));
        }
      }

      // Two-factor gate: accounts with 2FA enabled must supply a valid TOTP
      // code. Accounts without 2FA (the default) pass straight through.
      let method: SignInMethod = "password";
      let newDevice: { token: string; expiresAt: Date } | null = null;
      // A trusted browser (ADR-079) skips the code — the password was
      // already checked above. Without a code, an invalid or expired token
      // falls through to the normal two-step prompt.
      if (user.twoFactorEnabled && !twoFactorCode && await useTrustedDevice(user.id, trustedDeviceToken)) {
        method = "trusted_device";
      } else if (user.twoFactorEnabled) {
        // Reserve an account attempt before checking the factor, so concurrent
        // valid-password guesses cannot race past the account budget. Missing
        // codes remain a prompt; a successful sign-in clears this counter.
        if (twoFactorCode) {
          const attempt = await recordLoginFail(email);
          if (!Number.isSafeInteger(attempt.count) || attempt.count < 1) {
            res.setHeader("Retry-After", "10");
            throw new ApiError(ErrorCodes.INTERNAL_SERVER_ERROR, 503, "Sign-in verification is temporarily unavailable. Please try again shortly.");
          }
          if (attempt.count > throttleCfg.max) {
            throw new ApiError(ErrorCodes.TOO_MANY_REQUESTS, 429, "Too many verification attempts. Please try again later.");
          }
        }
        const codeValid = twoFactorCode
          ? await verifyUserToken(user.id, twoFactorCode)
          : false;
        const gate = gateTwoFactor(true, twoFactorCode, codeValid);
        if (gate === "invalid_code") {
          await recordLoginEvent({ userId: user.id, tenantId: user.tenantId, ok: false, method: "password_2fa", reason: "two_factor", req });
        }
        if (gate === "ok") {
          method = "password_2fa";
          if (rememberDevice) newDevice = await createTrustedDevice(user.id, req.get("user-agent"));
        }
        if (gate !== "ok") {
          void recordLoginFailureSignal({
            ipAddress: meta.ipAddress,
            reason: "TWO_FACTOR",
            userAgent: meta.userAgent,
          }).catch(() => undefined);
          // Email-OTP method: when no code was supplied, mail one now so the
          // client can resubmit. No-op for TOTP (the authenticator app has it).
          if (gate === "code_required") await maybeSendLoginOtp(user.id);
          throw new ApiError(
            ErrorCodes.TWO_FACTOR_REQUIRED,
            401,
            gate === "code_required"
              ? "Two-factor authentication code required."
              : "Invalid two-factor code.",
          );
        }
      }

      const tokens = await issueTokens(
        user.id,
        user.role as UserRole,
        user.tenantId,
        user.authSessionVersion,
      );

      // Successful login — clear the throttle counter so the next typo
      // doesn't start halfway to lockout.
      await clearLoginFails(email);

      const loginAt = new Date();
      await prisma.user.update({
        where: { id: user.id },
        data: { lastLoginAt: loginAt },
      });
      await recordLoginEvent({ userId: user.id, tenantId: user.tenantId, ok: true, method, req });

      if (user.tenantId) {
        await logAudit({
          tenantId: user.tenantId,
          userId: user.id,
          action: "LOGIN",
          resource: "User",
          resourceId: user.id,
          ...meta,
        });
        // A paid, explicitly opted-in alert. Fire after authentication succeeds;
        // Meta/billing outages must never prevent the user from signing in.
        void notifyLogin({
          userId: user.id,
          tenantId: user.tenantId,
          referenceId: `${user.id}:${loginAt.getTime()}`,
          name: user.name,
          at: loginAt,
          ipAddress: meta.ipAddress,
        }).catch((error) =>
          console.warn("[whatsapp-notification] login alert failed", error),
        );
      }

      res.json({
        success: true,
        data: {
          ...tokens,
          user: toPublicUser(user),
          ...(newDevice ? { trustedDevice: { token: newDevice.token, expiresAt: newDevice.expiresAt.toISOString() } } : {}),
        },
      });
    } catch (err) {
      next(err);
    } finally {
      activePasswordLogins -= 1;
    }
  },
);

// ----------------------------------------------------------------------------
// POST /api/v1/auth/refresh
// ----------------------------------------------------------------------------

router.post(
  "/refresh",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { refreshToken } = parseBody(refreshSchema, req.body);
      const payload = authService.verifyRefreshToken(refreshToken);

      if (await isRefreshTokenBlacklisted(payload.jti)) {
        throw new ApiError(
          ErrorCodes.TOKEN_REVOKED,
          401,
          "Refresh token has been revoked.",
        );
      }
      if (!(await isRefreshTokenActive(payload.jti))) {
        throw new ApiError(
          ErrorCodes.TOKEN_REVOKED,
          401,
          "Refresh token is no longer active.",
        );
      }

      const user = await prisma.user.findUnique({
        where: { id: payload.userId },
        include: { customRole: { select: { tenantId: true, sessionHours: true } } },
      });
      if (!user || user.status !== UserStatus.ACTIVE) {
        throw new ApiError(
          ErrorCodes.UNAUTHORIZED,
          401,
          "User no longer active.",
        );
      }
      const authSessionVersion = payload.authSessionVersion ?? 0;
      if (authSessionVersion !== (user.authSessionVersion ?? 0)) {
        throw new ApiError(ErrorCodes.TOKEN_REVOKED, 401, "Refresh token has been revoked.");
      }
      const site = getCustomerWebOrigin(req);
      await assertCustomerOriginTenant(site, user.tenantId);
      // Session length from the member's custom role (ADR-087). Tokens from
      // before this change have no start time; their issue time stands in.
      const sessionStartedAt = payload.ss ?? (payload.iat ? payload.iat * 1000 : Date.now());
      const role = user.customRole;
      if (
        role && role.tenantId === user.tenantId &&
        (user.role === UserRole.TEAM_LEAD || user.role === UserRole.AGENT) &&
        sessionOverLimit(sessionStartedAt, role.sessionHours)
      ) {
        await revokeRefreshToken(payload.jti);
        throw new ApiError(ErrorCodes.TOKEN_EXPIRED, 401, `Your role signs you out after ${role.sessionHours} hours. Please sign in again.`);
      }
      if (!site) {
        const asleep = await asleepPartnerForOrigin(req.get("origin"));
        if (asleep && user.tenantId !== asleep.id) {
          throw new ApiError(ErrorCodes.FORBIDDEN, 403, pausedMessage(asleep));
        }
      }

      await revokeRefreshToken(payload.jti);
      const tokens = await issueTokens(
        user.id,
        user.role as UserRole,
        user.tenantId,
        authSessionVersion,
        sessionStartedAt,
      );

      res.json({ success: true, data: tokens });
    } catch (err) {
      next(err);
    }
  },
);

// ----------------------------------------------------------------------------
// POST /api/v1/auth/logout
// ----------------------------------------------------------------------------

router.post(
  "/logout",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const refreshToken = (req.body as { refreshToken?: string })
        ?.refreshToken;
      if (refreshToken) {
        try {
          const payload = authService.verifyRefreshToken(refreshToken);
          await revokeRefreshToken(payload.jti);
          // Drop the cached auth context so a stolen access token can't keep
          // riding the cache TTL after logout.
          await invalidateAuthContext(payload.userId);
        } catch {
          // already invalid — silently succeed
        }
      }
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },
);

// ----------------------------------------------------------------------------
// POST /api/v1/auth/request-password-reset
// ----------------------------------------------------------------------------

router.post(
  "/request-password-reset",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { email } = parseBody(requestResetSchema, req.body);
      const site = getCustomerWebOrigin(req);
      const user = await prisma.user.findFirst({
        where: { email: email.toLowerCase(), ...(site ? { tenant: customerOriginTenantWhere(site) } : {}) },
      });

      if (user) {
        const { raw, hash } = authService.generateUrlSafeToken();
        await prisma.passwordResetToken.create({
          data: {
            userId: user.id,
            tenantId: user.tenantId,
            tokenHash: hash,
            expiresAt: new Date(Date.now() + 30 * 60 * 1000),
          },
        });
        const partner = site?.partnerPortal ? await partnerForOrigin(req.get("origin")) : null;
        const brand = partner?.branding?.brandName || partner?.name;
        const resetOrigin = partner ? new URL(req.get("origin")!).origin : loginWebOrigin();
        const resetUrl = `${resetOrigin}/reset-password?token=${raw}`;
        await sendEmail({
          ...buildPasswordResetEmail(user.email, resetUrl, brand),
          authentication: true,
          ...(partner && { tenantId: user.tenantId ?? undefined, brandedAuthentication: true }),
        }).catch(() => {
          console.warn("[auth] Password reset email delivery was unavailable.");
        });
        if (user.tenantId) {
          await logAudit({
            tenantId: user.tenantId,
            userId: user.id,
            action: "PASSWORD_RESET_REQUEST",
            resource: "User",
            resourceId: user.id,
            ...extractRequestMeta(req),
          });
        }
      }

      // Always succeed — never reveal whether email exists
      res.json({
        success: true,
        data: { message: "If an account exists, a reset link has been sent." },
      });
    } catch (err) {
      next(err);
    }
  },
);

// ----------------------------------------------------------------------------
// POST /api/v1/auth/reset-password
// ----------------------------------------------------------------------------

router.post(
  "/reset-password",
  (req: Request, res: Response, next: NextFunction) => {
    if (typeof req.body?.token === "string" && (isResellerSetupToken(req.body.token) || isWhiteLabelSetupToken(req.body.token))) {
      return resellerActivationLimit(req, res, next);
    }
    return next();
  },
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { token, newPassword } = parseBody(resetSchema, req.body);
      const resellerSetup = isResellerSetupToken(token);
      if (resellerSetup || isWhiteLabelSetupToken(token)) {
        if (getCustomerWebOrigin(req)) throw invalidPasswordResetLink();
        const activate = resellerSetup ? activateResellerRegistration : activateWhiteLabelRegistration;
        await activate(token, newPassword, extractRequestMeta(req));
        res.json({ success: true, data: { message: resellerSetup
          ? "Reseller account activated. You can now sign in."
          : "White-label account activated. Sign in to fund the wallet and pay for your plan." } });
        return;
      }
      const hash = authService.hashOpaqueToken(token);

      const record = await prisma.passwordResetToken.findUnique({
        where: { tokenHash: hash },
      });

      if (!record || record.usedAt || record.expiresAt < new Date()) {
        throw invalidPasswordResetLink();
      }
      await assertCustomerOriginTenant(getCustomerWebOrigin(req), record.tenantId);

      const passwordHash = await authService.hashPassword(newPassword);
      const revokedVersion = await prisma.$transaction(async (tx) => {
        const now = new Date();
        const userScope = { id: record.userId, tenantId: record.tenantId };
        const resetUser = await tx.user.findUnique({
          where: userScope,
          select: { status: true, emailVerified: true, authSessionVersion: true },
        });
        if (!resetUser) throw invalidPasswordResetLink();

        const claimed = await tx.passwordResetToken.updateMany({
          where: {
            id: record.id,
            userId: record.userId,
            tenantId: record.tenantId,
            usedAt: null,
            expiresAt: { gt: now },
          },
          data: { usedAt: now },
        });
        if (claimed.count !== 1) throw invalidPasswordResetLink();

        // For invited teammates, receiving the reset link also proves email ownership.
        const pendingVerification = resetUser.status === UserStatus.PENDING_EMAIL_VERIFICATION;
        const authSessionVersion = resetUser.authSessionVersion;
        const changed = await tx.user.updateMany({
          where: { ...userScope, status: resetUser.status, authSessionVersion },
          data: {
            password: passwordHash,
            authSessionVersion: { increment: 1 },
            status: pendingVerification ? UserStatus.ACTIVE : undefined,
            emailVerified: pendingVerification && !resetUser.emailVerified ? now : undefined,
          },
        });
        if (changed.count !== 1) throw invalidPasswordResetLink();
        return authSessionVersion;
      });

      disconnectAccountSessionVersion(record.userId, revokedVersion);
      // Drop cached auth context so the next request re-validates, and stop
      // trusting this user's browsers for two-step sign-in (ADR-079).
      await invalidateAuthContext(record.userId);
      await clearTrustedDevices(record.userId);

      if (record.tenantId) {
        await logAudit({
          tenantId: record.tenantId,
          userId: record.userId,
          action: "PASSWORD_RESET_COMPLETE",
          resource: "User",
          resourceId: record.userId,
          ...extractRequestMeta(req),
        });
      }

      res.json({
        success: true,
        data: { message: "Password updated. You can now log in." },
      });
    } catch (err) {
      next(err);
    }
  },
);

// ----------------------------------------------------------------------------
// POST /api/v1/auth/verify-email
// ----------------------------------------------------------------------------

router.post(
  "/verify-email",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { token } = parseBody(verifyEmailSchema, req.body);
      const hash = authService.hashOpaqueToken(token);

      const record = await prisma.emailVerificationToken.findUnique({
        where: { tokenHash: hash },
      });

      if (!record || record.usedAt || record.expiresAt < new Date()) {
        throw new ApiError(
          ErrorCodes.UNAUTHORIZED,
          401,
          "Verification link is invalid or expired.",
        );
      }
      await assertCustomerOriginTenant(getCustomerWebOrigin(req), record.tenantId);

      const now = new Date();
      await prisma.$transaction(async (tx) => {
        const claimed = await tx.emailVerificationToken.updateMany({
          where: { id: record.id, usedAt: null, expiresAt: { gt: now } },
          data: { usedAt: now },
        });
        if (claimed.count !== 1) {
          throw new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Verification link is invalid or expired.");
        }
        const activated = await tx.user.updateMany({
          where: { id: record.userId, tenantId: record.tenantId, status: UserStatus.PENDING_EMAIL_VERIFICATION },
          data: {
            emailVerified: now,
            status: UserStatus.ACTIVE,
          },
        });
        if (activated.count !== 1) {
          throw new ApiError(ErrorCodes.CONFLICT, 409, "This account can no longer be verified with this link.");
        }
      });

      if (record.tenantId) {
        await logAudit({
          tenantId: record.tenantId,
          userId: record.userId,
          action: "EMAIL_VERIFIED",
          resource: "User",
          resourceId: record.userId,
          ...extractRequestMeta(req),
        });
      }

      // Welcome email — fire-and-forget so a transient SMTP hiccup
      // doesn't block the operator from logging in. Failed sends are
      // logged by sendEmail itself.
      void (async () => {
        try {
          const user = await prisma.user.findUnique({
            where: { id: record.userId },
            select: {
              email: true,
              name: true,
              tenant: { select: { name: true } },
            },
          });
          if (user?.tenant) {
            await sendEmail(
              buildWelcomeEmail({
                to: user.email,
                recipientName: user.name?.split(" ")[0] || "there",
                tenantName: user.tenant.name,
                appUrl: await getWebUrl(),
              }),
            );
          }
        } catch (err) {
          console.warn("[auth] welcome email failed (non-fatal):", err);
        }
      })();

      res.json({
        success: true,
        data: { message: "Email verified. You can now log in." },
      });
    } catch (err) {
      next(err);
    }
  },
);

// ----------------------------------------------------------------------------
// GET /api/v1/auth/me — current user
// ----------------------------------------------------------------------------

router.get(
  "/me",
  requireAuth,
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const user = await prisma.user.findUnique({
        where: { id: req.userId! },
      });
      if (!user) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "User not found.");
      }
      // Resolve features lazily so /me stays light for SUPER_ADMIN (no tenant).
      let features: Record<string, boolean> | undefined;
      let products: Record<string, boolean> | undefined;
      let productAccess:
        | Array<{
            key: string;
            name: string;
            category: string;
            routeHref: string | null;
            featureKey: string | null;
            enabled: boolean;
            limits: unknown | null;
          }>
        | undefined;
      if (user.tenantId) {
        const { getTenantFeatures } =
          await import("../services/features.service");
        const { listTenantProductAccess } =
          await import("../services/productAccess.service");
        const [resolvedFeatures, resolvedProducts] = await Promise.all([
          getTenantFeatures(user.tenantId),
          listTenantProductAccess(user.tenantId),
        ]);
        features = resolvedFeatures;
        products = Object.fromEntries(
          resolvedProducts.map((product) => [product.key, product.enabled]),
        );
        productAccess = resolvedProducts.map((product) => ({
          key: product.key,
          name: product.name,
          category: product.category,
          routeHref: product.routeHref,
          featureKey: product.featureKey,
          enabled: product.enabled,
          limits: product.limits,
        }));
      }
      res.json({
        success: true,
        data: {
          user: toPublicUser(user), products, productAccess,
          // A role without CRM access sees no CRM pages (ADR-173).
          features: req.customRole?.crmScope === "none" ? { ...features, crm: false } : features,
          // Custom role rules (ADR-073) so the app can hide what this member can't use.
          access: req.customRole ?? null,
          // Set when the partner that sold this account is paused: reads work, changes are refused.
          readOnlyReason: user.tenantId && (await prisma.tenant.findFirst({
            where: { id: user.tenantId, parentTenant: { status: { not: "ACTIVE" } } }, select: { id: true },
          })) ? PARTNER_PAUSED_MESSAGE : null,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
