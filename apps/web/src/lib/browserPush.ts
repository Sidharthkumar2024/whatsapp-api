import type { AuthUserPublic } from "@nexaflow/shared";
import type { FirebaseOptions } from "firebase/app";
import { api, tokenStore } from "./api";
import { isImpersonating } from "./jwtDecode";

const DEVICE_PATH = "/api/v1/devices";
const WEB_PUSH_PATH = `${DEVICE_PATH}/web-push`;
const WORKER_PATH = "/nexa-push-worker.js";
const WORKER_SCOPE = "/nexa-browser-push/";
// The service worker reads the same cache entry to enforce the device opt-in.
const CACHE_NAME = "nexaflow-browser-push";
const DEVICE_RECORD = `${WORKER_SCOPE}device`;
const FIREBASE_APP = "nexaflow-browser-push";

export type BrowserPushUser = Pick<AuthUserPublic, "id" | "tenantId">;

type EnabledConfig = {
  enabled: true;
  firebaseConfig: Pick<FirebaseOptions, "apiKey" | "projectId" | "messagingSenderId" | "appId">;
  vapidKey: string;
};

type BrowserPushConfig = EnabledConfig | { enabled: false };

type DeviceRecord = {
  enabled: boolean;
  token: string;
  endpoint: string;
  userId: string;
  tenantId: string;
};

export type BrowserPushStatus =
  | { kind: "unsupported" | "unconfigured" | "blocked" | "active" | "cleanup" | "unavailable"; canDisable: boolean }
  | { kind: "off"; config: EnabledConfig; canDisable: boolean };

let sessionGeneration = 0;

function browserSupportsPush() {
  return typeof window !== "undefined" && window.isSecureContext &&
    "Notification" in window && "PushManager" in window && "serviceWorker" in navigator && "caches" in window;
}

async function readDevice(): Promise<DeviceRecord | null> {
  const response = await caches.match(DEVICE_RECORD, { cacheName: CACHE_NAME });
  return response ? response.json() as Promise<DeviceRecord> : null;
}

async function writeDevice(device: DeviceRecord) {
  const cache = await caches.open(CACHE_NAME);
  await cache.put(DEVICE_RECORD, new Response(JSON.stringify(device), {
    headers: { "Content-Type": "application/json" },
  }));
}

async function removeDevice() {
  if (await caches.has(CACHE_NAME)) {
    const cache = await caches.open(CACHE_NAME);
    await cache.delete(DEVICE_RECORD);
  }
}

function ownsDevice(device: DeviceRecord | null, user: BrowserPushUser): device is DeviceRecord {
  return device?.userId === user.id && device.tenantId === user.tenantId;
}

async function ownWorker() {
  const registration = await navigator.serviceWorker.getRegistration(WORKER_SCOPE);
  return registration?.scope === new URL(WORKER_SCOPE, location.origin).href ? registration : undefined;
}

export async function inspectBrowserPush(user: BrowserPushUser, signal?: AbortSignal): Promise<BrowserPushStatus> {
  if (!browserSupportsPush()) return { kind: "unsupported", canDisable: false };
  if (isImpersonating(tokenStore.getAccess())) return { kind: "unconfigured", canDisable: false };
  const device = await readDevice();
  const canDisable = ownsDevice(device, user);
  if (canDisable && !device.enabled) return { kind: "cleanup", canDisable };
  if (Notification.permission === "denied") return { kind: "blocked", canDisable };

  try {
    const config = await api.get<BrowserPushConfig>(`${WEB_PUSH_PATH}/config`, { signal });
    if (!config.enabled) return { kind: "unconfigured", canDisable };
    if (canDisable && Notification.permission === "granted") {
      const registration = await ownWorker();
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription?.endpoint === device.endpoint) {
        const { registered } = await api.post<{ registered: boolean }>(`${WEB_PUSH_PATH}/status`, { fcmToken: device.token }, { signal });
        if (registered) return { kind: "active", canDisable };
      }
    }
    return { kind: "off", config, canDisable };
  } catch {
    return { kind: "unavailable", canDisable };
  }
}

async function activeWorker() {
  const registration = await navigator.serviceWorker.register(WORKER_PATH, { scope: WORKER_SCOPE });
  if (registration.active?.state === "activated") return registration;

  const worker = registration.installing ?? registration.waiting ?? registration.active;
  if (!worker) throw new Error("Browser notification worker unavailable.");
  await new Promise<void>((resolve, reject) => {
    const finish = (error?: Error) => {
      window.clearTimeout(timer);
      worker.removeEventListener("statechange", onState);
      if (error) reject(error);
      else resolve();
    };
    const onState = () => {
      if (worker.state === "activated") finish();
      else if (worker.state === "redundant") finish(new Error("Browser notification worker did not install."));
    };
    const timer = window.setTimeout(() => finish(new Error("Browser notification worker timed out.")), 8_000);
    worker.addEventListener("statechange", onState);
    onState();
  });
  return registration;
}

async function unsubscribeBrowser() {
  const worker = await ownWorker();
  const subscription = await worker?.pushManager.getSubscription();
  if (subscription) await subscription.unsubscribe();
  if (worker) {
    const notices = await worker.getNotifications();
    for (const notice of notices) notice.close();
  }
}

function revokeToken(token: string, signal?: AbortSignal) {
  return api.delete(WEB_PUSH_PATH, { json: { fcmToken: token }, signal });
}

export async function enableBrowserPush(config: EnabledConfig, user: BrowserPushUser): Promise<NotificationPermission> {
  if (!user.tenantId || isImpersonating(tokenStore.getAccess())) throw new Error("An active account is required.");
  const generation = sessionGeneration;
  // Keep the permission prompt within the user's click, before loading the SDK.
  const permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
  if (permission !== "granted" || generation !== sessionGeneration) return permission;

  const [firebase, messaging] = await Promise.all([import("firebase/app"), import("firebase/messaging")]);
  if (!await messaging.isSupported()) throw new Error("Browser notifications are unsupported.");
  const app = firebase.getApps().find(({ name }) => name === FIREBASE_APP) ?? firebase.initializeApp(config.firebaseConfig, FIREBASE_APP);
  const instance = messaging.getMessaging(app);
  const serviceWorkerRegistration = await activeWorker();
  const token = await messaging.getToken(instance, { serviceWorkerRegistration, vapidKey: config.vapidKey });
  const subscription = await serviceWorkerRegistration.pushManager.getSubscription();
  if (!token || !subscription) throw new Error("Browser notification registration returned no subscription.");

  const device = { enabled: true, token, endpoint: subscription.endpoint, userId: user.id, tenantId: user.tenantId };
  try {
    if (generation !== sessionGeneration) throw new Error("The account session has changed.");
    await api.post(DEVICE_PATH, { fcmToken: token, platform: "WEB" });
    if (generation !== sessionGeneration) throw new Error("The account session has changed.");
    await writeDevice(device);
    if (generation !== sessionGeneration) throw new Error("The account session has changed.");
    return permission;
  } catch (error) {
    await Promise.allSettled([removeDevice(), unsubscribeBrowser(), revokeToken(token, AbortSignal.timeout(2_000))]);
    throw error;
  }
}

export async function disableBrowserPush(user: BrowserPushUser) {
  if (isImpersonating(tokenStore.getAccess())) return;
  const device = await readDevice();
  if (!ownsDevice(device, user)) return;
  // Stop OS notifications immediately, even if the account API is offline.
  await writeDevice({ ...device, enabled: false });
  const [revoked] = await Promise.allSettled([revokeToken(device.token, AbortSignal.timeout(8_000)), unsubscribeBrowser()]);
  if (revoked.status === "rejected") throw revoked.reason;
  await removeDevice();
}

export async function disableBrowserPushForSignOut() {
  sessionGeneration += 1;
  if (typeof window === "undefined" || !("caches" in window)) return;
  if (isImpersonating(tokenStore.getAccess())) return;
  const device = await readDevice().catch(() => null);
  if (!device) return;
  await removeDevice().catch(() => undefined);
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      Promise.allSettled([revokeToken(device.token, controller.signal), unsubscribeBrowser()]),
      new Promise<void>((resolve) => {
        timer = setTimeout(() => { controller.abort(); resolve(); }, 2_000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
