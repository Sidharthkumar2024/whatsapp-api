#!/usr/bin/env node
"use strict";

// Read-only production probe. Run in the API container from /app:
// docker exec -i <api-container> node --import tsx - < probe-meta-grant.cjs
// No registration, subscription changes, sends, or ensurePrimaryNumber calls.
const NUMBER_ROW_ID = "cmxhmobul00138xq99xo67par";
const EXPECTED_APP_ID = "1881606356200723";
const CANONICAL_CALLBACK = "https://api.nexadly.com/webhooks/whatsapp";
const READ_ACTIONS = new Set(["findUnique", "findFirst", "count"]);

function safeCode(value) {
  if (typeof value === "number" && Number.isSafeInteger(value)) return value;
  return typeof value === "string" && /^(?:[A-Z][A-Z0-9_]{1,48}|[0-9]{1,12})$/.test(value)
    ? value : null;
}

function safeError(stage, error, status = null) {
  return {
    stage,
    status: Number.isInteger(status) && status >= 100 && status <= 599 ? status : null,
    code: safeCode(error?.code),
  };
}

async function graphGet(base, path, authorization, params, stage, errors, fetchFn) {
  try {
    const url = new URL(`${base}/${path}`);
    for (const [key, value] of Object.entries(params || {})) url.searchParams.set(key, value);
    const response = await fetchFn(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${authorization}` },
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    const body = await response.text();
    if (body.length > 262144) {
      errors.push(safeError(stage, { code: "RESPONSE_TOO_LARGE" }, response.status));
      return null;
    }
    let json;
    try { json = JSON.parse(body); } catch {
      errors.push(safeError(stage, { code: "INVALID_JSON" }, response.status));
      return null;
    }
    if (!response.ok || json?.error) {
      errors.push(safeError(stage, json?.error, response.status));
      return null;
    }
    return json;
  } catch (error) {
    errors.push(safeError(stage, error));
    return null;
  }
}

async function runProbe({ prisma, decryptTokenIfNeeded, getMetaAppCredentials, graphBase, fetchFn = fetch }) {
  const report = { currenttime: new Date().toISOString(), errors: [] };
  // A diagnostic process must reject accidental writes, including future resolver changes.
  prisma.$use(async (params, next) => {
    if (!READ_ACTIONS.has(params.action)) throw Object.assign(new Error(), { code: "READ_ONLY_PROBE" });
    return next(params);
  });
  let stage = "number_lookup";
  try {
    const number = await prisma.wabaNumber.findUnique({
      where: { id: NUMBER_ROW_ID },
      select: { tenantId: true, phoneNumberId: true, wabaId: true, isPrimary: true, status: true },
    });
    report.numberfound = Boolean(number);
    if (!number) return report;
    report.primary = number.isPrimary === true;
    report.active = number.status === "ACTIVE";
    stage = "tenant_lookup";
    const tenant = await prisma.tenant.findUnique({
      where: { id: number.tenantId },
      select: { wabaPhoneNumber: true, wabaId: true, wabaAccessToken: true },
    });
    report.tenantfound = Boolean(tenant);
    report.primaryphonematch = Boolean(tenant && tenant.wabaPhoneNumber === number.phoneNumberId);
    report.mirrorwabamatch = Boolean(tenant?.wabaId && tenant.wabaId === number.wabaId);

    stage = "inbound_counts";
    const workspace = { tenantId: number.tenantId, channel: "WHATSAPP" };
    // Historical unbound conversations belong to this primary; never include another tenant.
    const selected = {
      ...workspace,
      OR: [{ wabaNumberId: NUMBER_ROW_ID }, ...(number.isPrimary ? [{ wabaNumberId: null }] : [])],
    };
    const counts = await Promise.all([
      prisma.conversation.count({ where: workspace }),
      prisma.conversation.count({ where: selected }),
      prisma.message.count({ where: { direction: "INBOUND", conversation: workspace } }),
      prisma.message.count({ where: { direction: "INBOUND", conversation: selected } }),
      prisma.message.findFirst({
        where: { direction: "INBOUND", conversation: selected },
        orderBy: { createdAt: "desc" }, select: { createdAt: true },
      }),
    ]);
    report.workspaceconversationcount = counts[0];
    report.numberconversationcount = counts[1];
    report.workspaceinboundcount = counts[2];
    report.numberinboundcount = counts[3];
    report.latestcreatedAt = counts[4]?.createdAt?.toISOString() ?? null;

    // Stop rather than silently inspect a changed secondary or a stale primary mirror.
    if (!report.primary || !report.primaryphonematch || !tenant) return report;
    stage = "credential_resolution";
    const token = decryptTokenIfNeeded(tenant.wabaAccessToken);
    const credentials = await getMetaAppCredentials();
    report.tokenpresent = typeof token === "string" && token.length > 0;
    report.appcredentialspresent = Boolean(credentials.appId && credentials.appSecret);
    report.configuredappmatch = credentials.appId === EXPECTED_APP_ID;
    report.savedwabapresent = typeof tenant.wabaId === "string" && /^[0-9]+$/.test(tenant.wabaId);
    if (!report.tokenpresent || !report.appcredentialspresent || !report.configuredappmatch || !report.savedwabapresent) return report;
    stage = "graph_base_validation";
    // Never forward decrypted secrets to an env-provided proxy or redirect destination.
    if (!/^https:\/\/graph\.facebook\.com\/v[0-9]+\.[0-9]+\/?$/.test(graphBase)) {
      throw Object.assign(new Error(), { code: "UNEXPECTED_GRAPH_BASE" });
    }
    const base = graphBase.replace(/\/$/, "");
    const appToken = `${credentials.appId}|${credentials.appSecret}`;
    const results = await Promise.all([
      graphGet(base, "debug_token", appToken, { input_token: token }, "token_grant", report.errors, fetchFn),
      graphGet(base, tenant.wabaId, token, { fields: "id,primary_funding_id" }, "funding", report.errors, fetchFn),
      graphGet(base, `${tenant.wabaId}/subscribed_apps`, token, {}, "waba_subscription", report.errors, fetchFn),
      graphGet(base, `${credentials.appId}/subscriptions`, appToken, {}, "app_subscription", report.errors, fetchFn),
    ]);
    const [debug, funding, subscriptions, appSubscriptions] = results;
    const data = debug?.data;
    const scopes = Array.isArray(data?.scopes) ? data.scopes.filter(
      (scope) => typeof scope === "string" && /^[a-z][a-z0-9_]{0,95}$/.test(scope),
    ).sort() : [];
    const granted = Array.isArray(data?.granular_scopes) ? data.granular_scopes : [];
    const assetGrants = granted.filter((entry) =>
      ["whatsapp_business_messaging", "whatsapp_business_management"].includes(entry?.scope)
      && Array.isArray(entry.target_ids) && entry.target_ids.length > 0);
    const hasSavedAsset = (entry) => entry.target_ids.some(
      (id) => id === tenant.wabaId || id === tenant.wabaPhoneNumber,
    );
    report.expectedappmatch = data ? data.app_id === EXPECTED_APP_ID : null;
    report.valid = data ? data.is_valid === true : null;
    report.messaginggrant = data ? scopes.includes("whatsapp_business_messaging") : null;
    report.managementgrant = data ? scopes.includes("whatsapp_business_management") : null;
    report.scopes = scopes;
    report.granularassetgrantcount = assetGrants.length;
    // Null means Meta did not return target_ids; it is not a denied-grant conclusion.
    report.savedassetgrantmatch = data && assetGrants.length ? assetGrants.every(hasSavedAsset) : null;
    report.fundingpresent = funding ? Boolean(funding.primary_funding_id) : null;
    report.fundingassetmatch = funding ? funding.id === tenant.wabaId : null;

    const apps = Array.isArray(subscriptions?.data) ? subscriptions.data : [];
    const ours = apps.filter((entry) => (entry.whatsapp_business_api_data?.id ?? entry.id) === EXPECTED_APP_ID);
    report.subscriptioncount = subscriptions ? apps.length : null;
    report.subscriptionfound = subscriptions ? ours.length > 0 : null;
    report.overridepresent = subscriptions ? ours.some((entry) => Boolean(entry.override_callback_uri)) : null;
    const appHooks = Array.isArray(appSubscriptions?.data)
      ? appSubscriptions.data.filter((entry) => entry.object === "whatsapp_business_account") : [];
    report.appsubscriptioncount = appSubscriptions ? appHooks.length : null;
    report.appsubscriptionactive = appSubscriptions ? appHooks.some((entry) => entry.active === true) : null;
    report.canonicalcallbackmatch = appSubscriptions ? appHooks.some((entry) => entry.callback_url === CANONICAL_CALLBACK) : null;
    report.messagesfieldactive = appSubscriptions ? appHooks.some((entry) => entry.active === true
      && Array.isArray(entry.fields) && entry.fields.some((field) => field.name === "messages")) : null;
    return report;
  } catch (error) {
    report.errors.push(safeError(stage, error));
    return report;
  } finally {
    report.currenttime = new Date().toISOString();
  }
}

async function main() {
  // Imported Prisma/settings error loggers can include URLs or DB invocation details.
  // Keep this diagnostic's only output the allow-listed report below.
  const emit = process.stdout.write.bind(process.stdout);
  process.stdout.write = () => true;
  process.stderr.write = () => true;
  for (const key of ["log", "info", "warn", "error", "debug", "trace"]) console[key] = () => {};
  let prisma;
  let report;
  try {
    ({ prisma } = await import("/app/packages/db/dist/index.js"));
    const { decryptTokenIfNeeded } = await import("/app/apps/api/dist/lib/tokenCrypto.js");
    const { getMetaAppCredentials } = await import("/app/apps/api/dist/services/platformSettings.service.js");
    const { META_GRAPH_BASE } = await import("/app/apps/api/dist/lib/metaGraph.js");
    report = await runProbe({ prisma, decryptTokenIfNeeded, getMetaAppCredentials, graphBase: META_GRAPH_BASE });
  } catch (error) {
    report = { currenttime: new Date().toISOString(), errors: [safeError("bootstrap", error)] };
  } finally {
    if (prisma) {
      try { await prisma.$disconnect(); } catch (error) {
        report.errors.push(safeError("disconnect", error));
      }
    }
  }
  emit(`${JSON.stringify(report)}\n`);
  if (report.errors.length > 0) process.exitCode = 1;
}

module.exports = { runProbe, safeCode, safeError };
if (require.main === module) main().catch(() => { process.exitCode = 1; });
