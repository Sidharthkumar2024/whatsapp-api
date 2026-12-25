import { Worker } from "bullmq";
import {
  prisma,
  MetaAdsConnection,
  MetaAdsLeadForm,
  MetaAdsAudience,
  MetaAudienceStatus,
  LeadStatus,
  LifecycleStage,
} from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { decryptTokenIfNeeded, encryptToken } from "../lib/tokenCrypto";
import { META_GRAPH_BASE } from "../lib/metaGraph";
import {
  getMetaLeadSyncQueue,
  getQueueConnection,
  QueueNames,
  trackWorker,
  type MetaLeadSyncJobData,
} from "../lib/queue";
import { specToWhere, type SegmentFilterSpec } from "./segment.service";
import { accumulateLeads } from "./metaLeadPaging";
import { audienceUsersBody } from "./metaAudiencePayload";
import {
  extractContactFields,
  hashPhoneForMeta,
  normalizePhone,
  type MetaFieldDatum,
} from "./metaContactFields";

// ----------------------------------------------------------------------------
// Meta Marketing API client (PRD §3.3.6, Phase 4 slice 1).
//
// One connection per tenant. Operators paste a long-lived user access token
// + ad account id today (slice 1); slice 2 will wire the proper OAuth flow
// via Meta Business Login and System Users. We store the token encrypted
// using the same envelope helper that protects the WABA token.
//
// All HTTP calls go through callMeta() so we centralize: graph version,
// timeout, auth-header injection, 400/401/403 error parsing, retry caps.
// ----------------------------------------------------------------------------

const GRAPH_BASE = process.env.META_GRAPH_VERSION
  ? `https://graph.facebook.com/${process.env.META_GRAPH_VERSION}`
  : META_GRAPH_BASE;
const REQUEST_TIMEOUT_MS = 15_000;

function stripActPrefix(id: string): string {
  return id.startsWith("act_") ? id.slice(4) : id;
}

interface CallOpts {
  method?: "GET" | "POST" | "DELETE";
  path: string; // starts with "/", e.g. "/me", "/act_123/campaigns"
  accessToken: string;
  query?: Record<string, string | number | undefined>;
  // Body for POST. Kept simple — slice 1 is mostly reads.
  body?: Record<string, unknown>;
}

async function callMeta<T>(opts: CallOpts): Promise<T> {
  const url = new URL(`${GRAPH_BASE}${opts.path}`);
  for (const [k, v] of Object.entries(opts.query ?? {})) {
    if (v !== undefined && v !== null && v !== "") {
      url.searchParams.set(k, String(v));
    }
  }
  url.searchParams.set("access_token", opts.accessToken);

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), REQUEST_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(url.toString(), {
      method: opts.method ?? "GET",
      headers: {
        "Content-Type": "application/json",
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      signal: ctl.signal,
    });
  } catch (err) {
    if ((err as Error).name === "AbortError") {
      throw new ApiError(
        ErrorCodes.INTERNAL_SERVER_ERROR,
        504,
        `Meta Graph API timed out after ${REQUEST_TIMEOUT_MS}ms`,
      );
    }
    throw new ApiError(
      ErrorCodes.INTERNAL_SERVER_ERROR,
      502,
      `Meta Graph API request failed: ${(err as Error).message}`,
    );
  } finally {
    clearTimeout(timer);
  }

  const text = await response.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      // Non-JSON response shouldn't happen for the Graph API but bail
      // out cleanly if it does.
      throw new ApiError(
        ErrorCodes.INTERNAL_SERVER_ERROR,
        502,
        `Meta Graph API returned non-JSON: ${text.slice(0, 200)}`,
      );
    }
  }

  if (!response.ok) {
    const graphError =
      (parsed as { error?: { message?: string; code?: number } } | null)?.error ?? null;
    const message =
      graphError?.message ?? `Meta Graph API error (HTTP ${response.status})`;
    // 401/403 means the token is invalid — surface as 401 so the UI can
    // prompt re-connect.
    const status =
      response.status === 401 || response.status === 403 ? 401 : 502;
    throw new ApiError(
      status === 401 ? ErrorCodes.UNAUTHORIZED : ErrorCodes.INTERNAL_SERVER_ERROR,
      status,
      message,
    );
  }
  return (parsed ?? {}) as T;
}

// ----------------------------------------------------------------------------
// Connection lifecycle
// ----------------------------------------------------------------------------

interface MetaAdAccountSummary {
  id: string; // "act_<numeric>"
  account_id: string; // numeric only
  name?: string;
  currency?: string;
  timezone_name?: string;
  business?: { id: string; name?: string };
}

/**
 * Validate the access token + ad account by hitting Meta's own endpoint.
 * Returns the canonical account metadata; throws ApiError on auth failure
 * or if the account isn't visible from the token.
 */
export async function validateMetaAdsToken(args: {
  accessToken: string;
  adAccountId: string;
}): Promise<MetaAdAccountSummary> {
  const cleanId = stripActPrefix(args.adAccountId);
  return callMeta<MetaAdAccountSummary>({
    path: `/act_${cleanId}`,
    accessToken: args.accessToken,
    query: {
      fields: "id,account_id,name,currency,timezone_name,business{id,name}",
    },
  });
}

/**
 * Upsert the tenant's connection. Encrypts the access token before write.
 */
export async function saveMetaAdsConnection(args: {
  tenantId: string;
  accessToken: string;
  adAccountId: string;
  authMethod?: "MANUAL" | "OAUTH";
  tokenExpiresAt?: Date | null;
}): Promise<MetaAdsConnection> {
  const summary = await validateMetaAdsToken({
    accessToken: args.accessToken,
    adAccountId: args.adAccountId,
  });
  const encrypted = encryptToken(args.accessToken);
  const cleanId = stripActPrefix(args.adAccountId);

  return prisma.metaAdsConnection.upsert({
    where: { tenantId: args.tenantId },
    create: {
      tenantId: args.tenantId,
      accessToken: encrypted,
      adAccountId: cleanId,
      adAccountName: summary.name ?? null,
      businessName: summary.business?.name ?? null,
      currency: summary.currency ?? null,
      timeZoneName: summary.timezone_name ?? null,
      lastSyncedAt: new Date(),
      lastSyncError: null,
      authMethod: args.authMethod ?? "MANUAL",
      tokenExpiresAt: args.tokenExpiresAt ?? null,
      lastAuthenticatedAt: new Date(),
    },
    update: {
      accessToken: encrypted,
      adAccountId: cleanId,
      adAccountName: summary.name ?? null,
      businessName: summary.business?.name ?? null,
      currency: summary.currency ?? null,
      timeZoneName: summary.timezone_name ?? null,
      lastSyncedAt: new Date(),
      lastSyncError: null,
      authMethod: args.authMethod ?? "MANUAL",
      tokenExpiresAt: args.tokenExpiresAt ?? null,
      lastAuthenticatedAt: new Date(),
    },
  });
}

export async function getMetaAdsConnection(
  tenantId: string,
): Promise<MetaAdsConnection | null> {
  return prisma.metaAdsConnection.findUnique({ where: { tenantId } });
}

export async function deleteMetaAdsConnection(tenantId: string): Promise<void> {
  await prisma.metaAdsConnection.deleteMany({ where: { tenantId } });
}

/**
 * Returns the decrypted access token. Throws if no connection exists or
 * the envelope is corrupt.
 */
async function getDecryptedToken(tenantId: string): Promise<{
  token: string;
  adAccountId: string;
  savedToken: string;
}> {
  const conn = await prisma.metaAdsConnection.findUnique({
    where: { tenantId },
  });
  if (!conn) {
    throw new ApiError(
      ErrorCodes.NOT_FOUND,
      404,
      "No Meta Ads connection. Connect an ad account first.",
    );
  }
  const token = decryptTokenIfNeeded(conn.accessToken);
  if (!token) {
    throw new ApiError(
      ErrorCodes.INTERNAL_SERVER_ERROR,
      500,
      "Meta access token failed to decrypt.",
    );
  }
  return { token, adAccountId: conn.adAccountId, savedToken: conn.accessToken };
}

export const TARGETING_SEARCH_KINDS = ["LOCATION", "INTEREST", "DEMOGRAPHIC"] as const;
export type TargetingSearchKind = (typeof TARGETING_SEARCH_KINDS)[number];
export interface MetaTargetingChoice {
  id: string;
  name: string;
  kind: TargetingSearchKind;
  countryCode?: string;
  category?: string;
}

// Bounded read using the existing tenant connection. Never follow Graph's
// paging URLs or return raw upstream errors; auth stays in the header.
// https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/reference/targeting-search
export async function searchMetaTargeting(input: { tenantId: string; kind: TargetingSearchKind; q: string }): Promise<{
  choices: MetaTargetingChoice[]; accountId: string; truncated: boolean;
}> {
  const query = input.q.trim();
  if (!TARGETING_SEARCH_KINDS.includes(input.kind) || query.length < 2 || query.length > 100) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose a targeting category and search using 2 to 100 characters.");
  const { token, adAccountId } = await getDecryptedToken(input.tenantId);
  const choices: MetaTargetingChoice[] = [], seen = new Set<string>(), cursors = new Set<string>();
  const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const maxResults = 25, pageSize = 100, maxPages = 3, maxBytes = 512 * 1024;
  let after: string | undefined, truncated = false;
  const searchable = (text: string) => text.normalize("NFKC").toLocaleLowerCase();
  const needle = searchable(query);
  try {
    for (let page = 0; page < maxPages; page++) {
      const url = new URL(`${GRAPH_BASE}/search`);
      url.searchParams.set("type", input.kind === "LOCATION" ? "adgeolocation" : input.kind === "INTEREST" ? "adinterest" : "adTargetingCategory");
      url.searchParams.set("limit", String(pageSize));
      if (input.kind === "DEMOGRAPHIC") url.searchParams.set("class", "demographics");
      else url.searchParams.set("q", query);
      if (input.kind === "LOCATION") url.searchParams.set("location_types", JSON.stringify(["city", "region", "country"]));
      if (after) url.searchParams.set("after", after);
      const response = await fetch(url, { method: "GET", headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }, signal, redirect: "error" });
      if (!response.ok) {
        await response.body?.cancel();
        throw new ApiError(response.status === 401 || response.status === 403 ? ErrorCodes.UNAUTHORIZED : ErrorCodes.INTERNAL_SERVER_ERROR, response.status === 401 || response.status === 403 ? 401 : 502,
          response.status === 401 || response.status === 403 ? "Meta targeting search was not authorized. Reconnect your ad account and check its permissions." : "Meta targeting search is unavailable for this connection. Try again or check the account in Meta.");
      }
      if (!response.body || Number(response.headers.get("content-length")) > maxBytes) throw new Error("Invalid targeting response");
      const reader = response.body.getReader(), chunks: Uint8Array[] = [];
      let length = 0;
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          length += value.byteLength;
          if (length > maxBytes) throw new Error("Targeting response too large");
          chunks.push(value);
        }
      } catch (error) { await reader.cancel().catch(() => undefined); throw error; }
      finally { reader.releaseLock(); }
      const data = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
        data?: unknown; error?: unknown; paging?: { cursors?: { after?: unknown }; next?: unknown };
      };
      if (data.error || !Array.isArray(data.data)) throw new Error("Invalid targeting response");
      if (data.data.length > pageSize) truncated = true;
      for (const candidate of data.data.slice(0, pageSize)) {
        if (!candidate || typeof candidate !== "object") continue;
        const row = candidate as Record<string, unknown>;
        const rawId = input.kind === "LOCATION" ? row.key ?? row.id : row.id;
        const id = typeof rawId === "string" ? rawId.trim() : typeof rawId === "number" && Number.isSafeInteger(rawId) && rawId > 0 ? String(rawId) : "";
        const name = typeof row.name === "string" ? row.name.trim().replace(/\s+/g, " ").slice(0, 256) : "";
        if (!id || id.length > 100 || !name || seen.has(id)) continue;
        const path = Array.isArray(row.path) ? row.path.filter((part): part is string => typeof part === "string").slice(0, 8).join(" / ").slice(0, 256) : "";
        const category = input.kind === "LOCATION" ? typeof row.type === "string" ? row.type.slice(0, 80) : "" : path || (typeof row.type === "string" ? row.type.slice(0, 80) : "");
        if (input.kind === "DEMOGRAPHIC" && !searchable(`${name} ${category}`).includes(needle)) continue;
        seen.add(id);
        if (choices.length === maxResults) { truncated = true; continue; }
        const country = typeof row.country_code === "string" ? row.country_code : row.type === "country" ? id : "";
        choices.push({ id, name, kind: input.kind, ...(/^[A-Za-z]{2}$/.test(country) ? { countryCode: country.toUpperCase() } : {}), ...(category ? { category } : {}) });
      }
      const nextCursor = data.paging?.cursors?.after;
      // A final page can carry cursors without a next link.
      if (!data.paging?.next) break;
      if (typeof nextCursor !== "string" || !nextCursor || nextCursor.length > 2048 || cursors.has(nextCursor)) { truncated = true; break; }
      if (choices.length >= maxResults || page === maxPages - 1) { truncated = true; break; }
      cursors.add(nextCursor); after = nextCursor;
    }
    return { choices, accountId: adAccountId, truncated };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(ErrorCodes.INTERNAL_SERVER_ERROR, signal.aborted ? 504 : 502,
      signal.aborted ? "Meta targeting search timed out. Try again." : "Meta targeting search could not be verified. Try again or check the connected ad account.");
  }
}

// ----------------------------------------------------------------------------
// Reads — campaigns + insights
// ----------------------------------------------------------------------------

export interface MetaCampaign {
  id: string;
  name: string;
  status: string; // ACTIVE / PAUSED / DELETED / ARCHIVED
  effective_status: string;
  objective?: string;
  daily_budget?: string; // micros (string per Marketing API)
  lifetime_budget?: string; // micros
  created_time?: string;
  updated_time?: string;
}

interface CampaignListResponse {
  data: MetaCampaign[];
  paging?: { cursors?: { before?: string; after?: string } };
}

export async function listCampaigns(args: {
  tenantId: string;
  limit?: number;
}): Promise<MetaCampaign[]> {
  const { token, adAccountId } = await getDecryptedToken(args.tenantId);
  const fields =
    "id,name,status,effective_status,objective,daily_budget,lifetime_budget,created_time,updated_time";
  const result = await callMeta<CampaignListResponse>({
    path: `/act_${adAccountId}/campaigns`,
    accessToken: token,
    query: {
      fields,
      limit: args.limit ?? 50,
    },
  });
  // Stamp success on the connection so the UI shows when we last reached Meta.
  await prisma.metaAdsConnection.update({
    where: { tenantId: args.tenantId },
    data: { lastSyncedAt: new Date(), lastSyncError: null },
  });
  return result.data ?? [];
}

export interface MetaCampaignInsights {
  campaign_id: string;
  date_start?: string;
  date_stop?: string;
  impressions?: string;
  clicks?: string;
  ctr?: string; // percentage as string
  cpc?: string; // currency micros
  spend?: string; // currency micros
  reach?: string;
  frequency?: string;
  unique_clicks?: string;
}

export async function getCampaignInsights(args: {
  tenantId: string;
  campaignId: string;
  datePreset?:
    | "today"
    | "yesterday"
    | "last_7d"
    | "last_14d"
    | "last_28d"
    | "last_30d"
    | "this_month"
    | "last_month";
}): Promise<MetaCampaignInsights | null> {
  const { token } = await getDecryptedToken(args.tenantId);
  const fields =
    "impressions,clicks,ctr,cpc,spend,reach,frequency,unique_clicks,date_start,date_stop";
  const result = await callMeta<{ data: MetaCampaignInsights[] }>({
    path: `/${args.campaignId}/insights`,
    accessToken: token,
    query: {
      fields,
      date_preset: args.datePreset ?? "last_7d",
    },
  });
  const row = result.data?.[0];
  if (!row) return null;
  return { ...row, campaign_id: args.campaignId };
}

/**
 * Bulk-fetch insights for the campaigns we just listed so the UI doesn't
 * have to round-trip the server N times. Insights API returns one row per
 * campaign for the given preset.
 */
export async function getAccountInsightsByCampaign(args: {
  tenantId: string;
  datePreset?: "today" | "yesterday" | "last_7d" | "last_28d" | "this_month";
}): Promise<Record<string, MetaCampaignInsights>> {
  const { token, adAccountId } = await getDecryptedToken(args.tenantId);
  const fields =
    "campaign_id,impressions,clicks,ctr,cpc,spend,reach,frequency,unique_clicks,date_start,date_stop";
  const result = await callMeta<{ data: MetaCampaignInsights[] }>({
    path: `/act_${adAccountId}/insights`,
    accessToken: token,
    query: {
      fields,
      level: "campaign",
      date_preset: args.datePreset ?? "last_7d",
    },
  });
  const map: Record<string, MetaCampaignInsights> = {};
  for (const row of result.data ?? []) {
    if (row.campaign_id) {
      map[row.campaign_id] = row;
    }
  }
  return map;
}

export type MetaAdsDailyDatePreset = "today" | "yesterday" | "last_7d" | "last_28d" | "this_month";
export interface MetaAdsDailyInsight {
  dateStart: string;
  dateStop: string;
  spend: number | null;
  clicks: number | null;
  impressions: number | null;
}
export interface MetaAdsDailyInsights {
  accountId: string;
  datePreset: MetaAdsDailyDatePreset;
  rows: MetaAdsDailyInsight[];
  truncated: boolean;
}

/** Account totals per returned Meta day. Missing values and omitted days are not zero. */
export async function getAccountDailyInsights(args: { tenantId: string; datePreset: MetaAdsDailyDatePreset }): Promise<MetaAdsDailyInsights> {
  if (!["today", "yesterday", "last_7d", "last_28d", "this_month"].includes(args.datePreset)) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose an available daily-insights date range.");
  const { token, adAccountId, savedToken } = await getDecryptedToken(args.tenantId);
  const cleanId = stripActPrefix(adAccountId);
  if (!/^[0-9]{1,40}$/.test(cleanId)) throw new ApiError(ErrorCodes.INTERNAL_SERVER_ERROR, 502, "The saved Meta ad account is unavailable for daily insights.");
  const rows = new Map<string, MetaAdsDailyInsight>(), cursors = new Set<string>();
  let after: string | undefined, truncated = false;
  const day = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value + "T00:00:00Z")) && new Date(value + "T00:00:00Z").toISOString().slice(0, 10) === value;
  const metric = (value: unknown, integer = false): number | null => {
    if (typeof value !== "string" || !/^\d+(?:\.\d+)?$/.test(value.trim())) return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed <= Number.MAX_SAFE_INTEGER && (!integer || Number.isSafeInteger(parsed)) ? parsed : null;
  };
  try {
    for (let page = 0; page < 3; page++) {
      const result = await callMeta<{ data?: unknown; error?: unknown; paging?: { cursors?: { after?: unknown }; next?: unknown } }>({
        path: `/act_${cleanId}/insights`, accessToken: token,
        query: { fields: "date_start,date_stop,spend,clicks,impressions", level: "account", time_increment: 1, date_preset: args.datePreset, limit: 100, after },
      });
      if (!result || result.error || !Array.isArray(result.data)) throw new Error("Invalid daily-insights response");
      if (result.data.length > 100) truncated = true;
      for (const candidate of result.data.slice(0, 100)) {
        if (!candidate || typeof candidate !== "object") throw new Error("Invalid daily-insights row");
        const row = candidate as Record<string, unknown>;
        if (!day(row.date_start) || !day(row.date_stop) || row.date_start !== row.date_stop) throw new Error("Invalid daily date bucket");
        const normalized = { dateStart: row.date_start, dateStop: row.date_stop, spend: metric(row.spend), clicks: metric(row.clicks, true), impressions: metric(row.impressions, true) };
        const prior = rows.get(normalized.dateStart);
        if (prior && JSON.stringify(prior) !== JSON.stringify(normalized)) throw new Error("Conflicting daily date bucket");
        if (rows.size >= 100 && !prior) { truncated = true; continue; }
        rows.set(normalized.dateStart, normalized);
      }
      if (!result.paging?.next) break;
      const cursor = result.paging.cursors?.after;
      // Never follow paging.next: reconstruct only this saved account's fixed edge.
      if (typeof cursor !== "string" || !cursor || cursor.length > 2048 || cursors.has(cursor) || page === 2 || rows.size >= 100) { truncated = true; break; }
      cursors.add(cursor); after = cursor;
    }
    const current = await prisma.metaAdsConnection.findUnique({ where: { tenantId: args.tenantId }, select: { adAccountId: true, accessToken: true } });
    if (!current || current.adAccountId !== adAccountId || current.accessToken !== savedToken) throw new ApiError(ErrorCodes.CONFLICT, 409, "The saved Meta ad account changed while daily insights were loading. Reopen Meta Ads and load the report again.");
    return { accountId: adAccountId, datePreset: args.datePreset, rows: [...rows.values()].sort((a, b) => a.dateStart.localeCompare(b.dateStart)), truncated };
  } catch (error) {
    if (error instanceof ApiError && error.statusCode === 409) throw error;
    // Do not expose raw provider text, pagination URLs or the saved access token.
    if (error instanceof ApiError && error.statusCode === 401) throw new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Meta daily insights were not authorized. Reconnect the ad account and review its permissions.");
    throw new ApiError(ErrorCodes.INTERNAL_SERVER_ERROR, error instanceof ApiError && error.statusCode === 504 ? 504 : 502, "Meta daily insights could not be verified. Try again or check the connected ad account.");
  }
}

// ----------------------------------------------------------------------------
// Lead Ads → CRM auto-sync (PRD §3.3.6 slice 2).
//
// Flow:
//   1. discoverLeadForms() lists every leadgen_form in the connected ad
//      account so operators can pick which to subscribe to. We pull form
//      id + name + owning page so the UI can disambiguate identically-
//      named forms across multiple FB pages.
//   2. subscribeLeadForm() upserts a MetaAdsLeadForm row.
//   3. The scan worker hits every active form's /<form_id>/leads endpoint
//      every few minutes, filtering on time_created > lastFetchedAt to
//      avoid re-importing the same entries.
//   4. importLead() maps the form's field_data to Contact fields and
//      creates a Contact + Lead in NexaFlow.
//
// Failure handling is per-form: one broken form (expired permission,
// deleted form) must not stop other forms in the same tenant. We persist
// `lastFetchError` so operators can see why an individual form stopped
// importing.
// ----------------------------------------------------------------------------

export interface MetaLeadForm {
  id: string;
  name?: string;
  status?: string;
  page?: { id: string; name?: string };
  created_time?: string;
}

interface PagedListResponse<T> {
  data: T[];
  paging?: { cursors?: { before?: string; after?: string }; next?: string };
}

/**
 * Discover every leadgen_form attached to the ad account's pages. Meta
 * returns forms scoped to whichever pages the access token can read; we
 * pass-through whatever it returns.
 */
export async function discoverLeadForms(
  tenantId: string,
): Promise<MetaLeadForm[]> {
  const { token, adAccountId } = await getDecryptedToken(tenantId);

  // Marketing API doesn't expose a single "all forms in this ad account"
  // endpoint — leadgen_forms live on Pages. So we first enumerate the
  // ad account's owned pages and then fan out one /<page>/leadgen_forms
  // call per page. Bounded to the first 25 pages to keep the latency
  // reasonable; most tenants have <5.
  type PageRow = { id: string; name?: string };
  const pagesResp = await callMeta<PagedListResponse<PageRow>>({
    path: `/act_${adAccountId}/promote_pages`,
    accessToken: token,
    query: { fields: "id,name", limit: 25 },
  });
  const pages = pagesResp.data ?? [];

  const collected: MetaLeadForm[] = [];
  for (const page of pages) {
    try {
      const formsResp = await callMeta<PagedListResponse<MetaLeadForm>>({
        path: `/${page.id}/leadgen_forms`,
        accessToken: token,
        query: { fields: "id,name,status,created_time", limit: 50 },
      });
      for (const f of formsResp.data ?? []) {
        collected.push({
          ...f,
          page: { id: page.id, name: page.name },
        });
      }
    } catch (err) {
      // Skip pages the token can't read — common for shared agency setups
      // where the page-token didn't get the leadgen permission.
      console.warn(
        `[meta-ads] discover skipping page ${page.id}:`,
        (err as Error).message,
      );
    }
  }
  return collected;
}

export interface SubscribeLeadFormInput {
  tenantId: string;
  formId: string;
  formName?: string;
  pageId?: string;
  pageName?: string;
  importTag?: string;
}

export async function subscribeLeadForm(
  input: SubscribeLeadFormInput,
): Promise<MetaAdsLeadForm> {
  // Sanity check — operator must already have a connection before they
  // can subscribe to a form.
  const conn = await getMetaAdsConnection(input.tenantId);
  if (!conn) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Connect a Meta Ads account before subscribing to lead forms.",
    );
  }
  return prisma.metaAdsLeadForm.upsert({
    where: {
      tenantId_formId: {
        tenantId: input.tenantId,
        formId: input.formId,
      },
    },
    create: {
      tenantId: input.tenantId,
      formId: input.formId,
      formName: input.formName ?? null,
      pageId: input.pageId ?? null,
      pageName: input.pageName ?? null,
      importTag: input.importTag?.trim() || null,
      isActive: true,
    },
    update: {
      formName: input.formName ?? null,
      pageId: input.pageId ?? null,
      pageName: input.pageName ?? null,
      importTag: input.importTag?.trim() || null,
      isActive: true,
      lastFetchError: null,
    },
  });
}

export async function listSubscribedLeadForms(
  tenantId: string,
): Promise<MetaAdsLeadForm[]> {
  return prisma.metaAdsLeadForm.findMany({
    where: { tenantId },
    orderBy: [{ isActive: "desc" }, { createdAt: "desc" }],
  });
}

export async function unsubscribeLeadForm(args: {
  tenantId: string;
  id: string;
}): Promise<void> {
  await prisma.metaAdsLeadForm.deleteMany({
    where: { id: args.id, tenantId: args.tenantId },
  });
}

// ----------------------------------------------------------------------------
// Lead → Contact mapping
// ----------------------------------------------------------------------------

interface MetaLead {
  id: string;
  created_time: string;
  field_data: MetaFieldDatum[];
}

const FRESH_LEAD_MS = 24 * 60 * 60 * 1000;

async function importLead(args: {
  tenantId: string;
  form: MetaAdsLeadForm;
  metaLead: MetaLead;
}): Promise<"created" | "merged" | "skipped"> {
  // Idempotency: never import the same Meta lead twice. Overlapping scans, the
  // second-granularity time filter, or a crash between import and the
  // lastFetchedAt update would otherwise create duplicate Lead rows.
  const alreadyImported = await prisma.lead.findFirst({
    where: { tenantId: args.tenantId, metaLeadId: args.metaLead.id },
    select: { id: true },
  });
  if (alreadyImported) return "skipped";

  const extracted = extractContactFields(args.metaLead.field_data);
  const normalizedPhone = extracted.phoneNumber
    ? normalizePhone(extracted.phoneNumber)
    : null;
  // Without a phone we can't message the lead via WhatsApp later, so skip
  // and let the operator see the form's importedCount stay flat. Slice 3
  // can offer an email-only fallback if there's demand.
  if (!normalizedPhone) return "skipped";

  const importTag = args.form.importTag?.trim();
  const tagsToAdd = importTag ? [importTag] : [];

  // Upsert contact. If a contact with this phone exists in the tenant, we
  // merge tags + refresh name/email rather than create a duplicate.
  const existing = await prisma.contact.findUnique({
    where: {
      tenantId_phoneNumber: {
        tenantId: args.tenantId,
        phoneNumber: normalizedPhone,
      },
    },
    select: { id: true, tags: true, name: true, email: true },
  });

  let contactId: string;
  let outcome: "created" | "merged";
  if (existing) {
    const mergedTags = Array.from(
      new Set([...(existing.tags ?? []), ...tagsToAdd]),
    );
    await prisma.contact.update({
      where: { id: existing.id },
      data: {
        tags: mergedTags,
        name: existing.name || extracted.name || existing.name,
        email: existing.email || extracted.email,
      },
    });
    contactId = existing.id;
    outcome = "merged";
  } else {
    const created = await prisma.contact.create({
      data: {
        tenantId: args.tenantId,
        phoneNumber: normalizedPhone,
        name: extracted.name ?? "Meta Lead",
        email: extracted.email ?? null,
        tags: tagsToAdd,
        source: "META_ADS", // lead-source attribution (feeds Segments)
        lifecycleStage: LifecycleStage.LEAD,
      },
      select: { id: true },
    });
    contactId = created.id;
    outcome = "created";
  }

  // Always create a Lead row pointing at this contact so the pipeline
  // surfaces the new entry. Use the Meta lead id in the title so operators
  // can correlate with the Meta UI.
  const lead = await prisma.lead.create({
    data: {
      tenantId: args.tenantId,
      contactId,
      title: `Meta Lead Ad — ${args.form.formName ?? args.form.formId}`,
      description: `Source: Meta Lead Ad form ${args.form.formId} (Meta lead id ${args.metaLead.id})`,
      status: LeadStatus.NEW,
      metaLeadId: args.metaLead.id,
    },
  });

  // Only a fresh lead starts chatbots: the first sync of a form also brings in months of old ones.
  if (Date.now() - Date.parse(args.metaLead.created_time) < FRESH_LEAD_MS) {
    const { dispatchFlowTriggers } = await import("./flow/flowTrigger.service");
    const event = { tenantId: args.tenantId, contactId };
    await dispatchFlowTriggers({ ...event, trigger: "lead_created", initialVars: { leadId: lead.id, leadTitle: lead.title, source: "meta_ads" } });
    if (importTag && !existing?.tags.includes(importTag)) await dispatchFlowTriggers({ ...event, trigger: "tag_added", tag: importTag });
  }

  return outcome;
}

// ----------------------------------------------------------------------------
// Polling worker
// ----------------------------------------------------------------------------

interface SyncResult {
  fetched: number;
  imported: number;
  merged: number;
  skipped: number;
}

async function syncOneForm(form: MetaAdsLeadForm): Promise<SyncResult> {
  const { token } = await getDecryptedToken(form.tenantId);

  // Meta's filtering operator wants a unix-second timestamp.
  const since = form.lastFetchedAt
    ? Math.floor(form.lastFetchedAt.getTime() / 1000)
    : 0;

  // Follow cursor pagination — a single page (limit 50) would silently drop
  // leads when a form gets >50 between scans, because lastFetchedAt then jumps
  // past them. Capped so one runaway form can't monopolize the scan.
  const leads = await accumulateLeads<MetaLead>(
    (after) =>
      callMeta<PagedListResponse<MetaLead>>({
        path: `/${form.formId}/leads`,
        accessToken: token,
        query: {
          fields: "id,created_time,field_data",
          limit: 50,
          ...(since > 0 && {
            filtering: JSON.stringify([
              { field: "time_created", operator: "GREATER_THAN", value: since },
            ]),
          }),
          ...(after ? { after } : {}),
        },
      }),
    20,
  );
  let imported = 0;
  let merged = 0;
  let skipped = 0;
  for (const m of leads) {
    try {
      const outcome = await importLead({
        tenantId: form.tenantId,
        form,
        metaLead: m,
      });
      if (outcome === "created") imported += 1;
      else if (outcome === "merged") merged += 1;
      else skipped += 1;
    } catch (err) {
      skipped += 1;
      console.warn(
        `[meta-leadsync] form=${form.formId} lead=${m.id} import failed:`,
        (err as Error).message,
      );
    }
  }

  await prisma.metaAdsLeadForm.update({
    where: { id: form.id },
    data: {
      lastFetchedAt: new Date(),
      lastFetchError: null,
      importedCount: { increment: imported + merged },
    },
  });

  return { fetched: leads.length, imported, merged, skipped };
}

async function scanAllLeadForms(): Promise<{
  forms: number;
  imported: number;
  merged: number;
  skipped: number;
  errored: number;
}> {
  const forms = await prisma.metaAdsLeadForm.findMany({
    where: { isActive: true },
    take: 200,
  });
  let imported = 0;
  let merged = 0;
  let skipped = 0;
  let errored = 0;
  for (const form of forms) {
    try {
      const result = await syncOneForm(form);
      imported += result.imported;
      merged += result.merged;
      skipped += result.skipped;
    } catch (err) {
      errored += 1;
      const message = (err as Error).message ?? "unknown";
      await prisma.metaAdsLeadForm
        .update({
          where: { id: form.id },
          data: { lastFetchError: message },
        })
        .catch(() => undefined);
      console.warn(
        `[meta-leadsync] form=${form.formId} skipped:`,
        message,
      );
    }
  }
  return { forms: forms.length, imported, merged, skipped, errored };
}

const SCAN_INTERVAL_MS = 10 * 60 * 1000; // 10 minutes
const SCAN_JOB_NAME = "scan";

let leadSyncWorker: Worker<MetaLeadSyncJobData> | null = null;

export async function startMetaLeadSyncWorker(): Promise<void> {
  if (leadSyncWorker) return;
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    console.warn(
      "[meta-leadsync] database unavailable; worker not started.",
    );
    return;
  }
  const q = getMetaLeadSyncQueue();
  try {
    await q.removeJobScheduler(SCAN_JOB_NAME).catch(() => undefined);
    await q.upsertJobScheduler(
      SCAN_JOB_NAME,
      { every: SCAN_INTERVAL_MS },
      { name: SCAN_JOB_NAME, data: { kind: "scan" } },
    );
  } catch (err) {
    console.warn(
      "[meta-leadsync] could not register scan scheduler:",
      (err as Error).message,
    );
    return;
  }
  leadSyncWorker = new Worker<MetaLeadSyncJobData>(
    QueueNames.META_LEAD_SYNC,
    async (job) => {
      if (job.name !== SCAN_JOB_NAME) return { skipped: true };
      return scanAllLeadForms();
    },
    { connection: getQueueConnection(), concurrency: 1 },
  );
  leadSyncWorker.on("failed", (job, err) => {
    console.error(
      `[meta-leadsync] job ${job?.id} (${job?.name}) failed:`,
      err.message,
    );
  });
  trackWorker(leadSyncWorker);
}

export function stopMetaLeadSyncWorker(): void {
  if (!leadSyncWorker) return;
  void leadSyncWorker.close();
  leadSyncWorker = null;
}

// ----------------------------------------------------------------------------
// Custom audience export (PRD §3.3.6 retargeting).
//
// Flow:
//   1. Operator picks a contact filter (tags / opt-out / score / etc.) and
//      a friendly name. We POST /act_<id>/customaudiences with
//      customer_file_source=USER_PROVIDED_ONLY to register the audience.
//   2. We resolve the filter to a contact list, hash each phone number
//      using SHA-256(lowercase E.164 digits-only), and POST /<aud_id>/users
//      in batches with schema=["PHONE"].
//   3. Meta does the match server-side over the next 24-72h. We don't have
//      visibility into how many matched — we record uploadedCount so the
//      operator sees how many rows we sent.
//
// Refresh is the same flow without the create step: we re-resolve the
// filter (in case the contact pool grew) and upload again. Meta dedupes
// on its side so re-uploading is safe.
// ----------------------------------------------------------------------------

function parseFilterSpec(json: unknown): SegmentFilterSpec {
  if (typeof json === "string") {
    try {
      return JSON.parse(json) as SegmentFilterSpec;
    } catch {
      return {};
    }
  }
  return (json ?? {}) as SegmentFilterSpec;
}

/**
 * Resolve a SegmentFilterSpec into a deduped list of E.164 phone hashes
 * suitable for /users payload. We always exclude opted-out contacts
 * regardless of the spec — exporting an opted-out customer to a Meta
 * audience would be a compliance violation.
 */
async function resolveContactHashes(
  tenantId: string,
  spec: SegmentFilterSpec,
): Promise<{ totalContacts: number; hashes: string[] }> {
  const where = specToWhere(tenantId, spec) as Record<string, unknown>;
  where.optedOut = false; // hard-enforce, even if spec said otherwise.
  const contacts = await prisma.contact.findMany({
    where,
    select: { phoneNumber: true },
    take: 50_000, // safety cap — typical audience sizes are well under this.
  });
  const seen = new Set<string>();
  const hashes: string[] = [];
  for (const c of contacts) {
    const h = hashPhoneForMeta(c.phoneNumber);
    if (h && !seen.has(h)) {
      seen.add(h);
      hashes.push(h);
    }
  }
  return { totalContacts: contacts.length, hashes };
}

/**
 * Upload phone hashes to a Meta custom audience in batches of 10k. The payload
 * goes in the POST body (NOT the query string — a full batch would blow past
 * the URL length limit). Returns the number of rows sent.
 */
async function uploadAudienceUsers(
  token: string,
  metaAudienceId: string,
  hashes: string[],
): Promise<number> {
  let uploaded = 0;
  for (let i = 0; i < hashes.length; i += 10_000) {
    const batch = hashes.slice(i, i + 10_000);
    await callMeta<unknown>({
      method: "POST",
      path: `/${metaAudienceId}/users`,
      accessToken: token,
      body: audienceUsersBody(batch),
    });
    uploaded += batch.length;
  }
  return uploaded;
}

async function createMetaAudienceRow(args: {
  tenantId: string;
  name: string;
  description?: string;
  spec: SegmentFilterSpec;
}): Promise<MetaAdsAudience> {
  return prisma.metaAdsAudience.create({
    data: {
      tenantId: args.tenantId,
      name: args.name,
      description: args.description ?? null,
      filterSpec: args.spec as unknown as object,
      status: MetaAudienceStatus.CREATING,
    },
  });
}

/**
 * Create the audience on Meta's side AND upload the contact hashes. Run
 * synchronously so the route returns a fully-uploaded audience; for very
 * large segments we'd want to queue this, but the 50k cap keeps the
 * runtime predictable in the seconds, not minutes.
 */
export async function exportMetaAudience(args: {
  tenantId: string;
  name: string;
  description?: string;
  spec: SegmentFilterSpec;
}): Promise<MetaAdsAudience> {
  const { token, adAccountId } = await getDecryptedToken(args.tenantId);
  const row = await createMetaAudienceRow({
    tenantId: args.tenantId,
    name: args.name.trim(),
    description: args.description?.trim(),
    spec: args.spec,
  });

  try {
    // 1. Create the audience on Meta.
    type CreateAudienceResp = { id: string };
    const created = await callMeta<CreateAudienceResp>({
      method: "POST",
      path: `/act_${adAccountId}/customaudiences`,
      accessToken: token,
      query: {
        name: row.name,
        description: row.description ?? "",
        subtype: "CUSTOM",
        customer_file_source: "USER_PROVIDED_ONLY",
      },
    });

    // 2. Resolve the contact list + upload in batches of 10k.
    const { totalContacts, hashes } = await resolveContactHashes(
      args.tenantId,
      args.spec,
    );
    const uploaded = await uploadAudienceUsers(token, created.id, hashes);

    return prisma.metaAdsAudience.update({
      where: { id: row.id },
      data: {
        metaAudienceId: created.id,
        status: MetaAudienceStatus.READY,
        contactCount: totalContacts,
        uploadedCount: uploaded,
        lastSyncedAt: new Date(),
        lastSyncError: null,
      },
    });
  } catch (err) {
    const message = (err as Error).message ?? "Audience export failed.";
    await prisma.metaAdsAudience.update({
      where: { id: row.id },
      data: { status: MetaAudienceStatus.FAILED, lastSyncError: message },
    });
    throw err;
  }
}

/**
 * Re-resolve the audience's filter spec and re-upload the contact list.
 * Meta dedupes on its side, so this is safe to call repeatedly.
 */
export async function refreshMetaAudience(args: {
  tenantId: string;
  audienceRowId: string;
}): Promise<MetaAdsAudience> {
  const row = await prisma.metaAdsAudience.findFirst({
    where: { id: args.audienceRowId, tenantId: args.tenantId },
  });
  if (!row) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Audience not found.");
  }
  if (!row.metaAudienceId) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Audience was never created on Meta; delete and recreate it.",
    );
  }

  const { token } = await getDecryptedToken(args.tenantId);
  await prisma.metaAdsAudience.update({
    where: { id: row.id },
    data: { status: MetaAudienceStatus.REFRESHING, lastSyncError: null },
  });

  try {
    const spec = parseFilterSpec(row.filterSpec);
    const { totalContacts, hashes } = await resolveContactHashes(
      args.tenantId,
      spec,
    );
    const uploaded = await uploadAudienceUsers(token, row.metaAudienceId, hashes);
    return prisma.metaAdsAudience.update({
      where: { id: row.id },
      data: {
        status: MetaAudienceStatus.READY,
        contactCount: totalContacts,
        uploadedCount: uploaded,
        lastSyncedAt: new Date(),
        lastSyncError: null,
      },
    });
  } catch (err) {
    const message = (err as Error).message ?? "Audience refresh failed.";
    await prisma.metaAdsAudience.update({
      where: { id: row.id },
      data: { status: MetaAudienceStatus.FAILED, lastSyncError: message },
    });
    throw err;
  }
}

export async function listMetaAudiences(
  tenantId: string,
): Promise<MetaAdsAudience[]> {
  return prisma.metaAdsAudience.findMany({
    where: { tenantId },
    orderBy: { updatedAt: "desc" },
  });
}

/**
 * Delete the audience locally. Meta keeps its own copy (deleting a custom
 * audience there is destructive and operators usually want to keep the
 * audience for retargeting in Ads Manager) — slice 3 can add a "delete
 * on Meta side too" toggle.
 */
export async function deleteMetaAudienceLocal(args: {
  tenantId: string;
  audienceRowId: string;
}): Promise<void> {
  await prisma.metaAdsAudience.deleteMany({
    where: { id: args.audienceRowId, tenantId: args.tenantId },
  });
}

/**
 * Preview helper used by the UI before creating an audience — returns how
 * many contacts would land in the audience for a given spec.
 */
export async function previewAudienceSize(args: {
  tenantId: string;
  spec: SegmentFilterSpec;
}): Promise<{ contactCount: number; hashableCount: number }> {
  const { totalContacts, hashes } = await resolveContactHashes(
    args.tenantId,
    args.spec,
  );
  return { contactCount: totalContacts, hashableCount: hashes.length };
}

export { type SegmentFilterSpec as MetaAudienceFilterSpec };

// ----------------------------------------------------------------------------
// Click-to-WhatsApp ad creation (PRD §3.3.6 click-to-WhatsApp slice).
//
// Slice 4 ships a *draft* creator: we spin up a PAUSED Campaign + PAUSED AdSet
// on Meta's side configured for the WHATSAPP destination, then hand the
// operator a deep link into Ads Manager so they can finish creative upload,
// targeting refinements, and review submission inside Meta's UI.
//
// Doing the creative step from NexaFlow requires hosted image upload via
// /adimages and is the most error-prone Meta surface — keeping it out of
// slice 4 means the green path is robust.
// ----------------------------------------------------------------------------

export interface MetaPageSummary {
  id: string;
  name?: string;
}

/**
 * The pages the connected ad account can promote. Reused by lead-forms
 * discovery + CTWA creation.
 */
export async function listPromotablePages(
  tenantId: string,
): Promise<MetaPageSummary[]> {
  const { token, adAccountId } = await getDecryptedToken(tenantId);
  type PageRow = { id: string; name?: string };
  const resp = await callMeta<PagedListResponse<PageRow>>({
    path: `/act_${adAccountId}/promote_pages`,
    accessToken: token,
    query: { fields: "id,name", limit: 50 },
  });
  return (resp.data ?? []).map((p) => ({ id: p.id, name: p.name }));
}

export interface ClickToWhatsAppDraft {
  campaignId: string;
  adSetId: string;
  // Deep link operators paste into a new tab. Meta resolves it to the
  // campaign overview inside Ads Manager so they can attach creative.
  adsManagerUrl: string;
}

export interface ClickToWhatsAppInput {
  tenantId: string;
  pageId: string;
  campaignName: string;
  /**
   * Daily budget in the ad account's currency, in the smallest unit
   * (paise for INR, cents for USD). Meta wants this as an integer.
   */
  dailyBudgetMinor: number;
  /** ISO 3166-1 alpha-2 country codes to target. Defaults to ["IN"]. */
  geoCountries?: string[];
  /** Age band. Defaults to 18-65. */
  ageMin?: number;
  ageMax?: number;
}

export async function createClickToWhatsAppDraft(
  input: ClickToWhatsAppInput,
): Promise<ClickToWhatsAppDraft> {
  const { token, adAccountId } = await getDecryptedToken(input.tenantId);
  const geo =
    input.geoCountries && input.geoCountries.length > 0
      ? input.geoCountries
      : ["IN"];
  const ageMin = input.ageMin ?? 18;
  const ageMax = input.ageMax ?? 65;
  const name = input.campaignName.trim();
  if (!name) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Campaign name is required.",
    );
  }

  // 1. Campaign — paused, engagement objective. special_ad_categories must
  //    be an empty array explicitly; Meta rejects omitted versions of this
  //    field with a confusing 100 error.
  type CampaignResp = { id: string };
  const campaign = await callMeta<CampaignResp>({
    method: "POST",
    path: `/act_${adAccountId}/campaigns`,
    accessToken: token,
    query: {
      name,
      objective: "OUTCOME_ENGAGEMENT",
      status: "PAUSED",
      special_ad_categories: JSON.stringify([]),
    },
  });

  // 2. Ad set — WHATSAPP destination + CONVERSATIONS optimization. The
  //    promoted_object names the page that owns the WhatsApp number ads
  //    will route into.
  type AdSetResp = { id: string };
  try {
    const adSet = await callMeta<AdSetResp>({
      method: "POST",
      path: `/act_${adAccountId}/adsets`,
      accessToken: token,
      query: {
        name: `${name} — ad set`,
        campaign_id: campaign.id,
        status: "PAUSED",
        destination_type: "WHATSAPP",
        optimization_goal: "CONVERSATIONS",
        billing_event: "IMPRESSIONS",
        daily_budget: input.dailyBudgetMinor,
        targeting: JSON.stringify({
          geo_locations: { countries: geo },
          age_min: ageMin,
          age_max: ageMax,
        }),
        promoted_object: JSON.stringify({ page_id: input.pageId }),
      },
    });

    return {
      campaignId: campaign.id,
      adSetId: adSet.id,
      adsManagerUrl: `https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=${adAccountId}&selected_campaign_ids=${encodeURIComponent(campaign.id)}`,
    };
  } catch (err) {
    // If the ad set creation fails, the orphan campaign is a minor mess.
    // Best-effort delete; ignore failures so the original error surfaces.
    await callMeta<unknown>({
      method: "DELETE",
      path: `/${campaign.id}`,
      accessToken: token,
    }).catch(() => undefined);
    throw err;
  }
}

// ----------------------------------------------------------------------------
// AI campaign optimizer (PRD §3.3.6 final slice).
//
// Pulls the latest campaigns + insights from Meta, hands the structured
// performance data to Claude, and returns a list of per-campaign findings
// + an overall portfolio summary. The LLM is not allowed to invent metric
// values — it only reasons over the numbers we give it.
// ----------------------------------------------------------------------------

export interface CampaignOptimizerFinding {
  campaignId: string;
  campaignName: string;
  severity: "low" | "medium" | "high";
  issue: string;
  suggestion: string;
  reasoning: string;
}

export interface CampaignOptimizerResult {
  datePreset: string;
  analyzedCampaignCount: number;
  summary: string;
  findings: CampaignOptimizerFinding[];
  /** Generated at server time so the UI can timestamp the run. */
  generatedAt: string;
}

export async function runMetaCampaignOptimizer(args: {
  tenantId: string;
  userId?: string;
  datePreset?: "today" | "yesterday" | "last_7d" | "last_28d" | "this_month";
}): Promise<CampaignOptimizerResult> {
  // Lazy import to avoid a circular service edge (ai.service may eventually
  // depend on metaAds, e.g. for cross-channel autopilot suggestions).
  const { customerTextAiCapability, runCustomerTextAiJson } = await import("./customerTextAi.service");
  if (!(await customerTextAiCapability(args.tenantId, "ADS_OPTIMIZER")).available) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Connect your own text AI provider and enable Ads optimizer in AI providers before running this analysis.");
  }

  const datePreset = args.datePreset ?? "last_7d";
  const [campaigns, insightsByCampaign] = await Promise.all([
    listCampaigns({ tenantId: args.tenantId }),
    getAccountInsightsByCampaign({
      tenantId: args.tenantId,
      datePreset,
    }).catch((): Record<string, MetaCampaignInsights> => ({})),
  ]);

  if (campaigns.length === 0) {
    return {
      datePreset,
      analyzedCampaignCount: 0,
      summary: "No campaigns found in this ad account.",
      findings: [],
      generatedAt: new Date().toISOString(),
    };
  }

  // Trim to the fields the LLM actually needs, and skip campaigns with no
  // insights (the model can't say anything useful about an unspent campaign).
  type CampaignRow = {
    id: string;
    name: string;
    status: string;
    objective: string;
    impressions: number;
    clicks: number;
    ctrPct: number;
    cpc: number;
    spend: number;
    reach: number;
  };
  const rows: CampaignRow[] = [];
  for (const c of campaigns) {
    const ins = insightsByCampaign[c.id];
    if (!ins) continue;
    const impressions = Number(ins.impressions ?? 0);
    const clicks = Number(ins.clicks ?? 0);
    const spend = Number(ins.spend ?? 0);
    const reach = Number(ins.reach ?? 0);
    const ctr = Number(ins.ctr ?? 0);
    const cpc = Number(ins.cpc ?? 0);
    rows.push({
      id: c.id,
      name: c.name,
      status: c.effective_status ?? c.status,
      objective: c.objective ?? "UNKNOWN",
      impressions,
      clicks,
      ctrPct: ctr,
      cpc,
      spend,
      reach,
    });
  }

  if (rows.length === 0) {
    return {
      datePreset,
      analyzedCampaignCount: 0,
      summary:
        "Campaigns exist but none have spend in this window. Run them long enough to generate insights and try again.",
      findings: [],
      generatedAt: new Date().toISOString(),
    };
  }

  // Truncate to the top 20 by spend so the prompt stays bounded.
  rows.sort((a, b) => b.spend - a.spend);
  const analyzed = rows.slice(0, 20);

  const prompt = [
    "You are a senior performance marketing analyst. You analyze WhatsApp",
    "engagement campaigns running on Meta and recommend concrete, low-risk",
    "next actions.",
    "",
    `Date window: ${datePreset}`,
    `Campaigns analyzed: ${analyzed.length}`,
    "",
    "Performance data (one row per campaign, JSON):",
    JSON.stringify(analyzed, null, 2),
    "",
    "Rules:",
    "- Do not invent metric numbers; only reason over the values above.",
    "- Severity 'high' only for clear problems (e.g. high spend + zero clicks).",
    "- Each suggestion must be specific (a budget change, a creative test,",
    "  a targeting tweak) and reference the campaign by name.",
    "- Limit findings to the 6 most actionable. If none, return an empty list.",
    "- Keep each `issue` under 120 chars, each `suggestion` under 200 chars.",
    "",
    "Return strict JSON:",
    "{",
    '  "summary": "one paragraph overview of the portfolio",',
    '  "findings": [',
    '    {',
    '      "campaignId": "<id from the data>",',
    '      "campaignName": "<name from the data>",',
    '      "severity": "low" | "medium" | "high",',
    '      "issue": "...",',
    '      "suggestion": "...",',
    '      "reasoning": "one short sentence"',
    '    }',
    '  ]',
    "}",
  ].join("\n");

  const { z } = await import("zod");
  const parsed = await runCustomerTextAiJson({
    tenantId: args.tenantId,
    userId: args.userId,
    module: "ADS_OPTIMIZER",
    feature: "meta_ads_optimizer_byok",
    schema: z.object({ summary: z.string().trim().min(1).max(4000), findings: z.array(z.object({ campaignId: z.string().min(1).max(200), campaignName: z.string().min(1).max(300), severity: z.enum(["low", "medium", "high"]), issue: z.string().min(1).max(500), suggestion: z.string().min(1).max(1000), reasoning: z.string().min(1).max(2000) }).strict()).max(6) }).strict(),
    system:
      "You are Nexadly's Meta Ads optimizer. You return strict JSON, never invent metric values, and only recommend tactics with clear evidence in the data provided.",
    prompt,
    maxTokens: 1500,
    temperature: 0.3,
  });

  const validIds = new Set(analyzed.map((r) => r.id));
  const findings = (parsed.findings ?? [])
    // Defensive: drop any findings that reference a campaign we didn't
    // send (the LLM can occasionally fabricate ids when uncertain).
    .filter((f) => f && validIds.has(f.campaignId))
    .map(f => ({ ...f, campaignName: analyzed.find(campaign => campaign.id === f.campaignId)!.name }))
    .slice(0, 6);

  return {
    datePreset,
    analyzedCampaignCount: analyzed.length,
    summary: parsed.summary ?? "",
    findings,
    generatedAt: new Date().toISOString(),
  };
}
