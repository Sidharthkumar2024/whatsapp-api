import { recordLoginEvent } from "../services/signInSecurity.service";
import { Router, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, TenantStatus, UserRole, UserStatus } from "@nexaflow/shared";
import { requireAuth, RequestWithAuth } from "../middleware/auth";
import { getSplitWebOrigins, loginWebOrigin, signupWebOrigin, splitBrowserNamespace, splitOriginsEnabled, workspaceWebOrigin } from "../lib/webOrigins";
import { logAudit, extractRequestMeta } from "../services/audit.service";
import { authService } from "../services/auth.service";
import { CONFIRMED_GOOGLE_PROVIDER } from "../services/connectedAccounts.service";
import { provisionDirectWorkspace } from "../services/directSignup.service";
import { buildWelcomeEmail, sendEmail } from "../services/email.service";
import {
  clearLoginFails,
  getLoginFailCount,
  getLoginThrottleConfig,
  getRedis,
  recordLoginFail,
} from "../lib/redis";
import {
  buildGoogleLoginUrl,
  exchangeCodeForGoogleUser,
  getActiveGoogleLoginCreds,
  getLoginRedirectUri,
  googleLoginProof,
  type GoogleIdentity,
  isEmailDomainAllowed,
  isGoogleAuthoritativeEmail,
  isGoogleLoginEnabled,
  issueTokensForUser,
  newGoogleLoginSecret,
  readGoogleLoginStep,
  saveGoogleLoginStep,
} from "../services/googleLogin.service";
import { verifyUserToken, maybeSendLoginOtp } from "../services/twoFactor.service";
import { notifyLogin } from "../services/whatsappNotification.service";

const router = Router();
const opaque = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const linkInput = z.object({ password: z.string().min(1).max(1024), challenge: opaque });

const authApi = () => getLoginRedirectUri().replace(/\/callback$/, "");
const hostedHandoffCookie = (signup = false) =>
  `__Host-${splitBrowserNamespace() ?? "nextedly"}-google-${signup ? "signup" : "handoff"}`;
const hostedHandoffOptions = { secure: true, httpOnly: true, sameSite: "strict" as const, path: "/" };
const GOOGLE_SIGNUP_TTL = 10 * 60;
const googleSignupEnabled = () => process.env.GOOGLE_SIGNUP_ENABLED === "true";

const accountSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  tenantId: true,
  tenant: { select: { status: true } },
  status: true,
  authSessionVersion: true,
  twoFactorEnabled: true,
  twoFactorMethod: true,
} as const;

interface LinkAccount {
  userId: string;
  tenantId: string | null;
  passwordProof: string;
}

type Purpose = { link?: LinkAccount; signup?: true; handoffChallenge: string };
type GoogleFlow = Purpose & { clientId: string; nonce: string; verifier: string };
type LinkFlow = { link: LinkAccount; handoffChallenge: string };
interface ConfirmedIdentity {
  sub: string;
  userId: string;
}
type SignupProof = { identity: GoogleIdentity; clientId: string };

function activeAccount(user: { status: string; tenantId: string | null; tenant: { status: string } | null }) {
  return user.status === UserStatus.ACTIVE &&
    (user.tenantId === null || user.tenant?.status === TenantStatus.ACTIVE);
}

function flowCookie() {
  const secure = getLoginRedirectUri().startsWith("https:");
  return {
    name: secure ? "__Host-nx_google_flow" : "nx_google_flow",
    options: { httpOnly: true, sameSite: "lax" as const, secure, path: "/" },
  };
}

function cookieSecret(req: Request, name: string): string {
  const matches = (req.headers.cookie ?? "").split(";").map((part) => part.trim())
    .filter((part) => part.startsWith(`${name}=`));
  return matches.length === 1 ? matches[0].slice(name.length + 1) : "";
}

function loginError(res: Response, code: string, flow?: Pick<Purpose, "signup" | "link">): void {
  if (flow?.signup) {
    res.redirect(`${signupWebOrigin()}/signup?error=${code}`);
    return;
  }
  const target = flow?.link ? "/security?google=" : "/login?error=";
  res.redirect(`${flow?.link ? workspaceWebOrigin() : loginWebOrigin()}${target}${code}`);
}

function redirectHandoff(res: Response, ticket: string, mode: "login" | "link" | "signup"): void {
  const callback = `${mode === "link" ? workspaceWebOrigin() : loginWebOrigin()}/auth/google/callback`;
  const marker = mode === "login" ? {} : { [mode]: "1" };
  if (splitOriginsEnabled()) {
    const maxAge = (mode === "signup" ? GOOGLE_SIGNUP_TTL : 60) * 1_000;
    res.cookie(hostedHandoffCookie(mode === "signup"), ticket, { ...hostedHandoffOptions, maxAge });
    res.redirect(`${callback}${mode === "login" ? "" : `?${new URLSearchParams(marker)}`}`);
    return;
  }
  res.redirect(`${callback}#${new URLSearchParams({ ticket, ...marker })}`);
}

router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  res.set("Referrer-Policy", "no-referrer");
  const origins = getSplitWebOrigins();
  if (origins && req.hostname !== new URL(origins.api).hostname) {
    return next(new ApiError(ErrorCodes.FORBIDDEN, 403, "Google sign-in must use the platform API host."));
  }
  next();
});

router.get("/enabled", async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const enabled = await isGoogleLoginEnabled();
    res.json({
      success: true,
      data: {
        enabled, startUrl: authApi(),
        webOrigin: new URL(loginWebOrigin()).origin, linkOrigin: new URL(workspaceWebOrigin()).origin,
        signupEnabled: enabled && googleSignupEnabled(), signupOrigin: new URL(signupWebOrigin()).origin,
      },
    });
  } catch (err) {
    next(err);
  }
});

async function startGoogleFlow(res: Response, purpose: Purpose) {
  const creds = await getActiveGoogleLoginCreds();
  if (!creds) return loginError(res, "google_disabled", purpose);
  const state = newGoogleLoginSecret();
  const browserSecret = newGoogleLoginSecret();
  const nonce = newGoogleLoginSecret();
  const verifier = newGoogleLoginSecret();
  await saveGoogleLoginStep<GoogleFlow>("oauth", state + browserSecret, {
    ...purpose, clientId: creds.clientId, nonce, verifier,
  });
  const cookie = flowCookie();
  res.cookie(cookie.name, browserSecret, { ...cookie.options, maxAge: 10 * 60 * 1000 });
  res.redirect(303, buildGoogleLoginUrl({
    clientId: creds.clientId, redirectUri: getLoginRedirectUri(), state, nonce, verifier,
  }));
}

router.get("/start", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const challenge = opaque.safeParse(req.query.challenge);
    if (!challenge.success) return loginError(res, "google_state");
    await startGoogleFlow(res, { handoffChallenge: challenge.data });
  } catch (err) {
    next(err);
  }
});

router.get("/signup/start", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const challenge = opaque.safeParse(req.query.challenge);
    const purpose = { signup: true as const };
    if (!googleSignupEnabled()) return loginError(res, "google_signup_unavailable", purpose);
    if (!challenge.success) return loginError(res, "google_state", purpose);
    await startGoogleFlow(res, { ...purpose, handoffChallenge: challenge.data });
  } catch (err) {
    next(err);
  }
});

// The bearer-authenticated step binds the link to this exact user and tenant.
router.post("/link", requireAuth, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    if (splitOriginsEnabled() && req.get("Origin") !== workspaceWebOrigin()) {
      throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Open Security from your account.");
    }
    if (req.impersonating) {
      throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Connect Google from your own account.");
    }
    if (!await isGoogleLoginEnabled()) {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Google sign-in is unavailable.");
    }
    const { password, challenge } = linkInput.parse(req.body);
    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      select: { ...accountSelect, password: true },
    });
    if (!user || !activeAccount(user) || user.tenantId !== (req.tenantId ?? null)) {
      throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Your account is unavailable.");
    }
    if (await getLoginFailCount(user.email) >= getLoginThrottleConfig().max) {
      throw new ApiError(ErrorCodes.TOO_MANY_REQUESTS, 429, "Too many attempts. Please try again later.");
    }
    if (!await authService.comparePassword(password, user.password)) {
      await recordLoginFail(user.email);
      throw new ApiError(ErrorCodes.INVALID_CREDENTIALS, 401, "Your current password is incorrect.");
    }
    await clearLoginFails(user.email);
    const ticket = newGoogleLoginSecret();
    await saveGoogleLoginStep<LinkFlow>("link", ticket, {
      link: { userId: user.id, tenantId: user.tenantId, passwordProof: googleLoginProof(user.password) },
      handoffChallenge: challenge,
    }, 60);
    res.json({ success: true, data: { ticket, startUrl: `${authApi()}/link/start` } });
  } catch (err) {
    next(err);
  }
});

// A top-level form POST lets the API set the browser cookie even when its
// hostname differs from the web app. The short-lived ticket stays in the body.
router.post("/link/start", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const ticket = opaque.safeParse(req.body?.ticket);
    const flow = ticket.success ? await readGoogleLoginStep<LinkFlow>("link", ticket.data) : null;
    if (!flow) {
      res.redirect(303, `${workspaceWebOrigin()}/security?google=google_state`);
      return;
    }
    await startGoogleFlow(res, flow);
  } catch (err) {
    next(err);
  }
});

function findGoogleAccount(sub: string) {
  return prisma.oAuthAccount.findUnique({
    where: { provider_providerAccountId: { provider: CONFIRMED_GOOGLE_PROVIDER, providerAccountId: sub } },
    select: { user: { select: accountSelect } },
  });
}

router.get("/callback", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const state = opaque.safeParse(req.query.state);
    const cookie = flowCookie();
    const browserSecret = opaque.safeParse(cookieSecret(req, cookie.name));
    if (!state.success || !browserSecret.success) return loginError(res, "google_state");
    const flow = await readGoogleLoginStep<GoogleFlow>("oauth", state.data + browserSecret.data);
    if (!flow) return loginError(res, "google_state");
    res.clearCookie(cookie.name, cookie.options);
    if (req.query.error) return loginError(res, "google_denied", flow);
    if (flow.signup && !googleSignupEnabled()) return loginError(res, "google_signup_unavailable", flow);
    const code = typeof req.query.code === "string" ? req.query.code : "";
    if (!code || code.length > 2048) return loginError(res, "google_state", flow);

    const creds = await getActiveGoogleLoginCreds();
    if (!creds || creds.clientId !== flow.clientId) return loginError(res, "google_disabled", flow);
    let identity;
    try {
      identity = await exchangeCodeForGoogleUser(code, creds, getLoginRedirectUri(), flow.verifier, flow.nonce);
    } catch {
      return loginError(res, "google_verification_failed", flow);
    }
    if (!identity.emailVerified) return loginError(res, "google_unverified", flow);
    if (!isEmailDomainAllowed(identity.email, creds.allowedDomains)) return loginError(res, "google_domain", flow);

    const ticket = newGoogleLoginSecret();
    if (flow.link) {
      await saveGoogleLoginStep("link-complete", ticket + flow.handoffChallenge, {
        link: flow.link, identity,
      }, 60);
      redirectHandoff(res, ticket, "link");
      return;
    }
    if (flow.signup) {
      if (!isGoogleAuthoritativeEmail(identity)) return loginError(res, "google_email_challenge", flow);
      await saveGoogleLoginStep<SignupProof>("signup-handoff", ticket + flow.handoffChallenge, {
        identity, clientId: creds.clientId,
      }, GOOGLE_SIGNUP_TTL);
      redirectHandoff(res, ticket, "signup");
      return;
    }

    const account = await findGoogleAccount(identity.sub);
    if (!account || !activeAccount(account.user)) return loginError(res, "google_no_account", flow);
    await saveGoogleLoginStep<ConfirmedIdentity>("handoff", ticket + flow.handoffChallenge, {
      sub: identity.sub, userId: account.user.id,
    }, 60);
    redirectHandoff(res, ticket, "login");
  } catch (err) {
    next(err);
  }
});

const invalidSignIn = () =>
  new ApiError(ErrorCodes.INVALID_CREDENTIALS, 401, "Your sign-in session expired. Please sign in again.");

async function accountForSignIn(identity: ConfirmedIdentity | null) {
  if (!identity || !await isGoogleLoginEnabled()) throw invalidSignIn();
  const account = await findGoogleAccount(identity.sub);
  if (!account || account.user.id !== identity.userId || !activeAccount(account.user)) throw invalidSignIn();
  return account.user;
}

async function finishSignIn(user: Awaited<ReturnType<typeof accountForSignIn>>, req: Request) {
  const tokens = await issueTokensForUser(user.id, user.role as UserRole, user.tenantId, user.authSessionVersion);
  const loginAt = new Date();
  const meta = extractRequestMeta(req);
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: loginAt } });
  await recordLoginEvent({ userId: user.id, tenantId: user.tenantId, ok: true, method: user.twoFactorEnabled ? "google_2fa" : "google", req });
  await logAudit({
    tenantId: user.tenantId,
    userId: user.id,
    action: "LOGIN",
    resource: "User",
    resourceId: user.id,
    newValues: { method: "google" },
    ...meta,
  });
  if (user.tenantId) {
    void notifyLogin({
      userId: user.id,
      tenantId: user.tenantId,
      referenceId: `${user.id}:${loginAt.getTime()}`,
      name: user.name,
      at: loginAt,
      ipAddress: meta.ipAddress,
    }).catch((error) => console.warn("[whatsapp-notification] login alert failed", error));
  }
  return tokens;
}

const handoffInput = z.object({ ticket: opaque.optional(), verifier: opaque });
const signupCompleteInput = handoffInput.extend({
  companyName: z.string().trim().min(1, "Company name is required.").max(120),
  selectedPlanName: z.string().trim().min(1).max(80).optional(),
});
const pendingInput = z.object({ pendingToken: opaque });

function parseHandoff(req: Request, mode: "login" | "link" | "signup", input = handoffInput.parse(req.body)) {
  const { ticket, verifier } = input;
  const expectedOrigin = mode === "link" ? workspaceWebOrigin() : loginWebOrigin();
  if ((mode === "signup" || splitOriginsEnabled()) && req.get("Origin") !== expectedOrigin) throw invalidSignIn();
  if (!splitOriginsEnabled()) {
    if (!ticket) throw invalidSignIn();
    return { ticket, verifier };
  }
  const cookie = opaque.safeParse(cookieSecret(req, hostedHandoffCookie(mode === "signup")));
  if (!cookie.success) throw invalidSignIn();
  return { ticket: cookie.data, verifier };
}

router.post("/link/complete", requireAuth, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { ticket, verifier } = parseHandoff(req, "link");
    if (req.impersonating) throw invalidSignIn();
    const proof = await readGoogleLoginStep<{ link: LinkAccount; identity: GoogleIdentity }>(
      "link-complete", ticket + googleLoginProof(verifier),
    );
    const creds = await getActiveGoogleLoginCreds();
    if (!proof || !creds || proof.link.userId !== req.userId ||
        proof.link.tenantId !== (req.tenantId ?? null)) throw invalidSignIn();
    if (splitOriginsEnabled()) res.clearCookie(hostedHandoffCookie(), hostedHandoffOptions);
    const { link, identity } = proof;
    const user = await prisma.user.findUnique({
      where: { id: link.userId },
      select: { ...accountSelect, password: true },
    });
    if (!user || !activeAccount(user) || user.tenantId !== link.tenantId ||
        googleLoginProof(user.password) !== link.passwordProof) throw invalidSignIn();
    if (identity.email !== user.email.toLowerCase() || !isEmailDomainAllowed(identity.email, creds.allowedDomains)) {
      throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Choose a Google account with the same permitted email as your NexaFlow account.");
    }
    const providerKey = { provider: CONFIRMED_GOOGLE_PROVIDER, providerAccountId: identity.sub };
    const account = await prisma.$transaction(async (tx) => {
      await tx.oAuthAccount.createMany({
        data: {
          ...providerKey,
          userId: user.id,
          email: identity.email,
          name: identity.name,
          image: identity.picture,
        },
        skipDuplicates: true,
      });
      return tx.oAuthAccount.findUnique({
        where: { provider_providerAccountId: providerKey },
        select: { id: true, userId: true },
      });
    });
    if (account?.userId !== user.id) {
      throw new ApiError(ErrorCodes.FORBIDDEN, 403, "This Google account is already connected to another NexaFlow account.");
    }
    await logAudit({
      tenantId: user.tenantId,
      userId: user.id,
      action: "UPDATE",
      resource: "OAuthAccount",
      resourceId: account.id,
      newValues: { provider: "google", linked: true },
      ...extractRequestMeta(req),
    });
    res.json({ success: true, data: { linked: true } });
  } catch (err) {
    next(err);
  }
});

router.post("/complete", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { ticket, verifier } = parseHandoff(req, "login");
    const identity = await readGoogleLoginStep<ConfirmedIdentity>("handoff", ticket + googleLoginProof(verifier));
    const user = await accountForSignIn(identity);
    if (splitOriginsEnabled()) res.clearCookie(hostedHandoffCookie(), hostedHandoffOptions);
    if (user.twoFactorEnabled) {
      await maybeSendLoginOtp(user.id);
      const pendingToken = newGoogleLoginSecret();
      await saveGoogleLoginStep("2fa", pendingToken, identity, 300);
      res.json({ success: true, data: { pendingToken, method: user.twoFactorMethod } });
      return;
    }
    res.json({ success: true, data: await finishSignIn(user, req) });
  } catch (err) {
    next(err);
  }
});

router.post("/signup/complete", async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!googleSignupEnabled()) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Google signup is currently unavailable.");
    const input = signupCompleteInput.parse(req.body);
    const { ticket, verifier } = parseHandoff(req, "signup", input);
    const creds = await getActiveGoogleLoginCreds();
    if (!creds) throw invalidSignIn();
    const proof = await readGoogleLoginStep<SignupProof>("signup-handoff", ticket + googleLoginProof(verifier));
    if (!proof || proof.clientId !== creds.clientId ||
        !isGoogleAuthoritativeEmail(proof.identity) ||
        !isEmailDomainAllowed(proof.identity.email, creds.allowedDomains)) throw invalidSignIn();
    if (splitOriginsEnabled()) res.clearCookie(hostedHandoffCookie(true), hostedHandoffOptions);

    const { identity } = proof;
    const email = z.string().email().max(254).parse(identity.email);
    const passwordHash = await authService.hashPassword(newGoogleLoginSecret());
    const result = await provisionDirectWorkspace({
      email,
      name: (identity.name?.trim() || email.split("@")[0]).slice(0, 120),
      companyName: input.companyName,
      selectedPlanName: input.selectedPlanName,
      passwordHash,
      google: { subject: identity.sub, picture: identity.picture },
      meta: extractRequestMeta(req),
    });
    if (result.kind !== "created") throw invalidSignIn();
    void sendEmail(buildWelcomeEmail({
      to: result.user.email,
      recipientName: result.user.name?.split(" ")[0] || "there",
      tenantName: input.companyName,
      appUrl: workspaceWebOrigin(),
    })).catch(() => console.warn("[auth] Google signup welcome email failed."));
    res.json({ success: true, data: await issueTokensForUser(result.user.id, UserRole.BUSINESS_ADMIN, result.user.tenantId, result.user.authSessionVersion) });
  } catch (err) {
    next(err);
  }
});

router.post("/2fa-verify", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { pendingToken, code } = pendingInput.extend({ code: z.string().trim().min(1).max(32) }).parse(req.body);
    const identity = await readGoogleLoginStep<ConfirmedIdentity>("2fa", pendingToken, false);
    const user = await accountForSignIn(identity);
    if (!user.twoFactorEnabled) throw invalidSignIn();

    const redis = await getRedis();
    const key = `auth:google:2fa-attempts:${user.id}`;
    const tx = redis.multi();
    tx.incr(key);
    tx.expire(key, 300, "NX");
    const [attempts] = await tx.exec();
    if (Number(attempts) > 8) {
      throw new ApiError(ErrorCodes.TOO_MANY_REQUESTS, 429, "Too many verification attempts. Please try again later.");
    }
    if (!await verifyUserToken(user.id, code, user.twoFactorMethod)) {
      await recordLoginEvent({ userId: user.id, tenantId: user.tenantId, ok: false, method: "google_2fa", reason: "two_factor", req });
      throw new ApiError(ErrorCodes.INVALID_CREDENTIALS, 401, "Invalid verification code.");
    }
    const consumed = await readGoogleLoginStep<ConfirmedIdentity>("2fa", pendingToken);
    const confirmed = await accountForSignIn(consumed);
    if (!confirmed.twoFactorEnabled || confirmed.twoFactorMethod !== user.twoFactorMethod) throw invalidSignIn();
    await redis.del(key);
    res.json({ success: true, data: await finishSignIn(confirmed, req) });
  } catch (err) {
    next(err);
  }
});

router.post("/2fa-resend", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { pendingToken } = pendingInput.parse(req.body);
    const identity = await readGoogleLoginStep<ConfirmedIdentity>("2fa", pendingToken, false);
    const user = await accountForSignIn(identity);
    if (!user.twoFactorEnabled || user.twoFactorMethod !== "EMAIL") throw invalidSignIn();
    if (!await maybeSendLoginOtp(user.id)) {
      throw new ApiError(ErrorCodes.TOO_MANY_REQUESTS, 429, "Please wait before requesting another code.");
    }
    res.json({ success: true, data: { sent: true } });
  } catch (err) {
    next(err);
  }
});

export default router;
