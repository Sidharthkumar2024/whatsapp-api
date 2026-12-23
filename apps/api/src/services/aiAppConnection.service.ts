import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, UserRole } from "@nexaflow/shared";
import { getApiUrl } from "./platformSettings.service";
import { getTenantFeatures } from "./features.service";

/**
 * OAuth 2.1 sign-in for AI apps such as Claude and ChatGPT (ADR-112).
 * Public clients register themselves, a business admin approves each
 * connection, and PKCE is required. Tokens are random and stored as hashes.
 */
export const AI_APP_SCOPES = ["read", "send"] as const;
export type AiAppScope = typeof AI_APP_SCOPES[number];

const CODE_MS = 5 * 60_000;
const ACCESS_MS = 60 * 60_000;
const REFRESH_MS = 60 * 86_400_000;
/** A client may repeat a refresh after a dropped reply; later reuse means the token leaked. */
const REUSE_GRACE_MS = 60_000;

export class OAuthError extends Error {
  constructor(public code: string, message: string, public status = 400) { super(message); }
}

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const secret = () => randomBytes(32).toString("base64url");
const isLoopback = (host: string) => host === "localhost" || host === "127.0.0.1" || host === "[::1]";

export async function mcpResourceUrl(): Promise<string> {
  return `${(await getApiUrl()).replace(/\/+$/, "")}/mcp`;
}

export function validRedirectUri(value: string): boolean {
  let url: URL;
  try { url = new URL(value); } catch { return false; }
  if (url.hash || url.username || url.password) return false;
  return url.protocol === "https:" || (url.protocol === "http:" && isLoopback(url.hostname));
}

/** Exact match, except that a desktop app may use any port on this computer. */
export function redirectUriAllowed(registered: string[], requested: string): boolean {
  if (!validRedirectUri(requested)) return false;
  if (registered.includes(requested)) return true;
  const wanted = new URL(requested);
  return wanted.protocol === "http:" && registered.some((entry) => {
    const known = new URL(entry);
    return known.protocol === "http:" && known.hostname === wanted.hostname && known.pathname === wanted.pathname && known.search === wanted.search;
  });
}

export async function registerAiApp(input: { name?: string; redirectUris: string[] }) {
  if (!input.redirectUris.every(validRedirectUri)) {
    throw new OAuthError("invalid_redirect_uri", "Use https redirect addresses, or http on localhost.");
  }
  const name = (input.name ?? "").replace(/[\p{C}<>]/gu, "").trim().slice(0, 80) || "AI app";
  return prisma.aiAppClient.create({ data: { id: `app_${randomBytes(16).toString("hex")}`, name, redirectUris: input.redirectUris } });
}

export async function readConnectRequest(clientId: string, redirectUri: string) {
  const client = await prisma.aiAppClient.findUnique({ where: { id: clientId } });
  if (!client || !redirectUriAllowed(client.redirectUris, redirectUri)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "This connection link isn't valid. Start again from your AI app.");
  }
  return { appName: client.name, returnsTo: new URL(redirectUri).host };
}

export async function approveAiApp(input: {
  tenantId: string; userId: string; clientId: string; redirectUri: string; codeChallenge: string; scopes: AiAppScope[]; state?: string;
}) {
  const { appName } = await readConnectRequest(input.clientId, input.redirectUri);
  const code = secret();
  const connection = await prisma.aiAppConnection.create({
    data: {
      tenantId: input.tenantId, userId: input.userId, clientId: input.clientId, appName,
      scopes: [...new Set<AiAppScope>(["read", ...input.scopes])],
      codeHash: hash(code), codeChallenge: input.codeChallenge, codeRedirectUri: input.redirectUri,
      codeExpiresAt: new Date(Date.now() + CODE_MS),
    },
  });
  const redirect = new URL(input.redirectUri);
  redirect.searchParams.set("code", code);
  if (input.state !== undefined) redirect.searchParams.set("state", input.state);
  return { connection, redirectTo: redirect.toString() };
}

function newTokens() {
  const accessToken = secret(); const refreshToken = secret(); const now = Date.now();
  return {
    accessToken, refreshToken,
    data: {
      accessHash: hash(accessToken), accessExpiresAt: new Date(now + ACCESS_MS),
      refreshHash: hash(refreshToken), refreshExpiresAt: new Date(now + REFRESH_MS), refreshedAt: new Date(now),
    },
  };
}

const tokenReply = (tokens: ReturnType<typeof newTokens>, scopes: string[]) => ({
  access_token: tokens.accessToken, token_type: "Bearer", expires_in: ACCESS_MS / 1000, refresh_token: tokens.refreshToken, scope: scopes.join(" "),
});

export async function exchangeCode(input: { code: string; clientId: string; redirectUri: string; verifier: string }) {
  const invalid = () => new OAuthError("invalid_grant", "The sign-in code is not valid. Connect again.");
  const row = await prisma.aiAppConnection.findUnique({ where: { codeHash: hash(input.code) } });
  if (!row || row.revokedAt || row.clientId !== input.clientId || row.codeRedirectUri !== input.redirectUri ||
      !row.codeExpiresAt || row.codeExpiresAt < new Date() ||
      createHash("sha256").update(input.verifier).digest("base64url") !== row.codeChallenge) throw invalid();
  const tokens = newTokens();
  const claimed = await prisma.aiAppConnection.updateMany({
    where: { id: row.id, codeHash: row.codeHash, revokedAt: null },
    data: { ...tokens.data, codeHash: null, codeChallenge: null, codeRedirectUri: null, codeExpiresAt: null },
  });
  if (claimed.count !== 1) throw invalid();
  return tokenReply(tokens, row.scopes);
}

export async function refreshConnection(input: { refreshToken: string; clientId: string }) {
  const invalid = () => new OAuthError("invalid_grant", "This connection has ended. Connect again.");
  const presented = hash(input.refreshToken);
  const row = await prisma.aiAppConnection.findUnique({ where: { refreshHash: presented } });
  if (!row) {
    await prisma.aiAppConnection.updateMany({
      where: { previousRefresh: presented, revokedAt: null, refreshedAt: { lt: new Date(Date.now() - REUSE_GRACE_MS) } },
      data: { revokedAt: new Date() },
    });
    throw invalid();
  }
  if (row.revokedAt || row.clientId !== input.clientId || !row.refreshExpiresAt || row.refreshExpiresAt < new Date()) throw invalid();
  await assertConnectionOwner(row).catch(() => { throw invalid(); });
  const tokens = newTokens();
  const claimed = await prisma.aiAppConnection.updateMany({
    where: { id: row.id, refreshHash: presented, revokedAt: null }, data: { ...tokens.data, previousRefresh: presented },
  });
  if (claimed.count !== 1) throw invalid();
  return tokenReply(tokens, row.scopes);
}

export async function revokeByToken(token: string) {
  const value = hash(token);
  await prisma.aiAppConnection.updateMany({
    where: { OR: [{ accessHash: value }, { refreshHash: value }], revokedAt: null }, data: { revokedAt: new Date() },
  });
}

/** The person who approved the app must still be an active admin of an active account. */
async function assertConnectionOwner(row: { tenantId: string; userId: string }) {
  const user = await prisma.user.findFirst({
    where: { id: row.userId, tenantId: row.tenantId, status: "ACTIVE", role: UserRole.BUSINESS_ADMIN },
    select: { tenant: { select: { status: true, parentTenant: { select: { status: true } } } } },
  });
  if (user?.tenant?.status !== "ACTIVE" || !(await getTenantFeatures(row.tenantId)).developerPortal) {
    throw new OAuthError("invalid_token", "This connection is no longer allowed.", 401);
  }
  return { readOnly: !!user.tenant.parentTenant && user.tenant.parentTenant.status !== "ACTIVE" };
}

export interface AiAppCaller { connectionId: string; tenantId: string; userId: string; appName: string; canSend: boolean }

export async function authenticateAiApp(token: string): Promise<AiAppCaller> {
  const row = await prisma.aiAppConnection.findUnique({ where: { accessHash: hash(token) } });
  if (!row || row.revokedAt || !row.accessExpiresAt || row.accessExpiresAt < new Date()) {
    throw new OAuthError("invalid_token", "Sign in again.", 401);
  }
  const { readOnly } = await assertConnectionOwner(row);
  if (!row.lastUsedAt || row.lastUsedAt.getTime() < Date.now() - 60_000) {
    await prisma.aiAppConnection.updateMany({ where: { id: row.id, tenantId: row.tenantId }, data: { lastUsedAt: new Date() } });
  }
  return { connectionId: row.id, tenantId: row.tenantId, userId: row.userId, appName: row.appName, canSend: row.scopes.includes("send") && !readOnly };
}

export async function listAiApps(tenantId: string) {
  return prisma.aiAppConnection.findMany({
    where: { tenantId, revokedAt: null, refreshHash: { not: null }, refreshExpiresAt: { gt: new Date() } },
    select: { id: true, appName: true, scopes: true, createdAt: true, lastUsedAt: true },
    orderBy: { createdAt: "desc" }, take: 50,
  });
}

export async function disconnectAiApp(tenantId: string, id: string) {
  const row = await prisma.aiAppConnection.findFirst({ where: { id, tenantId, revokedAt: null }, select: { appName: true } });
  if (!row) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "This AI app is not connected.");
  await prisma.aiAppConnection.updateMany({ where: { id, tenantId }, data: { revokedAt: new Date() } });
  return row;
}
