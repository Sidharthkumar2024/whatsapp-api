import { createPrivateKey } from "node:crypto";
import jwt from "jsonwebtoken";
import { prisma, DevicePlatform, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { z } from "zod";
import { splitOriginsEnabled } from "../lib/webOrigins";
import { conversationViewers } from "./conversationAccess";
import { maskPhoneLabel } from "../middleware/privacy";
import { isPlatformSessionActive } from "./platformSession.service";

// ----------------------------------------------------------------------------
// FCM HTTP v1 push notifications.
//
// We talk to FCM directly rather than depend on firebase-admin — same trick
// the Google Ads service uses for OAuth (jsonwebtoken is already a dep, the
// dep tree stays slim). Two pieces of state to manage:
//
//   1. Service account: pulled from FIREBASE_SERVICE_ACCOUNT_JSON env var.
//      We expect the standard Firebase service-account JSON shape with
//      `project_id`, `client_email`, and `private_key`.
//   2. Access token: minted by signing a JWT with the service account's
//      RSA-256 key, then exchanging at https://oauth2.googleapis.com/token
//      for a 1-hour bearer token. Cached in-process so we don't sign a JWT
//      per send.
//
// The service degrades gracefully when no service account is configured:
// every send is a no-op and we log once on boot, so the rest of the app
// runs fine in dev without Firebase set up.
// ----------------------------------------------------------------------------

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
  token_uri?: string;
}

interface CachedToken {
  accessToken: string;
  expiresAt: number; // ms epoch
}

const TOKEN_REFRESH_BUFFER_MS = 60_000; // refresh 1 min early

let cachedToken: CachedToken | null = null;
let serviceAccount: ServiceAccount | null | undefined; // undefined = unread

const firebaseWebConfigSchema = z.object({
  apiKey: z.string().trim().min(1),
  projectId: z.string().trim().min(1),
  messagingSenderId: z.string().trim().regex(/^\d+$/),
  appId: z.string().trim().min(1),
});

type WebPushConfig = { enabled: false } | {
  enabled: true;
  firebaseConfig: z.infer<typeof firebaseWebConfigSchema>;
  vapidKey: string;
};

let webPushConfig: WebPushConfig | undefined;

function readServiceAccount(): ServiceAccount | null {
  if (serviceAccount !== undefined) return serviceAccount;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) {
    console.warn(
      "[push] FIREBASE_SERVICE_ACCOUNT_JSON not set — push notifications disabled.",
    );
    serviceAccount = null;
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as ServiceAccount;
    if (!parsed.project_id || !parsed.client_email || !parsed.private_key) {
      console.warn(
        "[push] FIREBASE_SERVICE_ACCOUNT_JSON missing required fields — push disabled.",
      );
      serviceAccount = null;
      return null;
    }
    // Some deployment systems escape the newlines in the private key when
    // moving JSON through env vars. Restore them so jsonwebtoken can read
    // the PEM.
    parsed.private_key = parsed.private_key.replace(/\\n/g, "\n");
    serviceAccount = parsed;
    return serviceAccount;
  } catch {
    console.warn("[push] FIREBASE_SERVICE_ACCOUNT_JSON failed to parse.");
    serviceAccount = null;
    return null;
  }
}

export function getWebPushConfig(): WebPushConfig {
  if (webPushConfig) return webPushConfig;
  webPushConfig = { enabled: false };
  const raw = process.env.FIREBASE_WEB_CONFIG_JSON;
  const vapidKey = process.env.FIREBASE_WEB_VAPID_KEY?.trim().replace(/=$/, "");
  if (!raw || !vapidKey || !/^[A-Za-z0-9_-]{87}$/.test(vapidKey)) return webPushConfig;
  if (Buffer.from(vapidKey, "base64url")[0] !== 4) return webPushConfig;

  try {
    // Return only the allowed public Web SDK fields, even if the JSON has extra keys.
    const firebaseConfig = firebaseWebConfigSchema.parse(JSON.parse(raw));
    const sender = readServiceAccount();
    if (sender?.project_id === firebaseConfig.projectId && createPrivateKey(sender.private_key).asymmetricKeyType === "rsa") {
      webPushConfig = { enabled: true, firebaseConfig, vapidKey };
    }
  } catch {
    // A partial or invalid browser setup should leave existing native push usable.
  }
  return webPushConfig;
}

async function getAccessToken(): Promise<string | null> {
  const sa = readServiceAccount();
  if (!sa) return null;
  if (cachedToken && cachedToken.expiresAt > Date.now() + TOKEN_REFRESH_BUFFER_MS) {
    return cachedToken.accessToken;
  }

  const now = Math.floor(Date.now() / 1000);
  const assertion = jwt.sign(
    {
      iss: sa.client_email,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: sa.token_uri ?? "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    },
    sa.private_key,
    { algorithm: "RS256" },
  );

  const tokenUri = sa.token_uri ?? "https://oauth2.googleapis.com/token";
  const body = new URLSearchParams({
    grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
    assertion,
  }).toString();

  const resp = await fetch(tokenUri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body, signal: AbortSignal.timeout(20_000) });
  if (!resp.ok) {
    const text = await resp.text().catch(() => "");
    console.warn(
      `[push] OAuth exchange failed (HTTP ${resp.status}): ${text.slice(0, 200)}`,
    );
    return null;
  }
  const parsed = (await resp.json()) as {
    access_token?: string;
    expires_in?: number;
  };
  if (!parsed.access_token) {
    console.warn("[push] OAuth response missing access_token");
    return null;
  }
  cachedToken = {
    accessToken: parsed.access_token,
    expiresAt: Date.now() + (parsed.expires_in ?? 3500) * 1000,
  };
  return cachedToken.accessToken;
}

// ----------------------------------------------------------------------------
// Send primitives
// ----------------------------------------------------------------------------

export interface PushPayload {
  title: string;
  body: string;
  /**
   * Data-only fields delivered to the mobile app's message handler. Used
   * to deep-link the tap (e.g. { type: "message", conversationId: "..." }).
   * All values must be strings — FCM rejects non-string data fields.
   */
  data?: Record<string, string>;
}

interface SendResult {
  delivered: number;
  failed: number;
  prunedTokens: number;
}

const webMessageData = {
  kind: "nexaflow-browser-notification",
  type: "message",
  title: "Nexa Flow",
  body: "You have a new WhatsApp message.",
};

const deviceTokenSelect = { id: true, fcmToken: true, platform: true, userId: true, platformSessionId: true } as const;
type DeviceToken = Prisma.UserDeviceGetPayload<{ select: typeof deviceTokenSelect }>;

async function sendOne(
  accessToken: string,
  projectId: string,
  fcmToken: string,
  payload: PushPayload,
  web: boolean,
): Promise<"sent" | "invalid-token" | "error"> {
  // Web notifications can be visible on a shared device or lock screen. Use
  // a data-only payload so the browser worker can show one generic alert.
  const content = web ? {
    data: webMessageData,
    webpush: { headers: { TTL: "300" } },
  } : {
    notification: { title: payload.title, body: payload.body },
    data: payload.data,
    android: { priority: "high" },
    apns: {
      headers: { "apns-priority": "10" },
      payload: { aps: { sound: "default" } },
    },
  };
  const resp = await fetch(
    `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ message: { token: fcmToken, ...content } }), signal: AbortSignal.timeout(20_000) },
  );
  if (resp.ok) return "sent";
  // FCM returns UNREGISTERED (404) or INVALID_ARGUMENT (400) when the token
  // belongs to a device that's been uninstalled or wiped. We prune those.
  if (resp.status === 404 || resp.status === 400) {
    const text = await resp.text().catch(() => "");
    if (
      text.includes("UNREGISTERED") ||
      text.includes("invalid registration token") ||
      text.includes("INVALID_ARGUMENT")
    ) {
      return "invalid-token";
    }
  }
  const text = await resp.text().catch(() => "");
  console.warn(`[push] send failed (HTTP ${resp.status}): ${text.slice(0, 200)}`);
  return "error";
}

async function fanout(
  tokens: DeviceToken[],
  payload: PushPayload,
  includeBrowser = false,
  maskedUserIds?: Set<string>,
): Promise<SendResult> {
  const eligible = tokens.filter(({ platform }) => platform !== DevicePlatform.WEB || (includeBrowser && getWebPushConfig().enabled));
  if (!eligible.length) return { delivered: 0, failed: 0, prunedTokens: 0 };
  const requireBrowserSession = splitOriginsEnabled();
  const sa = readServiceAccount();
  if (!sa) return { delivered: 0, failed: 0, prunedTokens: 0 };
  let accessToken: string | null = null;
  let delivered = 0;
  let failed = 0;
  const invalidDevices: DeviceToken[] = [];
  for (const t of eligible) {
    const web = t.platform === DevicePlatform.WEB;
    // Also suppress expired sessions and rows left behind if logout cleanup failed.
    if (web && (t.platformSessionId
      ? !await isPlatformSessionActive(t.platformSessionId, t.userId).catch(() => false)
      : requireBrowserSession)) continue;
    accessToken ??= await getAccessToken();
    if (!accessToken) break;
    const preview = !web && maskedUserIds?.has(t.userId) ? { ...payload, title: maskPhoneLabel(payload.title) } : payload;
    const result = await sendOne(accessToken, sa.project_id, t.fcmToken, preview, web)
      .catch(() => "error" as const);
    if (result === "sent") delivered += 1;
    else if (result === "invalid-token") invalidDevices.push(t);
    else failed += 1;
  }
  const pruned = invalidDevices.length > 0
    ? await prisma.userDevice.deleteMany({ where: { OR: invalidDevices } }).catch(() => null)
    : null;
  return { delivered, failed, prunedTokens: pruned?.count ?? 0 };
}

// ----------------------------------------------------------------------------
// Public API
// ----------------------------------------------------------------------------

export async function sendToUser(
  userId: string,
  payload: PushPayload,
): Promise<SendResult> {
  const devices = await prisma.userDevice.findMany({
    where: { userId },
    select: deviceTokenSelect,
  });
  return fanout(devices, payload);
}

/**
 * Fan-out a tenant-wide notification. Use cases:
 *   - New lead created
 *   - Wallet low-balance alert
 */
export async function sendToTenant(
  tenantId: string,
  payload: PushPayload,
): Promise<SendResult> {
  const devices = await prisma.userDevice.findMany({
    where: { tenantId },
    select: deviceTokenSelect,
  });
  return fanout(devices, payload);
}

export async function sendToConversationViewers(
  tenantId: string,
  conversationId: string,
  payload: PushPayload,
): Promise<SendResult> {
  const viewers = await conversationViewers(tenantId, conversationId);
  if (viewers.length === 0) return { delivered: 0, failed: 0, prunedTokens: 0 };
  const devices = await prisma.userDevice.findMany({
    where: { tenantId, userId: { in: viewers.map(({ id }) => id) } },
    select: deviceTokenSelect,
  });
  const maskedUserIds = new Set(viewers.filter(({ maskPhone }) => maskPhone).map(({ id }) => id));
  return fanout(devices, payload, payload.data?.type === "message", maskedUserIds);
}

// ----------------------------------------------------------------------------
// Device registration
// ----------------------------------------------------------------------------

export async function registerDevice(args: {
  userId: string;
  tenantId: string | null;
  fcmToken: string;
  platform?: DevicePlatform;
  label?: string;
  platformSessionId?: string;
}) {
  const trimmed = args.fcmToken.trim();
  if (!trimmed) {
    throw new Error("fcmToken required");
  }
  const platform = args.platform ?? DevicePlatform.ANDROID;
  const binding = {
    userId: args.userId,
    tenantId: args.tenantId,
    platform,
    platformSessionId: platform === DevicePlatform.WEB ? args.platformSessionId ?? null : null,
    label: args.label ?? null,
    lastSeenAt: new Date(),
  };
  // Rebind the token if a device signs in with a new user or browser session.
  const writeBinding = (db: Pick<Prisma.TransactionClient, "userDevice">) => db.userDevice.upsert({
    where: { fcmToken: trimmed },
    create: { fcmToken: trimmed, ...binding },
    update: binding,
  });
  const { platformSessionId } = binding;
  if (!platformSessionId) return writeBinding(prisma);
  return prisma.$transaction(async (tx) => {
    const device = await writeBinding(tx);
    // Roll back a late write from an ended session, including an upsert that
    // would otherwise overwrite a newer browser's binding for the same token.
    if (!await isPlatformSessionActive(platformSessionId, args.userId)) {
      throw new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Browser session has expired.");
    }
    return device;
  });
}

export async function unregisterDevice(args: {
  userId: string;
  fcmToken: string;
}): Promise<void> {
  await prisma.userDevice.deleteMany({
    where: { userId: args.userId, fcmToken: args.fcmToken.trim(), platformSessionId: null },
  });
}

interface BrowserDeviceScope {
  userId: string;
  tenantId: string;
  fcmToken: string;
  platformSessionId?: string;
}

function browserDeviceWhere({ userId, tenantId, fcmToken, platformSessionId }: BrowserDeviceScope) {
  return { userId, tenantId, fcmToken, platform: DevicePlatform.WEB, platformSessionId: platformSessionId ?? null };
}

export async function isWebPushDeviceRegistered(scope: BrowserDeviceScope): Promise<boolean> {
  return Boolean(await prisma.userDevice.findFirst({ where: browserDeviceWhere(scope), select: { id: true } }));
}

export async function unregisterWebPushDevice(scope: BrowserDeviceScope): Promise<number> {
  const { count } = await prisma.userDevice.deleteMany({ where: browserDeviceWhere(scope) });
  return count;
}

export async function listUserDevices(userId: string) {
  return prisma.userDevice.findMany({
    where: { userId },
    select: {
      id: true,
      platform: true,
      label: true,
      lastSeenAt: true,
      createdAt: true,
    },
    orderBy: { lastSeenAt: "desc" },
  });
}
