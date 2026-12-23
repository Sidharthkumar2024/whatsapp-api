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
/** publish = posts; inbox = customer messages and comment replies. */
export type MetaConnectPurpose = "publish" | "inbox";
type ReturnPage = "social" | "channels" | "instagram";
export interface MetaConnectActor { tenantId: string; userId: string; authSessionVersion: number; platformSessionId?: string }
interface Asset { id: string; name: string; pageId: string; pageName: string }
interface CredentialAsset extends Asset { encryptedToken: string }
interface Attempt extends MetaConnectActor {
  attemptId: string; platform: MetaPublishPlatform; purpose?: MetaConnectPurpose; returnTo: ReturnPage; expiresAt: number;
  redirectUri: string; configFingerprint: string; status: "PENDING" | "SELECT_ASSET" | "ERROR" | "CONNECTED"; error?: string;
  assets?: CredentialAsset[]; encryptedUserToken?: string; accountId?: string;
}
interface DebugToken { scopes: string[]; granular_scopes?: { scope: string; target_ids?: string[] }[] }
const graphVersion = /^v\d+\.\d+$/.test(process.env.META_GRAPH_VERSION ?? "") ? process.env.META_GRAPH_VERSION! : "v25.0";
const GRAPH = `https://graph.facebook.com/${graphVersion}`;
const FAILURE = "Meta connection could not be verified. Check the requested publishing access and reconnect.";
type Target = Pick<Attempt, "platform" | "purpose">;
const purposeOf = (row: Target) => row.purpose ?? "publish";
// Meta must grant every one of these before an account is offered or saved.
function scopesFor(row: Target) {
  if (purposeOf(row) === "inbox") return row.platform === "FACEBOOK"
    ? ["pages_show_list", "pages_read_engagement", "pages_manage_metadata", "pages_messaging"]
    : ["pages_show_list", "pages_read_engagement", "pages_manage_metadata", "instagram_basic", "instagram_manage_messages"];
  return row.platform === "FACEBOOK"
    ? ["pages_show_list", "pages_read_engagement", "pages_manage_posts"]
    : ["pages_show_list", "pages_read_engagement", "pages_read_user_content", "instagram_basic", "instagram_content_publish"];
}
// Comment replies need these as well. Messages still work without them.
const optionalScopesFor = (row: Target) => purposeOf(row) !== "inbox" ? []
  : row.platform === "FACEBOOK" ? ["pages_read_user_content", "pages_manage_engagement"] : ["instagram_manage_comments"];
const PUBLISH_TASKS = ["CREATE_CONTENT", "MANAGE", "PROFILE_PLUS_CREATE_CONTENT", "PROFILE_PLUS_FULL_CONTROL"];
// Meta lets only people who can moderate a Page subscribe it to message events.
const INBOX_TASKS = ["MODERATE", "MANAGE", "PROFILE_PLUS_MODERATE", "PROFILE_PLUS_FULL_CONTROL"];
/** Fixed sentences only: Meta's own error text is never relayed. */
class ConnectFailure extends Error {}
const DENIED = "Meta sign-in was cancelled. Start again and approve the requested access.";
const NOT_GRANTED = "Some access was not approved in Meta. Start again and keep every requested permission switched on.";
const noAssets = (row: Target) => row.platform === "FACEBOOK"
  ? "No Facebook Page was found that you can manage. Ask a Page admin for full control, then start again."
  : "No professional Instagram account linked to a Facebook Page was found. Switch Instagram to a business or creator account, link it to your Page, then start again.";
const taken = () => new ApiError(ErrorCodes.CONFLICT, 409, "This account is already connected to another workspace. Disconnect it there first.");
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
async function assertActor(db: Pick<Prisma.TransactionClient, "user">, actor: MetaConnectActor, purpose: MetaConnectPurpose = "publish") {
  const permission = purpose === "inbox" ? Permissions.TEAM_MANAGE : Permissions.SOCIAL_MANAGE;
  const user = await db.user.findFirst({
    where: { id: actor.userId, tenantId: actor.tenantId, status: "ACTIVE", authSessionVersion: actor.authSessionVersion, tenant: { status: "ACTIVE" } },
    select: { role: true, platformRole: true, customRole: { select: { tenantId: true, permissions: true } }, tenant: { select: { parentTenant: { select: { status: true } } } } },
  });
  const custom = user && (user.role === "TEAM_LEAD" || user.role === "AGENT") ? user.customRole : null;
  if (!user || (user.role === "SUPER_ADMIN" && !platformRoleCanAccessRequest(user.platformRole, "POST", "/api/v1/social/meta/oauth/start")) ||
    (user.tenant?.parentTenant && user.tenant.parentTenant.status !== "ACTIVE") || !RolePermissions[user.role]?.includes(permission) ||
    (custom && (custom.tenantId !== actor.tenantId || !custom.permissions.includes(permission))) ||
    (actor.platformSessionId && !await isPlatformSessionActive(actor.platformSessionId, actor.userId, actor.authSessionVersion))) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Publishing connection permissions changed. Sign in and reconnect.");
  }
  if (purpose === "publish") await assertProductEnabled(actor.tenantId, "social_scheduling");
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
export async function startMetaConnect(actor: MetaConnectActor, platform: MetaPublishPlatform, returnTo: ReturnPage = "social", purpose: MetaConnectPurpose = "publish") {
  const config = await configuration();
  if (!config.configured) throw new ApiError(ErrorCodes.CONFLICT, 409, "Meta sign-in is not configured by the platform administrator.");
  await assertActor(prisma, actor, purpose); await assertChannelAvailable(platform, actor.tenantId);
  const state = randomBytes(32).toString("base64url"), browserNonce = randomBytes(32).toString("base64url");
  const row: Attempt = { ...actor, attemptId: randomBytes(32).toString("base64url"), platform, purpose, returnTo,
    expiresAt: Date.now() + META_CONNECT_TTL_SECONDS * 1000, redirectUri: config.callbackUrl,
    configFingerprint: hash(`${config.appId}:${config.appSecret}`), status: "PENDING" };
  const redis = await getRedis();
  await redis.set(stateKey(state, browserNonce), JSON.stringify(row), { EX: META_CONNECT_TTL_SECONDS });
  await storeAttempt(row);
  const params = new URLSearchParams({ client_id: config.appId, redirect_uri: row.redirectUri, state, response_type: "code", auth_type: "rerequest", scope: [...scopesFor(row), ...optionalScopesFor(row)].join(",") });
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
    (checked.expires_at && checked.expires_at <= Date.now() / 1000) || !Array.isArray(checked.scopes)) throw invalid();
  if (!scopesFor(row).every(scope => checked.scopes.includes(scope))) throw new ConnectFailure(NOT_GRANTED);
  const grants = await graph<{ data?: { permission: string; status: string }[] }>("me/permissions", token);
  if (!Array.isArray(grants.data)) throw invalid();
  if (!scopesFor(row).every(scope => grants.data!.some(grant => grant.permission === scope && grant.status === "granted"))) throw new ConnectFailure(NOT_GRANTED);
  type Page = { id?: unknown; name?: unknown; access_token?: unknown; tasks?: unknown; instagram_business_account?: { id?: unknown; username?: unknown } };
  const tasks = purposeOf(row) === "inbox" ? INBOX_TASKS : PUBLISH_TASKS;
  const assets: CredentialAsset[] = [];
  let after = "";
  for (let pageNumber = 0; pageNumber < 10; pageNumber++) {
    const pages = await graph<{ data?: Page[]; paging?: { next?: string; cursors?: { after?: string } } }>("me/accounts", token, {
      fields: "id,name,access_token,tasks,instagram_business_account{id,username}", limit: "25", ...(after && { after }),
    });
    if (!Array.isArray(pages.data)) throw invalid();
    for (const page of pages.data) {
      if (!idValue(page.id) || typeof page.access_token !== "string" || !page.access_token || page.access_token.length > 10000 || !Array.isArray(page.tasks) ||
        !page.tasks.some(task => tasks.includes(String(task)))) continue;
      const ig = page.instagram_business_account;
      const id = row.platform === "FACEBOOK" ? page.id : ig?.id;
      // Meta fills instagram_business_account only for professional accounts, and
      // has no account_type field here: asking for one fails the whole request.
      if (!idValue(id)) continue;
      if (checked.granular_scopes?.some(grant => scopesFor(row).includes(grant.scope) && Array.isArray(grant.target_ids) && !grant.target_ids.includes(page.id as string) && !grant.target_ids.includes(id))) continue;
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
    if (row.expiresAt <= Date.now() || (!input.denied && (!input.code || input.code.length > 4096))) throw invalid();
    if (input.denied || !input.code) throw new ConnectFailure(DENIED);
    const config = await configuration();
    if (!config.configured || row.redirectUri !== config.callbackUrl || row.configFingerprint !== hash(`${config.appId}:${config.appSecret}`)) throw invalid();
    await assertActor(prisma, row, purposeOf(row)); await assertChannelAvailable(row.platform, row.tenantId);
    const token = await exchange(input.code, row, config);
    const { assets } = await discover(token, row, config); if (!assets.length) throw new ConnectFailure(noAssets(row));
    await storeAttempt({ ...row, status: "SELECT_ASSET", assets, encryptedUserToken: encryptToken(token) });
  } catch (error) {
    await storeAttempt({ ...row, status: "ERROR", ...(error instanceof ConnectFailure && { error: error.message }) });
  }
  const config = await configuration();
  return new URL(`/${row.returnTo}?metaConnect=${encodeURIComponent(row.attemptId)}${purposeOf(row) === "inbox" ? `&metaInbox=${row.platform}` : ""}${row.returnTo === "instagram" ? "&view=account" : ""}`, config.webOrigin).toString();
}
export async function getMetaConnectAttempt(actor: MetaConnectActor, id: string) {
  const row = await loadAttempt(actor, id);
  await assertActor(prisma, actor, purposeOf(row));
  return { status: row.status, platform: row.platform, purpose: purposeOf(row), assets: (row.assets ?? []).map(({ id: assetId, name, pageId, pageName }) => ({ id: assetId, name, pageId, pageName })),
    ...(row.status === "ERROR" && { error: row.error ?? FAILURE }), ...(row.accountId && { accountId: row.accountId }) };
}
/** Ask Meta to send this Page's events here, keeping fields it already sends. */
async function subscribePage(asset: CredentialAsset, row: Attempt, appId: string, scopes: string[]) {
  const token = decryptTokenIfNeeded(asset.encryptedToken); if (!token) throw invalid();
  const path = `${asset.pageId}/subscribed_apps`;
  const current = await graph<{ data?: { id?: unknown; subscribed_fields?: unknown }[] }>(path, token);
  const saved = current.data?.find(app => app.id === appId)?.subscribed_fields;
  const wanted = row.platform === "FACEBOOK" ? ["messages", "messaging_postbacks", ...(scopes.includes("pages_read_user_content") ? ["feed"] : [])]
    // Instagram events follow the linked Page's subscription. "feed" is the
    // field that does not also need Messenger access.
    : ["feed"];
  const fields = [...new Set([...(Array.isArray(saved) ? saved.filter((field): field is string => typeof field === "string" && /^[a-z_]{1,60}$/.test(field)) : []), ...wanted])];
  const response = await fetch(`${GRAPH}/${path}`, { method: "POST", headers: { Authorization: `Bearer ${token}` },
    body: new URLSearchParams({ subscribed_fields: fields.join(",") }), redirect: "error", signal: AbortSignal.timeout(15000) });
  if ((await providerJson<{ success?: unknown }>(response)).success !== true) throw invalid();
}
/** Incoming messages are matched by account ID, so one account serves one workspace. */
async function assertUnclaimed(db: Pick<Prisma.TransactionClient, "instagramAccount" | "socialAccount">, row: Attempt, assetId: string) {
  const other = row.platform === "INSTAGRAM"
    ? await db.instagramAccount.findFirst({ where: { igUserId: assetId, connected: true, tenantId: { not: row.tenantId } }, select: { id: true } })
    : await db.socialAccount.findFirst({ where: { platform: "FACEBOOK", externalId: assetId, status: "CONNECTED", tenantId: { not: row.tenantId } }, select: { id: true } });
  if (other) throw taken();
}
async function saveInstagramInbox(tx: Prisma.TransactionClient, row: Attempt, asset: CredentialAsset) {
  const existing = await tx.instagramAccount.findUnique({ where: { tenantId: row.tenantId }, select: { id: true } });
  await assertNativeConnectionCapacity(tx, row.tenantId, "INSTAGRAM", { store: "INSTAGRAM", id: existing?.id, accountId: asset.id });
  if (row.expiresAt <= Date.now()) throw invalid();
  const data = { igUserId: asset.id, username: asset.name === asset.id ? null : asset.name, pageId: asset.pageId, accessToken: asset.encryptedToken, connected: true, connectedAt: new Date() };
  return tx.instagramAccount.upsert({ where: { tenantId: row.tenantId }, create: { tenantId: row.tenantId, ...data }, update: data, select: { id: true } });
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
    await assertActor(prisma, actor, purposeOf(row)); await assertChannelAvailable(row.platform, actor.tenantId);
    const token = decryptTokenIfNeeded(row.encryptedUserToken); if (!token) throw invalid();
    const fresh = await discover(token, row, config);
    const asset = fresh.assets.find(value => value.id === assetId && value.pageId === row.assets!.find(saved => saved.id === assetId)?.pageId);
    if (!asset) throw invalid();
    const inbox = purposeOf(row) === "inbox";
    if (inbox) { await assertUnclaimed(prisma, row, asset.id); await subscribePage(asset, row, config.appId, fresh.scopes); }
    account = await prisma.$transaction(async tx => {
      await assertActor(tx, actor, purposeOf(row)); await assertChannelAvailable(row.platform, actor.tenantId); await lockPlanConnectionTenant(tx, actor.tenantId);
      if (inbox) await assertUnclaimed(tx, row, asset.id);
      if (inbox && row.platform === "INSTAGRAM") {
        const connected = await saveInstagramInbox(tx, row, asset);
        await logAudit({ tenantId: actor.tenantId, userId: actor.userId, action: "UPDATE", resource: "InstagramAccount", resourceId: connected.id,
          newValues: { platform: row.platform, externalId: asset.id, authMethod: "OAUTH", purpose: "inbox" }, ...meta }, tx);
        return connected;
      }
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
        newValues: { platform: row.platform, externalId: asset.id, authMethod: "OAUTH", ...(inbox && { purpose: "inbox" }) }, ...meta }, tx);
      return saved;
    });
  } catch (error) {
    // Only our own fixed explanations reach the person; everything else stays general.
    const known = error instanceof ConnectFailure ? error.message : error instanceof ApiError && error.statusCode === 409 ? error.message : undefined;
    await storeAttempt({ ...row, status: "ERROR", ...(known && { error: known }), encryptedUserToken: undefined, assets: undefined }).catch(() => undefined);
    throw known ? new ApiError(ErrorCodes.CONFLICT, 409, known) : invalid();
  }
  // The account and audit are durable. A transient status outage or elapsed
  // browser deadline cannot change a committed connection into a failed save.
  await storeAttempt({ ...row, status: "CONNECTED", accountId: account.id, encryptedUserToken: undefined, assets: undefined }).catch(() => undefined);
  return { accountId: account.id, platform: row.platform, externalId: assetId };
}
