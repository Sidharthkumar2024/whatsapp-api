import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { decryptToken, encryptToken } from "../lib/tokenCrypto";
import { logAudit } from "./audit.service";
import { getApiUrl } from "./platformSettings.service";

// =====================================================================
// Developer app keys, managed from the Super Admin panel (ADR-162).
//
// Each connected service (Google, HubSpot, Shopify, Razorpay...) reads its
// keys from process.env. This service keeps the same keys encrypted in the
// Secret Vault and places them in process.env of both the API and the
// worker, so nobody edits files on the server. A saved app wins over the
// deployment value; removing it brings the deployment value back.
// =====================================================================

export interface AppKeyField {
  name: string;
  label: string;
  secret: boolean;
  placeholder?: string;
  pattern?: RegExp;
  hint?: string;
  optional?: boolean;
}

export interface PlatformApp {
  id: string;
  label: string;
  group: "Integrations" | "Ads and social" | "Payments" | "Calls and voice";
  unlocks: string;
  consoleUrl: string;
  callbackPaths: string[];
  callbackLabel?: string;
  fields: AppKeyField[];
  /** Environment names this app controls. Defaults to one per field. */
  env?: string[];
  toEnv?: (values: Record<string, string>) => Record<string, string>;
}

const googleClientId = /^[A-Za-z0-9-]+\.apps\.googleusercontent\.com$/;
const oauthApp = (prefix: string, idHint?: Partial<AppKeyField>): AppKeyField[] => [
  { name: `${prefix}_CLIENT_ID`, label: "Client ID", secret: false, ...idHint },
  { name: `${prefix}_CLIENT_SECRET`, label: "Client secret", secret: true },
];
const google = { placeholder: "xxxx.apps.googleusercontent.com", pattern: googleClientId, hint: "Ends with .apps.googleusercontent.com" };
const connector = (kind: string) => [`/api/v1/integrations/oauth/${kind}/callback`];

export const PLATFORM_APPS: PlatformApp[] = [
  { id: "google", label: "Google Sheets and Calendar", group: "Integrations", unlocks: "Google Sheets and Google Calendar", consoleUrl: "https://console.cloud.google.com/apis/credentials", callbackPaths: connector("google"), fields: oauthApp("INTEGRATIONS_GOOGLE", google) },
  { id: "shopify", label: "Shopify", group: "Integrations", unlocks: "Shopify orders, catalog and cart reminders", consoleUrl: "https://dev.shopify.com/dashboard", callbackPaths: connector("shopify"), fields: oauthApp("SHOPIFY") },
  { id: "hubspot", label: "HubSpot", group: "Integrations", unlocks: "HubSpot CRM", consoleUrl: "https://developers.hubspot.com", callbackPaths: connector("hubspot"), fields: oauthApp("HUBSPOT") },
  { id: "zoho", label: "Zoho CRM", group: "Integrations", unlocks: "Zoho CRM", consoleUrl: "https://api-console.zoho.in", callbackPaths: connector("zoho"), fields: oauthApp("ZOHO") },
  { id: "slack", label: "Slack", group: "Integrations", unlocks: "Slack alerts", consoleUrl: "https://api.slack.com/apps", callbackPaths: connector("slack"), fields: oauthApp("SLACK") },
  { id: "calendly", label: "Calendly", group: "Integrations", unlocks: "Calendly bookings", consoleUrl: "https://developer.calendly.com", callbackPaths: connector("calendly"), fields: oauthApp("CALENDLY") },
  { id: "pipedrive", label: "Pipedrive", group: "Integrations", unlocks: "Pipedrive CRM", consoleUrl: "https://developers.pipedrive.com", callbackPaths: connector("pipedrive"), fields: oauthApp("PIPEDRIVE") },
  { id: "salesforce", label: "Salesforce", group: "Integrations", unlocks: "Salesforce CRM", consoleUrl: "https://login.salesforce.com", callbackPaths: connector("salesforce"), fields: oauthApp("SALESFORCE") },
  { id: "google-ads", label: "Google Ads", group: "Ads and social", unlocks: "Google Ads accounts", consoleUrl: "https://ads.google.com/aw/apicenter", callbackPaths: ["/api/v1/ads-oauth/google/callback"], fields: [...oauthApp("GOOGLE_ADS", google), { name: "GOOGLE_ADS_DEVELOPER_TOKEN", label: "Developer token", secret: true }] },
  { id: "youtube", label: "YouTube", group: "Ads and social", unlocks: "YouTube comments and publishing", consoleUrl: "https://console.cloud.google.com/apis/credentials", callbackPaths: ["/api/v1/social/youtube/oauth/callback"], fields: oauthApp("YOUTUBE_OAUTH", google) },
  { id: "linkedin", label: "LinkedIn", group: "Ads and social", unlocks: "LinkedIn publishing", consoleUrl: "https://www.linkedin.com/developers/apps", callbackPaths: ["/api/v1/social/linkedin/oauth/callback"], fields: oauthApp("LINKEDIN_OAUTH") },
  { id: "razorpay", label: "Razorpay", group: "Payments", unlocks: "Plan payments and wallet recharge", consoleUrl: "https://dashboard.razorpay.com/app/website-app-settings/api-keys", callbackPaths: ["/api/v1/webhooks/razorpay"], callbackLabel: "Webhook address", fields: [
    { name: "RAZORPAY_KEY_ID", label: "Key ID", secret: false, placeholder: "rzp_live_...", pattern: /^rzp_(test|live)_[A-Za-z0-9]+$/, hint: "Starts with rzp_live_ (or rzp_test_ for testing)" },
    { name: "RAZORPAY_KEY_SECRET", label: "Key secret", secret: true },
    { name: "RAZORPAY_WEBHOOK_SECRET", label: "Webhook secret", secret: true },
  ] },
  { id: "stripe", label: "Stripe", group: "Payments", unlocks: "Card payments outside India", consoleUrl: "https://dashboard.stripe.com/apikeys", callbackPaths: ["/api/v1/webhooks/stripe"], callbackLabel: "Webhook address", fields: [
    { name: "STRIPE_PUBLISHABLE_KEY", label: "Publishable key", secret: false, placeholder: "pk_live_...", pattern: /^pk_(test|live)_[A-Za-z0-9]+$/, hint: "Starts with pk_live_ or pk_test_" },
    { name: "STRIPE_SECRET_KEY", label: "Secret key", secret: true, pattern: /^(sk|rk)_(test|live)_[A-Za-z0-9]+$/, hint: "Starts with sk_live_ or sk_test_" },
    { name: "STRIPE_WEBHOOK_SECRET", label: "Webhook secret", secret: true, pattern: /^whsec_[A-Za-z0-9+/=]+$/, hint: "Starts with whsec_" },
  ] },
  { id: "call-server", label: "Call audio server (TURN)", group: "Calls and voice", unlocks: "Clear audio on WhatsApp calls", consoleUrl: "https://dash.cloudflare.com/?to=/:account/calls", callbackPaths: [], env: ["WHATSAPP_CALL_ICE_SERVERS_JSON"], fields: [
    { name: "url", label: "Server address", secret: false, placeholder: "turns:turn.example.com:443", pattern: /^(stun|stuns|turn|turns):[^\s"]+$/, hint: "Starts with turn:, turns: or stun:" },
    { name: "username", label: "Username", secret: false, optional: true },
    { name: "credential", label: "Password", secret: true, optional: true },
  ], toEnv: ({ url, username, credential }) => ({
    WHATSAPP_CALL_ICE_SERVERS_JSON: JSON.stringify([{ urls: url, ...(username ? { username } : {}), ...(credential ? { credential } : {}) }]),
  }) },
  { id: "sarvam", label: "Sarvam AI voice", group: "Calls and voice", unlocks: "Indian-language voice for the AI caller", consoleUrl: "https://dashboard.sarvam.ai", callbackPaths: [], fields: [{ name: "SARVAM_API_KEY", label: "API key", secret: true }] },
];

const PURPOSE = "PLATFORM_APP_KEYS";
const labelFor = (id: string) => `Platform app keys: ${id}`;
const envNames = (app: PlatformApp) => app.env ?? app.fields.map(field => field.name);
const isReal = (value: string | undefined) => Boolean(value?.trim() && !/^(your_|\[\]$)/i.test(value.trim()));

type VaultDb = Pick<Prisma.TransactionClient, "secretVaultEntry">;
type AppView = Omit<PlatformApp, "fields" | "env" | "toEnv" | "callbackPaths"> & {
  source: "panel" | "server" | "none";
  updatedAt: Date | null;
  callbackUrls: string[];
  fields: Array<Omit<AppKeyField, "pattern"> & { saved: boolean; last4: string | null; value: string | null }>;
};

/** Deployment values, remembered before a saved key first replaces one. */
const deploymentValues = new Map<string, string | undefined>();

function setEnv(values: Record<string, string>) {
  for (const [name, value] of Object.entries(values)) {
    if (!deploymentValues.has(name)) deploymentValues.set(name, process.env[name]);
    process.env[name] = value;
  }
}

function restoreEnv(app: PlatformApp) {
  for (const name of envNames(app)) {
    if (!deploymentValues.has(name)) continue;
    const original = deploymentValues.get(name);
    if (original === undefined) delete process.env[name];
    else process.env[name] = original;
    deploymentValues.delete(name);
  }
}

function readValues(ciphertext: string): Record<string, string> {
  const parsed: unknown = JSON.parse(decryptToken(ciphertext));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Unreadable app keys.");
  return Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[1] !== ""));
}

const applyToProcess = (app: PlatformApp, values: Record<string, string>) => setEnv(app.toEnv ? app.toEnv(values) : values);

async function savedRows(db: VaultDb) {
  const rows = await db.secretVaultEntry.findMany({
    where: { scope: "PLATFORM", tenantId: null, provider: "CUSTOM", status: "ACTIVE", label: { in: PLATFORM_APPS.map(app => labelFor(app.id)) } },
    orderBy: [{ updatedAt: "asc" }], select: { id: true, label: true, ciphertext: true, updatedAt: true },
  });
  return new Map(rows.map(row => [row.label, row]));
}

/** Load every saved app into this process. One unreadable app never blocks the others. */
export async function applyPlatformAppKeys(): Promise<void> {
  const rows = await savedRows(prisma);
  for (const app of PLATFORM_APPS) {
    const row = rows.get(labelFor(app.id));
    if (!row) { restoreEnv(app); continue; }
    try { applyToProcess(app, readValues(row.ciphertext)); }
    catch { console.error("[app-keys] could not read saved keys for", app.id); }
  }
}

let timer: NodeJS.Timeout | null = null;
/** The API and worker are separate processes, so each picks up a change within 30 seconds. */
export async function startPlatformAppKeySync(): Promise<void> {
  const refresh = () => applyPlatformAppKeys().catch(error => {
    console.error("[app-keys] refresh failed", error instanceof Error ? error.name : "UnknownError");
  });
  await refresh();
  timer ??= setInterval(() => void refresh(), 30_000);
  timer.unref();
}
export function stopPlatformAppKeySync() {
  if (timer) clearInterval(timer);
  timer = null;
}

async function views(db: VaultDb): Promise<AppView[]> {
  const [rows, apiUrl] = await Promise.all([savedRows(db), getApiUrl()]);
  const base = apiUrl.replace(/\/+$/, "");
  return PLATFORM_APPS.map(app => {
    const row = rows.get(labelFor(app.id));
    let values: Record<string, string> = {};
    if (row) { try { values = readValues(row.ciphertext); } catch { /* Shown as not saved, so the owner enters it again. */ } }
    const onServer = !row && envNames(app).every(name => isReal(process.env[name]));
    return {
      id: app.id, label: app.label, group: app.group, unlocks: app.unlocks, consoleUrl: app.consoleUrl, callbackLabel: app.callbackLabel,
      source: row && Object.keys(values).length ? "panel" : onServer ? "server" : "none",
      updatedAt: row?.updatedAt ?? null,
      callbackUrls: app.callbackPaths.map(path => `${base}${path}`),
      fields: app.fields.map(({ pattern: _pattern, ...field }) => {
        const value = values[field.name];
        return { ...field, saved: Boolean(value), last4: value && field.secret && value.length >= 12 ? value.slice(-4) : null, value: value && !field.secret ? value : null };
      }),
    };
  });
}

export const listPlatformAppKeys = () => views(prisma);

function findApp(id: string): PlatformApp {
  const app = PLATFORM_APPS.find(candidate => candidate.id === id);
  if (!app) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "This service is not in the list.");
  return app;
}

type Actor = { userId: string; ipAddress?: string; userAgent?: string };
const lockApp = (tx: Prisma.TransactionClient, id: string) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`platform-app-keys:${id}`}, 0))`;

/** Blank secrets keep the saved value. Every required key must exist before anything is saved. */
export async function savePlatformAppKeys(id: string, input: Record<string, string>, actor: Actor): Promise<AppView[]> {
  const app = findApp(id);
  const unknown = Object.keys(input).find(name => !app.fields.some(field => field.name === name));
  if (unknown) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "One of these keys does not belong to this service.");
  const { result, values } = await prisma.$transaction(async tx => {
    await lockApp(tx, id);
    const row = (await savedRows(tx)).get(labelFor(id));
    let saved: Record<string, string> = {};
    if (row) { try { saved = readValues(row.ciphertext); } catch { /* Replaced below. */ } }
    const values: Record<string, string> = {};
    const changed: string[] = [];
    for (const field of app.fields) {
      const typed = input[field.name]?.trim();
      // A visible optional value can be cleared; a blank secret means "keep it".
      const value = typed || (typed === "" && !field.secret ? "" : saved[field.name] ?? "");
      if (!value && !field.optional) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `Enter the ${app.label} ${field.label.toLowerCase()}.`);
      if (!value) { if (saved[field.name]) changed.push(field.name); continue; }
      if (/[^\x21-\x7e]/.test(value) || /^your_/i.test(value) || (field.pattern && !field.pattern.test(value))) {
        throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `Check the ${app.label} ${field.label.toLowerCase()}.${field.hint ? ` ${field.hint}.` : ""}`);
      }
      values[field.name] = value;
      if (value !== saved[field.name]) changed.push(field.name);
    }
    const data = {
      ciphertext: encryptToken(JSON.stringify(values)), last4: null,
      metadata: JSON.stringify({ purpose: PURPOSE, app: id }), lastRotatedAt: new Date(),
    };
    if (row) await tx.secretVaultEntry.update({ where: { id: row.id }, data });
    else await tx.secretVaultEntry.create({ data: { ...data, scope: "PLATFORM", tenantId: null, provider: "CUSTOM", label: labelFor(id), createdByUserId: actor.userId } });
    // Names only. A key value never reaches the audit log.
    await logAudit({ ...actor, tenantId: null, action: "UPDATE", resource: "PlatformAppKeys", resourceId: id, newValues: { changed } }, tx);
    return { result: await views(tx), values };
  });
  restoreEnv(app);
  applyToProcess(app, values);
  return result;
}

export async function removePlatformAppKeys(id: string, actor: Actor): Promise<AppView[]> {
  const app = findApp(id);
  await prisma.$transaction(async tx => {
    await lockApp(tx, id);
    const removed = await tx.secretVaultEntry.deleteMany({ where: { scope: "PLATFORM", tenantId: null, provider: "CUSTOM", label: labelFor(id) } });
    if (!removed.count) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "No keys are saved for this service.");
    await logAudit({ ...actor, tenantId: null, action: "DELETE", resource: "PlatformAppKeys", resourceId: id }, tx);
  });
  restoreEnv(app);
  return views(prisma);
}
