// =====================================================================
// Passkeys (ADR-081), using @simplewebauthn/server — no hand-written
// WebAuthn verification.
//
// - Site: a passkey belongs to one site (rpId = hostname). Allowed sites are
//   the web app (WEB_URL) plus WEBAUTHN_ORIGINS. The browser's Origin must
//   be one of them; WebAuthn signs that origin, and the library checks it.
// - Adding a passkey needs the account password again (and the two-step
//   code when it is on), so a stolen session can't add one.
// - Signing in with a passkey requires user verification (fingerprint,
//   face or device PIN), so it counts as password + two-step.
// - Challenges live in Redis for 5 minutes and are used once (GETDEL).
// - The signature counter must go up when the authenticator reports one;
//   a counter that goes backwards is refused (possible cloned key).
// =====================================================================
import crypto from "node:crypto";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { getRedis } from "../lib/redis";

const CHALLENGE_TTL_SECONDS = 300;
export const MAX_PASSKEYS = 10;
const RP_NAME = "NexaFlow";

/** Pure: the sites passkeys may be used on, as origins. */
export function allowedOrigins(env = process.env): string[] {
  const list = [env.WEB_URL, ...(env.WEBAUTHN_ORIGINS ?? "").split(",")]
    .map((v) => (v ?? "").trim())
    .filter(Boolean)
    .flatMap((v) => {
      try {
        const u = new URL(v);
        return u.protocol === "https:" || u.hostname === "localhost" ? [u.origin] : [];
      } catch {
        return [];
      }
    });
  return [...new Set(list)];
}

/** Pure: the site (origin + rpId) for a request Origin, or an error. */
export function siteFor(origin: string | null | undefined, env = process.env): { origin: string; rpId: string } {
  const allowed = allowedOrigins(env);
  let o: URL | null = null;
  try {
    o = origin ? new URL(origin) : null;
  } catch {
    o = null;
  }
  if (!o || !allowed.includes(o.origin)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Passkeys aren't available on this website address.");
  }
  return { origin: o.origin, rpId: o.hostname };
}

async function putChallenge(key: string, value: object) {
  const r = await getRedis();
  await r.set(key, JSON.stringify(value), { EX: CHALLENGE_TTL_SECONDS });
}

async function takeChallenge<T>(key: string): Promise<T | null> {
  const r = await getRedis();
  const raw = await r.getDel(key);
  return raw ? (JSON.parse(raw) as T) : null;
}

// ---------------------------------------------------------------- register

export async function registrationOptions(user: { id: string; email: string; name: string }, origin: string | null | undefined) {
  const site = siteFor(origin);
  const existing = await prisma.passkey.findMany({ where: { userId: user.id }, select: { credentialId: true, transports: true } });
  if (existing.length >= MAX_PASSKEYS) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `You can have up to ${MAX_PASSKEYS} passkeys. Remove one first.`);
  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID: site.rpId,
    userName: user.email,
    userDisplayName: user.name,
    userID: new TextEncoder().encode(user.id),
    attestationType: "none",
    excludeCredentials: existing.map((p) => ({ id: p.credentialId, transports: p.transports })),
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
  });
  await putChallenge(`webauthn:reg:${user.id}`, { challenge: options.challenge, ...site });
  return options;
}

export async function finishRegistration(userId: string, response: RegistrationResponseJSON, name: string) {
  const saved = await takeChallenge<{ challenge: string; origin: string; rpId: string }>(`webauthn:reg:${userId}`);
  if (!saved) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "The passkey request expired. Try again.");
  let verification;
  try {
    verification = await verifyRegistrationResponse({
      response,
      expectedChallenge: saved.challenge,
      expectedOrigin: saved.origin,
      expectedRPID: saved.rpId,
      requireUserVerification: true,
    });
  } catch (err) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `The passkey could not be verified: ${err instanceof Error ? err.message : "unknown error"}`);
  }
  if (!verification.verified) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "The passkey could not be verified.");
  const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
  try {
    const row = await prisma.passkey.create({
      data: {
        userId,
        credentialId: credential.id,
        publicKey: Buffer.from(credential.publicKey),
        counter: BigInt(credential.counter),
        transports: credential.transports ?? response.response.transports ?? [],
        deviceType: credentialDeviceType,
        backedUp: credentialBackedUp,
        rpId: saved.rpId,
        name: name.trim().slice(0, 60) || "Passkey",
      },
    });
    return toPublic(row);
  } catch (err) {
    if ((err as { code?: string }).code === "P2002") throw new ApiError(ErrorCodes.CONFLICT, 409, "This passkey is already saved.");
    throw err;
  }
}

// ---------------------------------------------------------------- sign in

/** Options for a sign-in with any passkey saved for this site. */
export async function authenticationOptions(origin: string | null | undefined) {
  const site = siteFor(origin);
  const options = await generateAuthenticationOptions({ rpID: site.rpId, userVerification: "required" });
  const challengeId = crypto.randomBytes(24).toString("base64url");
  await putChallenge(`webauthn:auth:${challengeId}`, { challenge: options.challenge, ...site });
  return { challengeId, options };
}

/** Pure: a counter that doesn't go up (when the authenticator counts) is refused. */
export function counterOk(stored: bigint, next: number): boolean {
  if (next === 0 && stored === BigInt(0)) return true; // authenticator doesn't count (e.g. synced passkeys)
  return BigInt(next) > stored;
}

/** Returns the user id the passkey belongs to; throws a generic error otherwise. */
export async function finishAuthentication(challengeId: string, response: AuthenticationResponseJSON): Promise<string> {
  const failed = new ApiError(ErrorCodes.INVALID_CREDENTIALS, 401, "That passkey didn't work. Try again or use your password.");
  const saved = await takeChallenge<{ challenge: string; origin: string; rpId: string }>(`webauthn:auth:${challengeId}`);
  if (!saved) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "The sign-in request expired. Try again.");
  const passkey = await prisma.passkey.findUnique({ where: { credentialId: response.id } });
  if (!passkey || passkey.rpId !== saved.rpId) throw failed;
  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge: saved.challenge,
      expectedOrigin: saved.origin,
      expectedRPID: saved.rpId,
      credential: { id: passkey.credentialId, publicKey: new Uint8Array(passkey.publicKey), counter: Number(passkey.counter), transports: passkey.transports },
      requireUserVerification: true,
    });
  } catch {
    throw failed;
  }
  if (!verification.verified || !counterOk(passkey.counter, verification.authenticationInfo.newCounter)) throw failed;
  // Compare-and-set on the counter so two uses of the same response can't both pass.
  const updated = await prisma.passkey.updateMany({
    where: { id: passkey.id, counter: passkey.counter },
    data: { counter: BigInt(verification.authenticationInfo.newCounter), lastUsedAt: new Date(), backedUp: verification.authenticationInfo.credentialBackedUp },
  });
  if (updated.count !== 1) throw failed;
  return passkey.userId;
}

// ---------------------------------------------------------------- manage

function toPublic(p: { id: string; name: string; rpId: string; deviceType: string; backedUp: boolean; createdAt: Date; lastUsedAt: Date | null }) {
  return { id: p.id, name: p.name, site: p.rpId, synced: p.deviceType === "multiDevice" || p.backedUp, createdAt: p.createdAt.toISOString(), lastUsedAt: p.lastUsedAt?.toISOString() ?? null };
}

export async function listPasskeys(userId: string) {
  const rows = await prisma.passkey.findMany({ where: { userId }, orderBy: { createdAt: "desc" } });
  return rows.map(toPublic);
}

export async function renamePasskey(userId: string, id: string, name: string) {
  const done = await prisma.passkey.updateMany({ where: { id, userId }, data: { name: name.trim().slice(0, 60) || "Passkey" } });
  if (done.count !== 1) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Passkey not found.");
}

export async function removePasskey(userId: string, id: string) {
  const done = await prisma.passkey.deleteMany({ where: { id, userId } });
  if (done.count !== 1) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Passkey not found.");
}
