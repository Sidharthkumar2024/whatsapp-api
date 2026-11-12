// Passkeys (ADR-081).
//   /api/v1/passkeys            — signed-in user manages their passkeys
//   /api/v1/auth/passkey/*      — public passkey sign-in (rate limited)
import { Router, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, UserRole, UserStatus } from "@nexaflow/shared";
import { requireAuth, RequestWithAuth } from "../middleware/auth";
import { authService } from "../services/auth.service";
import { verifyUserToken } from "../services/twoFactor.service";
import { issueTokensForUser } from "../services/googleLogin.service";
import { asleepPartnerForOrigin, pausedMessage } from "../services/partnerDomainSleep.service";
import { recordLoginEvent } from "../services/signInSecurity.service";
import { sendSecurityAlert } from "../services/securityNotifications.service";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import {
  authenticationOptions,
  finishAuthentication,
  finishRegistration,
  listPasskeys,
  registrationOptions,
  removePasskey,
  renamePasskey,
} from "../services/passkey.service";
import { toPublicUser } from "./auth.routes";

// WebAuthn JSON from @simplewebauthn/browser; the library validates its shape.
const credentialJson = z.object({ id: z.string().min(1).max(1024), rawId: z.string().min(1).max(1024), type: z.literal("public-key"), response: z.record(z.unknown()) }).passthrough();

export const passkeysRouter = Router();
passkeysRouter.use(requireAuth);

function ownerOnly(req: RequestWithAuth) {
  if (req.impersonating) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Only the account owner can change passkeys.");
}

passkeysRouter.get("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await listPasskeys(req.userId!) });
  } catch (err) { next(err); }
});

// Adding a passkey asks for the password again (and the two-step code when on).
const confirmSchema = z.object({ password: z.string().min(1).max(200), twoFactorCode: z.string().trim().max(32).optional() });
passkeysRouter.post("/register/options", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    ownerOnly(req);
    const { password, twoFactorCode } = confirmSchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { id: req.userId! }, select: { id: true, email: true, name: true, password: true, twoFactorEnabled: true } });
    if (!user || !(await authService.comparePassword(password, user.password))) {
      throw new ApiError(ErrorCodes.INVALID_CREDENTIALS, 401, "That password isn't right.");
    }
    if (user.twoFactorEnabled && !(twoFactorCode && await verifyUserToken(user.id, twoFactorCode))) {
      throw new ApiError(ErrorCodes.TWO_FACTOR_REQUIRED, 401, "Enter your two-step code too.");
    }
    res.json({ success: true, data: await registrationOptions(user, req.get("origin")) });
  } catch (err) { next(err); }
});

const finishSchema = z.object({ response: credentialJson, name: z.string().trim().max(60).optional() });
passkeysRouter.post("/register/verify", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    ownerOnly(req);
    const body = finishSchema.parse(req.body);
    const passkey = await finishRegistration(req.userId!, body.response as never, body.name ?? "Passkey");
    if (req.tenantId) await logAudit({ tenantId: req.tenantId, userId: req.userId!, action: "CREATE", resource: "Passkey", resourceId: passkey.id, newValues: { name: passkey.name, site: passkey.site }, ...extractRequestMeta(req) });
    void sendSecurityAlert(req.userId!, "passkey_added");
    res.status(201).json({ success: true, data: passkey });
  } catch (err) { next(err); }
});

passkeysRouter.patch("/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    ownerOnly(req);
    const { name } = z.object({ name: z.string().trim().min(1).max(60) }).parse(req.body);
    await renamePasskey(req.userId!, req.params.id, name);
    res.json({ success: true, data: await listPasskeys(req.userId!) });
  } catch (err) { next(err); }
});

passkeysRouter.delete("/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    ownerOnly(req);
    await removePasskey(req.userId!, req.params.id);
    if (req.tenantId) await logAudit({ tenantId: req.tenantId, userId: req.userId!, action: "DELETE", resource: "Passkey", resourceId: req.params.id, ...extractRequestMeta(req) });
    void sendSecurityAlert(req.userId!, "passkey_removed");
    res.json({ success: true, data: { removed: true } });
  } catch (err) { next(err); }
});

// ---------------------------------------------------------------- sign in

export const passkeyAuthRouter = Router();

passkeyAuthRouter.post("/options", async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await authenticationOptions(req.get("origin")) });
  } catch (err) { next(err); }
});

const signInSchema = z.object({ challengeId: z.string().min(10).max(100), response: credentialJson });
passkeyAuthRouter.post("/verify", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const body = signInSchema.parse(req.body);
    const userId = await finishAuthentication(body.challengeId, body.response as never);
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new ApiError(ErrorCodes.INVALID_CREDENTIALS, 401, "That passkey didn't work. Try again or use your password.");
    }
    const asleep = await asleepPartnerForOrigin(req.get("origin"));
    if (asleep && user.tenantId !== asleep.id) throw new ApiError(ErrorCodes.FORBIDDEN, 403, pausedMessage(asleep));

    const tokens = await issueTokensForUser(user.id, user.role as UserRole, user.tenantId);
    await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    await recordLoginEvent({ userId: user.id, tenantId: user.tenantId, ok: true, method: "passkey", req });
    if (user.tenantId) {
      await logAudit({ tenantId: user.tenantId, userId: user.id, action: "LOGIN", resource: "User", resourceId: user.id, newValues: { method: "passkey" }, ...extractRequestMeta(req) });
    }
    res.json({ success: true, data: { ...tokens, user: toPublicUser(user) } });
  } catch (err) { next(err); }
});
