import { Router, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { prisma } from "@nexaflow/db";
import {
  ApiError,
  ErrorCodes,
  UserRole,
  UserStatus,
  TenantType,
  TenantStatus,
  AuthTokens,
  AuthUserPublic,
  PlanName,
  SubscriptionStatus,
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
import { requireAuth, RequestWithAuth } from "../middleware/auth";
import {
  gateTwoFactor,
  verifyUserToken,
  maybeSendLoginOtp,
} from "../services/twoFactor.service";
import { notifyLogin } from "../services/whatsappNotification.service";
import { recordLoginFailureSignal } from "../services/securitySignal.service";
import { loginWebOrigin, signupWebOrigin } from "../lib/webOrigins";
import { captureException } from "../lib/observability";

const router = Router();

// ----------------------------------------------------------------------------
// Validation schemas
// ----------------------------------------------------------------------------

const loginSchema = z.object({
  email: z.string().email("Invalid email address"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  // Optional TOTP code; required only when the account has 2FA enabled.
  twoFactorCode: z.string().trim().max(32).optional(),
});

const signupSchema = z.object({
  email: z.string().email("Invalid email address"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  name: z.string().min(1, "Name is required").max(120),
  companyName: z.string().min(1, "Company name is required").max(120),
  selectedPlanName: z.string().trim().min(1).max(80).optional(),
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

function toPublicUser(u: {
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
): Promise<AuthTokens> {
  const accessToken = authService.generateAccessToken(
    userId,
    role,
    tenantId ?? undefined,
  );
  const { token: refreshToken, jti } = authService.generateRefreshToken(userId);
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
    const detail = result.error.errors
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
  requestedPlan?: PlanName | null,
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
  const verifyUrl = `${signupWebOrigin()}/verify-email?${params}`;
  const email = buildVerifyEmailEmail(user.email, verifyUrl);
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

function planPeriodEnd(start: Date, billingCycle: string): Date {
  const end = new Date(start);
  if (billingCycle.toLowerCase().includes("annual")) {
    end.setFullYear(end.getFullYear() + 1);
    return end;
  }
  end.setMonth(end.getMonth() + 1);
  return end;
}

function normalizeRequestedPlanName(
  value: string | undefined,
): PlanName | null {
  if (!value) return null;
  const normalized = value
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_");
  return Object.values(PlanName).includes(normalized as PlanName)
    ? (normalized as PlanName)
    : null;
}

async function recoverSignupPlanIntent(user: { id: string; tenantId: string | null }): Promise<PlanName | null> {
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
      const { email, password, name, companyName, selectedPlanName } =
        parseBody(signupSchema, req.body);

      const existing = await prisma.user.findFirst({
        where: { email: email.toLowerCase() },
      });
      if (existing) {
        if (
          existing.status === UserStatus.PENDING_EMAIL_VERIFICATION &&
          existing.tenantId
        ) {
          const planIntent = normalizeRequestedPlanName(selectedPlanName)
            ?? await recoverSignupPlanIntent(existing);
          await sendFreshVerificationEmail(existing, planIntent);
          res.status(200).json({
            success: true,
            data: {
              user: toPublicUser(existing),
              message:
                "Account already exists but is not verified. We sent a fresh verification link.",
            },
          });
          return;
        }
        throw new ApiError(
          ErrorCodes.CONFLICT,
          409,
          "An account with this email already exists.",
        );
      }

      const passwordHash = await authService.hashPassword(password);

      const { tenant, user, freePlan, requestedPlan, subscription } =
        await prisma.$transaction(async (tx) => {
          const freePlan = await tx.plan.findFirst({
            where: { name: PlanName.STARTER, priceInPaisa: 0 },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          });
          if (!freePlan) {
            throw new ApiError(
              ErrorCodes.INTERNAL_SERVER_ERROR,
              503,
              "Free account signup is temporarily unavailable.",
            );
          }
          const requestedPlanEnum =
            normalizeRequestedPlanName(selectedPlanName);
          const requestedPlan = selectedPlanName
            ? await tx.plan.findFirst({
                where: {
                  OR: [
                    { id: selectedPlanName },
                    ...(requestedPlanEnum ? [{ name: requestedPlanEnum }] : []),
                    {
                      displayName: {
                        equals: selectedPlanName,
                        mode: "insensitive",
                      },
                    },
                  ],
                },
              })
            : null;

          const tenant = await tx.tenant.create({
            data: {
              name: companyName,
              type: TenantType.DIRECT,
              status: TenantStatus.ACTIVE,
              messageQuotaPerMonth: freePlan.messageQuota,
              contactLimit: freePlan.contactLimit,
              agentLimit: freePlan.agentLimit,
              aiCreditsPerMonth: freePlan.aiCreditsPerMonth,
              campaignLimit: freePlan.campaignLimit,
            },
          });
          const user = await tx.user.create({
            data: {
              email: email.toLowerCase(),
              name,
              password: passwordHash,
              role: UserRole.BUSINESS_ADMIN,
              status: UserStatus.PENDING_EMAIL_VERIFICATION,
              tenantId: tenant.id,
            },
          });
          const subscriptionStart = new Date();
          const subscription = await tx.subscription.create({
            data: {
              tenantId: tenant.id,
              planId: freePlan.id,
              status: SubscriptionStatus.ACTIVE,
              currentPeriodStart: subscriptionStart,
              currentPeriodEnd: planPeriodEnd(subscriptionStart, freePlan.billingCycle),
            },
          });
          return { tenant, user, freePlan, requestedPlan, subscription };
        });

      const meta = extractRequestMeta(req);
      await logAudit({
        tenantId: tenant.id,
        userId: user.id,
        action: "SIGNUP",
        resource: "User",
        resourceId: user.id,
        newValues: {
          email: user.email,
          role: user.role,
          requestedPlan: requestedPlan?.name ?? selectedPlanName ?? null,
          selectedPlan: {
            id: freePlan.id,
            name: freePlan.name,
            displayName: freePlan.displayName,
          },
          subscriptionId: subscription.id,
        },
        ...meta,
      });

      await sendFreshVerificationEmail(user, normalizeRequestedPlanName(requestedPlan?.name));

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
      const user = await prisma.user.findFirst({
        where: { email: email.toLowerCase() },
      });

      if (user?.status === UserStatus.PENDING_EMAIL_VERIFICATION) {
        await sendFreshVerificationEmail(user, await recoverSignupPlanIntent(user));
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

router.post(
  "/login",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { email, password, twoFactorCode } = parseBody(
        loginSchema,
        req.body,
      );
      const meta = extractRequestMeta(req);

      // Per-account throttle (T-091). Pre-check before the bcrypt call so we
      // refuse to burn CPU on a locked-out address.
      const throttleCfg = getLoginThrottleConfig();
      const existingFails = await getLoginFailCount(email);
      if (existingFails >= throttleCfg.max) {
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
        where: { email: email.toLowerCase() },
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

      // Two-factor gate: accounts with 2FA enabled must supply a valid TOTP
      // code. Accounts without 2FA (the default) pass straight through.
      if (user.twoFactorEnabled) {
        const codeValid = twoFactorCode
          ? await verifyUserToken(user.id, twoFactorCode)
          : false;
        const gate = gateTwoFactor(true, twoFactorCode, codeValid);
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
      );

      // Successful login — clear the throttle counter so the next typo
      // doesn't start halfway to lockout.
      await clearLoginFails(email);

      const loginAt = new Date();
      await prisma.user.update({
        where: { id: user.id },
        data: { lastLoginAt: loginAt },
      });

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
        data: { ...tokens, user: toPublicUser(user) },
      });
    } catch (err) {
      next(err);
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
      });
      if (!user || user.status !== UserStatus.ACTIVE) {
        throw new ApiError(
          ErrorCodes.UNAUTHORIZED,
          401,
          "User no longer active.",
        );
      }

      await revokeRefreshToken(payload.jti);
      const tokens = await issueTokens(
        user.id,
        user.role as UserRole,
        user.tenantId,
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
      const user = await prisma.user.findFirst({
        where: { email: email.toLowerCase() },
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
        const resetUrl = `${loginWebOrigin()}/reset-password?token=${raw}`;
        await sendEmail({ ...buildPasswordResetEmail(user.email, resetUrl), authentication: true }).catch(() => {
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
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { token, newPassword } = parseBody(resetSchema, req.body);
      const hash = authService.hashOpaqueToken(token);

      const record = await prisma.passwordResetToken.findUnique({
        where: { tokenHash: hash },
      });

      if (!record || record.usedAt || record.expiresAt < new Date()) {
        throw invalidPasswordResetLink();
      }

      const passwordHash = await authService.hashPassword(newPassword);
      await prisma.$transaction(async (tx) => {
        const now = new Date();
        const userScope = { id: record.userId, tenantId: record.tenantId };
        const resetUser = await tx.user.findUnique({
          where: userScope,
          select: { status: true, emailVerified: true },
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
        const changed = await tx.user.updateMany({
          where: { ...userScope, status: resetUser.status },
          data: {
            password: passwordHash,
            status: pendingVerification ? UserStatus.ACTIVE : undefined,
            emailVerified: pendingVerification && !resetUser.emailVerified ? now : undefined,
          },
        });
        if (changed.count !== 1) throw invalidPasswordResetLink();
      });

      // Drop cached auth context so the next request re-validates.
      await invalidateAuthContext(record.userId);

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
        data: { user: toPublicUser(user), features, products, productAccess },
      });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
