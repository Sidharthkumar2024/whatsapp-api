import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, UserRole } from "@nexaflow/shared";
import { requireAuth, type RequestWithAuth } from "../middleware/auth";
import { redisRateLimit } from "../middleware/redisRateLimit";
import { hasLocalPassword } from "../lib/localPassword";
import { authService } from "../services/auth.service";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import { issueTokensForUser } from "../services/googleLogin.service";
import { sendSecurityAlert } from "../services/securityNotifications.service";
import { recordLoginEvent } from "../services/signInSecurity.service";
import {
  eligiblePasskeyUser, invalidEnrollment, invalidPasskey, isTopLevelCeremony, managementSession,
  passkeyAlgorithms, passkeyHash, PASSKEY_LIMIT, passkeyOrigins, passkeyPublicSelect, passkeyUserSelect,
  readPasskeyStep, requirePasskeyOrigin, savePasskeyStep, securityStamp, takePasskeyAttempt,
  type PasskeyUser,
} from "../services/passkeys.service";
import { maybeSendLoginOtp, verifyUserToken } from "../services/twoFactor.service";
import { notifyLogin } from "../services/whatsappNotification.service";

const router = Router();
const root = (handler: (req: RequestWithAuth, res: Response) => Promise<unknown>) =>
  (req: RequestWithAuth, res: Response, next: NextFunction) => { void handler(req, res).catch(next); };
const send = <T>(res: Response, data: T, status = 200) => res.status(status).json({ success: true, data });

const base64url = (max: number) => z.string().min(1).max(max).regex(/^[A-Za-z0-9_-]+$/);
const opaque = base64url(43).length(43);
const code = z.string().trim().min(1).max(32);
const proof = z.object({ password: z.string().min(1).max(1024), code: code.optional() });
const loginStep = z.object({ ceremonyId: opaque, verifier: opaque });
const browserCredential = z.object({
  id: base64url(1500),
  rawId: base64url(1500),
  type: z.literal("public-key"),
  clientExtensionResults: z.object({}).passthrough(),
  authenticatorAttachment: z.enum(["platform", "cross-platform"]).optional(),
});
const registrationResponse = browserCredential.extend({
  response: z.object({
    clientDataJSON: base64url(4500),
    attestationObject: base64url(24000),
    transports: z.array(z.string().max(32)).max(8).optional(),
  }),
});
const authenticationResponse = browserCredential.extend({
  response: z.object({
    clientDataJSON: base64url(4500),
    authenticatorData: base64url(4500),
    signature: base64url(1500),
    userHandle: base64url(100).optional(),
  }),
});

interface LoginChallenge { challenge: string; rpId: string }
interface RegistrationChallenge extends LoginChallenge { name: string; stamp: string }
interface PendingFactor { credentialId: string; userId: string; tenantId: string; rpId: string; stamp: string }

router.use((_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
router.get("/availability", (_req, res) => {
  const config = passkeyOrigins();
  send(res, { enabled: !!config, loginOrigin: config?.loginOrigin, managementOrigin: config?.managementOrigin });
});
router.use("/login", redisRateLimit({ name: "passkey-login", windowMs: 15 * 60 * 1000, max: 45 }));

async function manage(req: RequestWithAuth) {
  const { origin, rpId } = requirePasskeyOrigin(req, "management");
  const session = managementSession(req);
  const user = await prisma.user.findUnique({ where: { id: req.userId }, select: passkeyUserSelect });
  if (!eligiblePasskeyUser(user) || user.tenantId !== req.tenantId) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Passkeys are available to direct workspace owners.");
  }
  return { origin, rpId, user, binding: JSON.stringify([user.tenantId, user.id, session, origin]) };
}

async function requireCurrentProof(user: PasskeyUser, input: z.infer<typeof proof>) {
  if (!hasLocalPassword(user.password)) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Set a password for your account before managing passkeys.");
  }
  await takePasskeyAttempt("management", user.id);
  if (!await authService.comparePassword(input.password, user.password)) {
    throw new ApiError(ErrorCodes.INVALID_CREDENTIALS, 401, "Current password is incorrect.");
  }
  if (!user.twoFactorEnabled) return;
  if (!input.code) {
    if (user.twoFactorMethod === "EMAIL") await maybeSendLoginOtp(user.id);
    throw new ApiError(ErrorCodes.TWO_FACTOR_REQUIRED, 401, user.twoFactorMethod === "EMAIL"
      ? "Enter the verification code from your email or a recovery code."
      : "Enter the code from your authenticator or a recovery code.");
  }
  if (!await verifyUserToken(user.id, input.code, user.twoFactorMethod)) {
    throw new ApiError(ErrorCodes.TWO_FACTOR_REQUIRED, 401, "Verification code is incorrect or expired.");
  }
}

router.post("/manage", requireAuth, root(async (req, res) => {
  const { rpId, user } = await manage(req);
  const keys = await prisma.userPasskey.findMany({
    where: { tenantId: user.tenantId, userId: user.id, rpId }, select: passkeyPublicSelect, orderBy: { createdAt: "desc" }, take: PASSKEY_LIMIT,
  });
  send(res, { keys, canManage: hasLocalPassword(user.password), limit: PASSKEY_LIMIT });
}));

router.post("/register/options", requireAuth, root(async (req, res) => {
  const { rpId, user, binding } = await manage(req);
  const { name, ...currentProof } = proof.extend({ name: z.string().trim().min(1).max(60) }).parse(req.body);
  await requireCurrentProof(user, currentProof);
  const keys = await prisma.userPasskey.findMany({
    where: { tenantId: user.tenantId, userId: user.id, rpId }, select: { credentialId: true, transports: true }, take: PASSKEY_LIMIT,
  });
  if (keys.length >= PASSKEY_LIMIT) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Remove a passkey before adding another.");
  const options = await generateRegistrationOptions({
    rpName: "Nexa Flow by Nexadly",
    rpID: rpId,
    userID: Buffer.from(user.id),
    userName: user.email,
    userDisplayName: user.name,
    timeout: 90_000,
    attestationType: "none",
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
    supportedAlgorithmIDs: passkeyAlgorithms,
    excludeCredentials: keys.map((key) => ({ id: key.credentialId, transports: key.transports })),
  });
  const ceremonyId = await savePasskeyStep<RegistrationChallenge>("registration", binding, {
    challenge: options.challenge, name, rpId, stamp: securityStamp(user),
  });
  send(res, { ceremonyId, options });
}));

router.post("/register/verify", requireAuth, root(async (req, res) => {
  const { origin, rpId, user, binding } = await manage(req);
  const { ceremonyId, credential } = z.object({ ceremonyId: opaque, credential: registrationResponse }).parse(req.body);
  const challenge = await readPasskeyStep<RegistrationChallenge>("registration", ceremonyId, binding);
  if (!challenge || challenge.rpId !== rpId || challenge.stamp !== securityStamp(user) ||
      !isTopLevelCeremony(credential.response.clientDataJSON)) throw invalidEnrollment();
  const registration = await verifyRegistrationResponse({
    response: credential,
    expectedChallenge: challenge.challenge,
    expectedOrigin: origin,
    expectedRPID: rpId,
    requireUserVerification: true,
    supportedAlgorithmIDs: passkeyAlgorithms,
  }).catch(() => null);
  if (!registration?.verified) throw invalidEnrollment();
  const record = registration.registrationInfo.credential;
  try {
    const key = await prisma.$transaction(async (tx) => {
      const latest = await tx.user.findUnique({ where: { id: user.id }, select: passkeyUserSelect });
      if (!eligiblePasskeyUser(latest) || latest.tenantId !== user.tenantId ||
          challenge.stamp !== securityStamp(latest)) throw invalidEnrollment();
      if (await tx.userPasskey.count({ where: { tenantId: user.tenantId, userId: user.id, rpId } }) >= PASSKEY_LIMIT) {
        throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Remove a passkey before adding another.");
      }
      const created = await tx.userPasskey.create({
        data: {
          tenantId: user.tenantId, userId: user.id, rpId, name: challenge.name, credentialId: record.id,
          publicKey: Buffer.from(record.publicKey), counter: BigInt(record.counter), transports: record.transports ?? [],
        },
        select: passkeyPublicSelect,
      });
      await tx.auditLog.create({ data: {
        tenantId: user.tenantId, userId: user.id, action: "CREATE", resource: "UserPasskey",
        resourceId: created.id, ...extractRequestMeta(req),
      } });
      return created;
    }, { isolationLevel: "Serializable" });
    void sendSecurityAlert(user.id, "passkey_added");
    send(res, key, 201);
  } catch (err) {
    const errorCode = (err as { code?: string })?.code;
    if (errorCode === "P2002" || errorCode === "P2034") {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "The passkey may already exist or your Security settings changed. Start again.");
    }
    throw err;
  }
}));

const passkeyId = z.string().cuid();

router.patch("/:id", requireAuth, root(async (req, res) => {
  const { rpId, user } = await manage(req);
  const id = passkeyId.parse(req.params.id);
  const { name } = z.object({ name: z.string().trim().min(1).max(60) }).parse(req.body);
  await prisma.$transaction(async (tx) => {
    const renamed = await tx.userPasskey.updateMany({ where: { id, tenantId: user.tenantId, userId: user.id, rpId }, data: { name } });
    if (renamed.count === 0) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Passkey not found.");
    await tx.auditLog.create({ data: {
      tenantId: user.tenantId, userId: user.id, action: "UPDATE", resource: "UserPasskey",
      resourceId: id, newValues: JSON.stringify({ name }), ...extractRequestMeta(req),
    } });
  });
  send(res, { renamed: true });
}));

router.post("/revoke", requireAuth, root(async (req, res) => {
  const { rpId, user } = await manage(req);
  const { id, ...currentProof } = proof.extend({ id: passkeyId }).parse(req.body);
  await requireCurrentProof(user, currentProof);
  await prisma.$transaction(async (tx) => {
    const latest = await tx.user.findUnique({ where: { id: user.id }, select: passkeyUserSelect });
    if (!eligiblePasskeyUser(latest) || latest.tenantId !== user.tenantId ||
        securityStamp(latest) !== securityStamp(user)) throw invalidEnrollment();
    const deleted = await tx.userPasskey.deleteMany({ where: { id, tenantId: user.tenantId, userId: user.id, rpId } });
    if (deleted.count === 0) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Passkey not found.");
    await tx.auditLog.create({ data: {
      tenantId: user.tenantId, userId: user.id, action: "DELETE", resource: "UserPasskey",
      resourceId: id, ...extractRequestMeta(req),
    } });
  });
  void sendSecurityAlert(user.id, "passkey_removed");
  send(res, { removed: true });
}));

router.post("/login/options", root(async (req, res) => {
  const { origin, rpId } = requirePasskeyOrigin(req, "login");
  const { browserChallenge } = z.object({ browserChallenge: opaque }).parse(req.body);
  const options = await generateAuthenticationOptions({ rpID: rpId, userVerification: "required", timeout: 90_000 });
  const ceremonyId = await savePasskeyStep<LoginChallenge>("login", origin + browserChallenge, { challenge: options.challenge, rpId });
  send(res, { ceremonyId, options });
}));

async function finishSignIn(user: PasskeyUser & { tenantId: string }, req: Request) {
  const loginAt = new Date();
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: loginAt } });
  const meta = extractRequestMeta(req);
  await logAudit({
    tenantId: user.tenantId, userId: user.id, action: "LOGIN", resource: "User",
    resourceId: user.id, newValues: { method: "passkey" }, ...meta,
  });
  const tokens = await issueTokensForUser(user.id, UserRole.BUSINESS_ADMIN, user.tenantId, user.authSessionVersion);
  await recordLoginEvent({ userId: user.id, tenantId: user.tenantId, ok: true, method: "passkey", req });
  void notifyLogin({
    userId: user.id, tenantId: user.tenantId, referenceId: `${user.id}:${loginAt.getTime()}`,
    name: user.name, at: loginAt, ipAddress: meta.ipAddress,
  }).catch((err) => console.warn("[whatsapp-notification] login alert failed", err));
  return { tokens };
}

router.post("/login/verify", root(async (req, res) => {
  const { origin, rpId } = requirePasskeyOrigin(req, "login");
  const { ceremonyId, verifier, credential } = loginStep.extend({ credential: authenticationResponse }).parse(req.body);
  const binding = origin + passkeyHash(verifier);
  const challenge = await readPasskeyStep<LoginChallenge>("login", ceremonyId, binding);
  if (!challenge || challenge.rpId !== rpId || !isTopLevelCeremony(credential.response.clientDataJSON)) throw invalidPasskey();

  const key = await prisma.userPasskey.findUnique({
    where: { rpId_credentialId: { rpId, credentialId: credential.id } },
    include: { user: { select: passkeyUserSelect } },
  });
  if (!key || !eligiblePasskeyUser(key.user) || key.tenantId !== key.user.tenantId ||
      credential.response.userHandle !== Buffer.from(key.user.id).toString("base64url")) throw invalidPasskey();
  const result = await verifyAuthenticationResponse({
    response: credential,
    expectedChallenge: challenge.challenge,
    expectedOrigin: origin,
    expectedRPID: rpId,
    requireUserVerification: true,
    credential: { id: key.credentialId, publicKey: new Uint8Array(key.publicKey), counter: Number(key.counter), transports: key.transports },
  }).catch(() => null);
  if (!result?.verified) throw invalidPasskey();

  const recorded = await prisma.userPasskey.updateMany({
    where: { id: key.id, tenantId: key.tenantId, userId: key.userId, rpId, counter: key.counter },
    data: { counter: BigInt(result.authenticationInfo.newCounter), lastUsedAt: new Date() },
  });
  if (recorded.count !== 1) throw invalidPasskey();

  const user = await prisma.user.findUnique({ where: { id: key.userId }, select: passkeyUserSelect });
  if (!eligiblePasskeyUser(user) || user.tenantId !== key.user.tenantId ||
      securityStamp(user) !== securityStamp(key.user)) throw invalidPasskey();

  if (!user.twoFactorEnabled) return send(res, await finishSignIn(user, req));
  if (user.twoFactorMethod === "EMAIL") await maybeSendLoginOtp(user.id);
  const pendingToken = await savePasskeyStep<PendingFactor>("second-factor", binding, {
    userId: user.id, tenantId: user.tenantId, credentialId: key.id, rpId, stamp: securityStamp(user),
  }, 300);
  return send(res, { pendingToken, method: user.twoFactorMethod });
}));

async function pendingFactor(req: RequestWithAuth, input: { pendingToken: string; verifier: string }, consume: boolean) {
  const { origin, rpId } = requirePasskeyOrigin(req, "login");
  const binding = origin + passkeyHash(input.verifier);
  const pending = await readPasskeyStep<PendingFactor>("second-factor", input.pendingToken, binding, consume);
  if (!pending || pending.rpId !== rpId) throw invalidPasskey();
  const key = await prisma.userPasskey.findFirst({
    where: { id: pending.credentialId, rpId, userId: pending.userId, tenantId: pending.tenantId }, select: { user: { select: passkeyUserSelect } },
  });
  const user = key?.user;
  if (!eligiblePasskeyUser(user) || user.tenantId !== pending.tenantId ||
      !user.twoFactorEnabled || securityStamp(user) !== pending.stamp) throw invalidPasskey();
  return user;
}

const pendingInput = z.object({ pendingToken: opaque, verifier: opaque });

router.post("/login/2fa", root(async (req, res) => {
  const input = pendingInput.extend({ code }).parse(req.body);
  const user = await pendingFactor(req, input, false);
  await takePasskeyAttempt("second-factor", user.id);
  if (!await verifyUserToken(user.id, input.code, user.twoFactorMethod)) {
    throw new ApiError(ErrorCodes.TWO_FACTOR_REQUIRED, 401, "Verification code is incorrect or expired.");
  }
  const confirmed = await pendingFactor(req, input, true);
  send(res, await finishSignIn(confirmed, req));
}));

router.post("/login/2fa-resend", root(async (req, res) => {
  const user = await pendingFactor(req, pendingInput.parse(req.body), false);
  if (user.twoFactorMethod !== "EMAIL") throw invalidPasskey();
  if (!await maybeSendLoginOtp(user.id)) {
    throw new ApiError(ErrorCodes.TOO_MANY_REQUESTS, 429, "Please wait before requesting another code.");
  }
  send(res, { sent: true });
}));

export default router;
