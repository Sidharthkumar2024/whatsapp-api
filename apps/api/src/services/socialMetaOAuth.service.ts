import { createHash, randomBytes } from "node:crypto";
import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, Permissions, RolePermissions } from "@nexaflow/shared";
import { getRedis } from "../lib/redis";
import { decryptTokenIfNeeded, encryptToken } from "../lib/tokenCrypto";
import { getApiUrl, getMetaAppCredentials, getWebUrl } from "./platformSettings.service";
import { isPlatformSessionActive } from "./platformSession.service";
import { assertChannelAvailable } from "./channelAvailability.service";
import { assertNativeConnectionCapacity } from "./planConnectionLimits.service";
import { lockPlanConnectionTenant } from "./planEntitlements.service";
import { assertProductEnabled } from "./productAccess.service";
import { platformRoleCanAccessRequest } from "../middleware/rbac";
import { logAudit, type AuditInput } from "./audit.service";

export const META_CONNECT_NONCE = /^[A-Za-z0-9_-]{43}$/;
export const META_CONNECT_TTL_SECONDS = 600;
export type MetaPublishPlatform = "FACEBOOK" | "INSTAGRAM";
type ReturnPage = "social" | "channels";
export interface MetaConnectActor { tenantId: string; userId: string; authSessionVersion: number; platformSessionId?: string }
interface Asset { id: string; name: string; pageId: string; pageName: string }
interface CredentialAsset extends Asset { encryptedToken: string }
interface Attempt extends MetaConnectActor {
  attemptId: string; platform: MetaPublishPlatform; returnTo: ReturnPage; expiresAt: number;
  redirectUri: string; configFingerprint: string; status: "PENDING" | "SELECT_ASSET" | "ERROR" | "CONNECTED";
  assets?: CredentialAsset[]; encryptedUserToken?: string; accountId?: string;
}
interface DebugToken { scopes: string[]; granular_scopes?: { scope: string; target_ids?: string[] }[] }
const graphVersion = /^v\d+\.\d+$/.test(process.env.META_GRAPH_VERSION ?? "") ? process.env.META_GRAPH_VERSION! : "v25.0";
const GRAPH = `https://graph.facebook.com/${graphVersion}`;
const FAILURE = "Meta connection could not be verified. Check the requested publishing access and reconnect.";
const scopesFor = (platform: MetaPublishPlatform) => platform === "FACEBOOK"
  ? ["pages_show_list", "pages_read_engagement", "pages_manage_posts"]
  : ["pages_show_list", "pages_read_engagement", "pages_read_user_content", "instagram_basic", "instagram_content_publish"];
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const stateKey = (state: string, nonce: string) => `social:meta:state:${hash(`${state}:${nonce}`)}`;
const attemptKey = (actor: MetaConnectActor, id: string) => `social:meta:attempt:{${actor.tenantId}}:${actor.userId}:${id}`;
const invalid = () => new ApiError(ErrorCodes.BAD_REQUEST, 400, FAILURE);
const cleanName = (value: unknown, fallback: string) => typeof value === "string"
  ? Array.from(value).filter(character => character.charCodeAt(0) > 31 && character.charCodeAt(0) !== 127).join("").slice(0, 160) || fallback : fallback;
const idValue = (value: unknown): value is string => typeof value === "string" && /^[1-9][0-9]{0,39}$/.test(value);

function safeOrigin(value: string) {
  const url = new URL(value);
  const local = process.env.NODE_ENV !== "production" && url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if ((!local && url.protocol !== "https:") || url.username || url.password || url.search || url.hash) throw invalid();
  return url.origin;
}
async function configuration() {
  const creds = await getMetaAppCredentials();
  const missing: string[] = [];
  if (!idValue(creds.appId)) missing.push("Meta app ID");
  if (!creds.appSecret?.trim() || /^(?:placeholder|your_|YOUR_)/.test(creds.appSecret)) missing.push("Meta app secret");
  let callbackUrl = ""; let webOrigin = "";
  try { callbackUrl = `${safeOrigin(await getApiUrl())}/api/v1/social/meta/oauth/callback`; } catch { missing.push("HTTPS API callback"); }
  try { webOrigin = safeOrigin(await getWebUrl()); } catch { missing.push("HTTPS web origin"); }
  return { configured: missing.length === 0, missing, callbackUrl, webOrigin, appId: creds.appId ?? "", appSecret: creds.appSecret ?? "" };
}
export async function metaConnectReadiness() {
  const { configured, missing, callbackUrl } = await configuration();
  return { configured, missing, callbackUrl };
}
async function assertActor(db: Pick<Prisma.TransactionClient, "user">, actor: MetaConnectActor) {
  const user = await db.user.findFirst({
    where: { id: actor.userId, tenantId: actor.tenantId, status: "ACTIVE", authSessionVersion: actor.authSessionVersion, tenant: { status: "ACTIVE" } },
    select: { role: true, platformRole: true, customRole: { select: { tenantId: true, permissions: true } }, tenant: { select: { parentTenant: { select: { status: true } } } } },
  });
  const custom = user && (user.role === "TEAM_LEAD" || user.role === "AGENT") ? user.customRole : null;
  if (!user || (user.role === "SUPER_ADMIN" && !platformRoleCanAccessRequest(user.platformRole, "POST", "/api/v1/social/meta/oauth/start")) ||
    (user.tenant?.parentTenant && user.tenant.parentTenant.status !== "ACTIVE") || !RolePermissions[user.role]?.includes(Permissions.SOCIAL_MANAGE) ||
    (custom && (custom.tenantId !== actor.tenantId || !custom.permissions.includes(Permissions.SOCIAL_MANAGE))) ||
    (actor.platformSessionId && !await isPlatformSessionActive(actor.platformSessionId, actor.userId, actor.authSessionVersion))) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Publishing connection permissions changed. Sign in and reconnect.");
  }
  await assertProductEnabled(actor.tenantId, "social_scheduling");
}
async function storeAttempt(row: Attempt) {
  const ttl = Math.ceil((row.expiresAt - Date.now()) / 1000);
  if (ttl <= 0) throw invalid();
  await (await getRedis()).set(attemptKey(row, row.attemptId), JSON.stringify(row), { EX: ttl });
}
function checkAttempt(row: Attempt, actor: MetaConnectActor) {
  if (row.tenantId !== actor.tenantId || row.userId !== actor.userId || row.authSessionVersion !== actor.authSessionVersion ||
    row.platformSessionId !== actor.platformSessionId || row.expiresAt <= Date.now()) throw invalid();
}
async function loadAttempt(actor: MetaConnectActor, id: string) {
  if (!META_CONNECT_NONCE.test(id)) throw invalid();
  const raw = await (await getRedis()).get(attemptKey(actor, id));
  if (!raw) throw invalid();
  const row = JSON.parse(raw) as Attempt; checkAttempt(row, actor); return row;
}
export async function startMetaConnect(actor: MetaConnectActor, platform: MetaPublishPlatform, returnTo: ReturnPage = "social") {
  const config = await configuration();
  if (!config.configured) throw new ApiError(ErrorCodes.CONFLICT, 409, "Meta publishing sign-in is not configured by the platform administrator.");
  await assertActor(prisma, actor); await assertChannelAvailable(platform, actor.tenantId);
  const state = randomBytes(32).toString("base64url"), browserNonce = randomBytes(32).toString("base64url");
  const row: Attempt = { ...actor, attemptId: randomBytes(32).toString("base64url"), platform, returnTo,
    expiresAt: Date.now() + META_CONNECT_TTL_SECONDS * 1000, redirectUri: config.callbackUrl,
    configFingerprint: hash(`${config.appId}:${config.appSecret}`), status: "PENDING" };
  const redis = await getRedis();
  await redis.set(stateKey(state, browserNonce), JSON.stringify(row), { EX: META_CONNECT_TTL_SECONDS });
  await storeAttempt(row);
  const params = new URLSearchParams({ client_id: config.appId, redirect_uri: row.redirectUri, state, response_type: "code", auth_type: "rerequest", scope: scopesFor(platform).join(",") });
  return { authorizationUrl: `https://www.facebook.com/${graphVersion}/dialog/oauth?${params}`, attemptId: row.attemptId,
    expiresInSeconds: META_CONNECT_TTL_SECONDS, state, browserNonce, secure: new URL(config.callbackUrl).protocol === "https:" };
}
// Fixed Graph hosts, redirect rejection and bounded JSON prevent callback data
// from choosing a server destination. Never relay Meta's error strings.
async function providerJson<T>(response: Response): Promise<T> {
  if (!response.ok || !response.body) { await response.body?.cancel(); throw invalid(); }
  const reader = response.body.getReader(), chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    let chunk = await reader.read();
    while (!chunk.done) {
      bytes += chunk.value.byteLength;
      if (bytes > 1_048_576) { await reader.cancel(); throw invalid(); }
      chunks.push(chunk.value);
      chunk = await reader.read();
    }
    const body = Buffer.concat(chunks).toString("utf8");
    const data = JSON.parse(body) as T & { error?: unknown };
    if (data?.error) throw invalid();
    return data;
  } finally { reader.releaseLock(); }
}
async function graph<T>(path: string, token: string, params: Record<string, string> = {}): Promise<T> {
  const url = new URL(`${GRAPH}/${path}`); url.search = new URLSearchParams(params).toString();
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(15000) });
  return providerJson<T>(response);
}
async function exchange(code: string, row: Attempt, config: Awaited<ReturnType<typeof configuration>>) {
  async function tokenRequest(fields: Record<string, string>) {
    const response = await fetch(`${GRAPH}/oauth/access_token`, { method: "POST", body: new URLSearchParams({ client_id: config.appId, client_secret: config.appSecret, ...fields }), redirect: "error", signal: AbortSignal.timeout(15000) });
    const body = await providerJson<{ access_token?: unknown }>(response);
    if (typeof body?.access_token !== "string" || !body.access_token || body.access_token.length > 10000) throw invalid();
    return body.access_token;
  }
  const short = await tokenRequest({ redirect_uri: row.redirectUri, code });
  return tokenRequest({ grant_type: "fb_exchange_token", fb_exchange_token: short });
}
async function discover(token: string, row: Attempt, config: Awaited<ReturnType<typeof configuration>>) {
  const debug = await graph<{ data?: DebugToken & { app_id?: string; user_id?: string; is_valid?: boolean; expires_at?: number } }>("debug_token", `${config.appId}|${config.appSecret}`, { input_token: token });
  const checked = debug.data;
  if (!checked || checked.app_id !== config.appId || !idValue(checked.user_id) || checked.is_valid !== true ||
    (checked.expires_at && checked.expires_at <= Date.now() / 1000) || !Array.isArray(checked.scopes) || !scopesFor(row.platform).every(scope => checked.scopes.includes(scope))) throw invalid();
  const grants = await graph<{ data?: { permission: string; status: string }[] }>("me/permissions", token);
  if (!Array.isArray(grants.data) || !scopesFor(row.platform).every(scope => grants.data!.some(grant => grant.permission === scope && grant.status === "granted"))) throw invalid();
  type Page = { id?: unknown; name?: unknown; access_token?: unknown; tasks?: unknown; instagram_business_account?: { id?: unknown; username?: unknown; account_type?: unknown } };
  const assets: CredentialAsset[] = [];
  let after = "";
  for (let pageNumber = 0; pageNumber < 10; pageNumber++) {
    const pages = await graph<{ data?: Page[]; paging?: { next?: string; cursors?: { after?: string } } }>("me/accounts", token, {
      fields: "id,name,access_token,tasks,instagram_business_account{id,username,account_type}", limit: "25", ...(after && { after }),
    });
    if (!Array.isArray(pages.data)) throw invalid();
    for (const page of pages.data) {
      if (!idValue(page.id) || typeof page.access_token !== "string" || !page.access_token || page.access_token.length > 10000 || !Array.isArray(page.tasks) ||
        !page.tasks.some(task => ["CREATE_CONTENT", "MANAGE", "PROFILE_PLUS_CREATE_CONTENT", "PROFILE_PLUS_FULL_CONTROL"].includes(String(task)))) continue;
      const ig = page.instagram_business_account;
      const id = row.platform === "FACEBOOK" ? page.id : ig?.id;
      if (!idValue(id) || (row.platform === "INSTAGRAM" && !["BUSINESS", "MEDIA_CREATOR", "CREATOR"].includes(String(ig?.account_type)))) continue;
      if (checked.granular_scopes?.some(grant => scopesFor(row.platform).includes(grant.scope) && Array.isArray(grant.target_ids) && !grant.target_ids.includes(page.id as string) && !grant.target_ids.includes(id))) continue;
      assets.push({ id, name: cleanName(row.platform === "FACEBOOK" ? page.name : ig?.username, id), pageId: page.id, pageName: cleanName(page.name, page.id), encryptedToken: encryptToken(page.access_token) });
    }
    if (!pages.paging?.next) return { assets, scopes: checked.scopes };
    const next = pages.paging.cursors?.after;
    if (!next || next === after || next.length > 1024) throw invalid();
    after = next;
  }
  throw invalid();
}
export async function completeMetaConnect(input: { state: string; browserNonce: string; code?: string; denied?: boolean }) {
  if (!META_CONNECT_NONCE.test(input.state) || !META_CONNECT_NONCE.test(input.browserNonce)) throw invalid();
  const raw = await (await getRedis()).getDel(stateKey(input.state, input.browserNonce));
  if (!raw) throw invalid();
  const row = JSON.parse(raw) as Attempt;
  try {
    if (row.expiresAt <= Date.now() || input.denied || !input.code || input.code.length > 4096) throw invalid();
    const config = await configuration();
    if (!config.configured || row.redirectUri !== config.callbackUrl || row.configFingerprint !== hash(`${config.appId}:${config.appSecret}`)) throw invalid();
    await assertActor(prisma, row); await assertChannelAvailable(row.platform, row.tenantId);
    const token = await exchange(input.code, row, config);
    const { assets } = await discover(token, row, config); if (!assets.length) throw invalid();
    await storeAttempt({ ...row, status: "SELECT_ASSET", assets, encryptedUserToken: encryptToken(token) });
  } catch {
    await storeAttempt({ ...row, status: "ERROR" });
  }
  const config = await configuration();
  return new URL(`/${row.returnTo}?metaConnect=${encodeURIComponent(row.attemptId)}`, config.webOrigin).toString();
}
export async function getMetaConnectAttempt(actor: MetaConnectActor, id: string) {
  await assertActor(prisma, actor);
  const row = await loadAttempt(actor, id);
  return { status: row.status, platform: row.platform, assets: (row.assets ?? []).map(({ id: assetId, name, pageId, pageName }) => ({ id: assetId, name, pageId, pageName })),
    ...(row.status === "ERROR" && { error: FAILURE }), ...(row.accountId && { accountId: row.accountId }) };
}
export async function selectMetaConnectAsset(actor: MetaConnectActor, id: string, assetId: string, meta: Pick<AuditInput, "ipAddress" | "userAgent"> = {}) {
  const initial = await loadAttempt(actor, id);
  if (initial.status !== "SELECT_ASSET" || !initial.assets?.some(asset => asset.id === assetId)) throw invalid();
  // Consume only after checking the request's current tenant/user/session binding.
  const raw = await (await getRedis()).getDel(attemptKey(actor, id)); if (!raw) throw invalid();
  const row = JSON.parse(raw) as Attempt; checkAttempt(row, actor);
  let account: { id: string };
  try {
    if (row.status !== "SELECT_ASSET" || !row.assets?.some(asset => asset.id === assetId)) throw invalid();
    const config = await configuration();
    if (!config.configured || row.configFingerprint !== hash(`${config.appId}:${config.appSecret}`) || row.redirectUri !== config.callbackUrl) throw invalid();
    await assertActor(prisma, actor); await assertChannelAvailable(row.platform, actor.tenantId);
    const token = decryptTokenIfNeeded(row.encryptedUserToken); if (!token) throw invalid();
    const fresh = await discover(token, row, config);
    const asset = fresh.assets.find(value => value.id === assetId && value.pageId === row.assets!.find(saved => saved.id === assetId)?.pageId);
    if (!asset) throw invalid();
    account = await prisma.$transaction(async tx => {
      await assertActor(tx, actor); await assertChannelAvailable(row.platform, actor.tenantId); await lockPlanConnectionTenant(tx, actor.tenantId);
      const existing = await tx.socialAccount.findMany({ where: { tenantId: actor.tenantId, platform: row.platform, externalId: asset.id }, take: 2, select: { id: true, updatedAt: true } });
      if (existing.length > 1) throw invalid();
      await assertNativeConnectionCapacity(tx, actor.tenantId, row.platform, { store: "SOCIAL", id: existing[0]?.id, accountId: asset.id });
      if (row.expiresAt <= Date.now()) throw invalid();
      const data = { accessToken: asset.encryptedToken, status: "CONNECTED" as const, connectedAt: new Date(), oauthGrantedScopes: fresh.scopes,
        oauthGrantedAt: new Date(), oauthAuthorizedUserId: actor.userId, oauthRefreshToken: null };
      let saved: { id: string };
      if (existing[0]) {
        const updated = await tx.socialAccount.updateMany({ where: { tenantId: actor.tenantId, id: existing[0].id, platform: row.platform, externalId: asset.id, updatedAt: existing[0].updatedAt }, data });
        if (updated.count !== 1) throw invalid();
        saved = { id: existing[0].id };
      } else saved = await tx.socialAccount.create({ data: { tenantId: actor.tenantId, platform: row.platform, handle: `${row.platform.toLowerCase()}:${asset.id}`, externalId: asset.id, ...data }, select: { id: true } });
      await logAudit({ tenantId: actor.tenantId, userId: actor.userId, action: "UPDATE", resource: "SocialAccount", resourceId: saved.id,
        newValues: { platform: row.platform, externalId: asset.id, authMethod: "OAUTH" }, ...meta }, tx);
      return saved;
    });
  } catch {
    await storeAttempt({ ...row, status: "ERROR", encryptedUserToken: undefined, assets: undefined }).catch(() => undefined);
    throw invalid();
  }
  // The account and audit are durable. A transient status outage or elapsed
  // browser deadline cannot change a committed connection into a failed save.
  await storeAttempt({ ...row, status: "CONNECTED", accountId: account.id, encryptedUserToken: undefined, assets: undefined }).catch(() => undefined);
  return { accountId: account.id, platform: row.platform, externalId: assetId };
}
