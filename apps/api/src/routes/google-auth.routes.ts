// ============================================================================
// "Sign in with Google" (SSO) — public routes. /start redirects to Google's
// consent screen; /callback exchanges the code, finds an EXISTING user by the
// verified email (link-only — no auto-provisioning), issues our tokens, and
// redirects back to the web app with them in the URL fragment. /enabled lets
// the login page decide whether to show the button.
// ============================================================================

import { Router, Request, Response, NextFunction } from "express";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, UserRole, UserStatus } from "@nexaflow/shared";
import { logAudit, extractRequestMeta } from "../services/audit.service";
import {
  getActiveGoogleLoginCreds,
  isGoogleLoginEnabled,
  makeLoginState,
  checkLoginState,
  buildGoogleLoginUrl,
  getLoginRedirectUri,
  exchangeCodeForGoogleUser,
  isEmailDomainAllowed,
  issueTokensForUser,
  makePendingTwoFactorToken,
  readPendingTwoFactorToken,
} from "../services/googleLogin.service";
import { verifyUserToken, maybeSendLoginOtp } from "../services/twoFactor.service";

const router = Router();

const webBase = (): string =>
  (process.env.WEB_URL || process.env.WEB_BASE_URL || "http://localhost:3000").replace(/\/+$/, "");

const loginError = (res: Response, code: string): void => {
  res.redirect(`${webBase()}/login?error=${encodeURIComponent(code)}`);
};

router.get("/enabled", async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: { enabled: await isGoogleLoginEnabled() } });
  } catch (err) {
    next(err);
  }
});

router.get("/start", async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const creds = await getActiveGoogleLoginCreds();
    if (!creds) return loginError(res, "google_disabled");
    const url = buildGoogleLoginUrl({
      clientId: creds.clientId,
      redirectUri: getLoginRedirectUri(),
      state: makeLoginState(),
    });
    return res.redirect(url);
  } catch (err) {
    next(err);
  }
});

router.get("/callback", async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (req.query.error) return loginError(res, "google_denied");
    const code = typeof req.query.code === "string" ? req.query.code : "";
    const state = typeof req.query.state === "string" ? req.query.state : "";
    if (!code || !checkLoginState(state)) return loginError(res, "google_state");

    const creds = await getActiveGoogleLoginCreds();
    if (!creds) return loginError(res, "google_disabled");

    const identity = await exchangeCodeForGoogleUser(code, creds, getLoginRedirectUri());
    if (!identity.emailVerified) return loginError(res, "google_unverified");
    if (!isEmailDomainAllowed(identity.email, creds.allowedDomains)) {
      return loginError(res, "google_domain");
    }

    const user = await prisma.user.findFirst({
      where: { email: identity.email, status: { not: UserStatus.DELETED } },
      select: {
        id: true,
        role: true,
        tenantId: true,
        status: true,
        twoFactorEnabled: true,
        twoFactorMethod: true,
      },
    });
    if (!user) return loginError(res, "google_no_account");
    if (user.status === UserStatus.SUSPENDED) return loginError(res, "account_suspended");

    // Google verified the email — clear a pending local verification.
    if (user.status === UserStatus.PENDING_EMAIL_VERIFICATION) {
      await prisma.user.update({
        where: { id: user.id },
        data: { status: UserStatus.ACTIVE, emailVerified: new Date() },
      });
    }

    // Link (or refresh) the provider account record.
    await prisma.oAuthAccount.upsert({
      where: {
        provider_providerAccountId: { provider: "google", providerAccountId: identity.sub },
      },
      create: {
        userId: user.id,
        provider: "google",
        providerAccountId: identity.sub,
        email: identity.email,
        name: identity.name,
        image: identity.picture,
      },
      update: {
        userId: user.id,
        email: identity.email,
        name: identity.name,
        image: identity.picture,
      },
    });

    // Second-factor gate: a 2FA-enabled account must clear its second factor
    // before we issue session tokens. Hand off to the SSO 2FA challenge with a
    // short-lived pending token (which alone authorizes nothing).
    if (user.twoFactorEnabled) {
      await maybeSendLoginOtp(user.id); // emails a code for the EMAIL method; no-op for TOTP
      const challenge = new URLSearchParams({
        pending: makePendingTwoFactorToken(user.id),
        method: user.twoFactorMethod,
      });
      return res.redirect(`${webBase()}/login/2fa#${challenge.toString()}`);
    }

    const tokens = await issueTokensForUser(user.id, user.role as UserRole, user.tenantId);
    await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    if (user.tenantId) {
      await logAudit({
        tenantId: user.tenantId,
        userId: user.id,
        action: "LOGIN",
        resource: "User",
        resourceId: user.id,
        ...extractRequestMeta(req),
      });
    }

    // Tokens go in the fragment (never sent to a server, kept out of logs).
    const frag = new URLSearchParams({
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiresIn: String(tokens.expiresIn),
    });
    return res.redirect(`${webBase()}/auth/google/callback#${frag.toString()}`);
  } catch (err) {
    next(err);
  }
});

// Complete SSO sign-in for a 2FA-enabled user: verify the second factor
// (TOTP / email OTP / recovery code) against the pending token, then issue real
// session tokens. Public — the short-lived pending token is the authorization.
router.post("/2fa-verify", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const pendingToken = typeof req.body?.pendingToken === "string" ? req.body.pendingToken : "";
    const code = typeof req.body?.code === "string" ? req.body.code : "";
    const userId = readPendingTwoFactorToken(pendingToken);
    if (!userId) {
      throw new ApiError(
        ErrorCodes.INVALID_CREDENTIALS,
        401,
        "Your sign-in session expired. Please sign in again.",
      );
    }
    if (!(await verifyUserToken(userId, code))) {
      throw new ApiError(ErrorCodes.INVALID_CREDENTIALS, 401, "Invalid verification code.");
    }
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, tenantId: true, status: true },
    });
    if (!user || user.status === UserStatus.DELETED || user.status === UserStatus.SUSPENDED) {
      throw new ApiError(ErrorCodes.INVALID_CREDENTIALS, 401, "Unable to complete sign-in.");
    }
    const tokens = await issueTokensForUser(user.id, user.role as UserRole, user.tenantId);
    await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    if (user.tenantId) {
      await logAudit({
        tenantId: user.tenantId,
        userId: user.id,
        action: "LOGIN",
        resource: "User",
        resourceId: user.id,
        ...extractRequestMeta(req),
      });
    }
    res.json({ success: true, data: tokens });
  } catch (err) {
    next(err);
  }
});

// Resend the email OTP during SSO 2FA (no-op for TOTP). The pending token authorizes it.
router.post("/2fa-resend", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = readPendingTwoFactorToken(
      typeof req.body?.pendingToken === "string" ? req.body.pendingToken : "",
    );
    if (!userId) {
      throw new ApiError(
        ErrorCodes.INVALID_CREDENTIALS,
        401,
        "Your sign-in session expired. Please sign in again.",
      );
    }
    await maybeSendLoginOtp(userId);
    res.json({ success: true, data: { sent: true } });
  } catch (err) {
    next(err);
  }
});

export default router;
