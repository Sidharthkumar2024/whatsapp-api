import type { RemoteMessage } from "@react-native-firebase/messaging";
import Constants from "expo-constants";
import type { Href } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { AppState, PermissionsAndroid, Platform } from "react-native";
import { PARTNER_APP_BRAND } from "./appBrand";
import { api, ApiClientError, authSession } from "./api";
import { useNotification } from "../store/notification";

interface PushRouter {
  push: (href: Href) => void;
}

type NotificationPermission = "allowed" | "blocked" | "unavailable" | "unknown";
type RegistrationResult = "registered" | "denied" | "unavailable" | "failed" | "session-changed";
type AndroidPermissionResult = boolean | "already-asked" | "deferred";

const ANDROID_NOTIFICATION_PROMPT_KEY = "nexaflow_android_notification_prompt_attempted_v1";
let androidPermissionRequest: Promise<AndroidPermissionResult> | undefined;

function getNativeMessaging() {
  if (Platform.OS !== "android" && Platform.OS !== "ios") return null;
  const extra = Constants.expoConfig?.extra;
  if (extra?.nativePushEnabled === false && !(Platform.OS === "android" && extra.previewAndroidPushEnabled === true)) return null;
  try {
    // Resolve lazily so the web preview and Expo Go can open without Firebase.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const sdk = require("@react-native-firebase/messaging") as typeof import("@react-native-firebase/messaging");
    return { sdk, messaging: sdk.getMessaging() };
  } catch (error) {
    // Firebase is unavailable in Expo Go and when native setup is missing.
    if (!(error instanceof Error && error.message.includes("RNFBApp"))) {
      console.warn("[push] messaging unavailable", error);
    }
    return null;
  }
}

async function askAndroidNotificationPermission(firstOpen: boolean): Promise<AndroidPermissionResult> {
  if (androidPermissionRequest) {
    const result = await androidPermissionRequest;
    // A Settings action may arrive while an automatic check is skipping a prior attempt.
    return !firstOpen && (result === "already-asked" || result === "deferred")
      ? askAndroidNotificationPermission(false)
      : result;
  }

  androidPermissionRequest = (async () => {
    const permission = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
    const alreadyAllowed = await PermissionsAndroid.check(permission);
    if (firstOpen && AppState.currentState !== "active") return "deferred";
    if (!firstOpen && alreadyAllowed) return true;

    try {
      if (firstOpen && await SecureStore.getItemAsync(ANDROID_NOTIFICATION_PROMPT_KEY)) {
        return alreadyAllowed || "already-asked";
      }
      if (firstOpen && AppState.currentState !== "active") return "deferred";
      // Remember the attempt before asking in case the app is closed with the dialog open.
      await SecureStore.setItemAsync(ANDROID_NOTIFICATION_PROMPT_KEY, "1");
    } catch {
      // Settings can still ask if this install cannot save the attempt marker.
      if (firstOpen) return alreadyAllowed;
    }

    if (firstOpen && !alreadyAllowed && AppState.currentState !== "active") {
      await SecureStore.deleteItemAsync(ANDROID_NOTIFICATION_PROMPT_KEY).catch(() => undefined);
      return "deferred";
    }
    return alreadyAllowed || (await PermissionsAndroid.request(permission)) === PermissionsAndroid.RESULTS.GRANTED;
  })().finally(() => { androidPermissionRequest = undefined; });
  return androidPermissionRequest;
}

export async function requestFirstAndroidNotificationPermission(): Promise<"complete" | "deferred"> {
  if (Platform.OS !== "android" || Number(Platform.Version) < 33 || !getNativeMessaging()) return "complete";
  if (AppState.currentState !== "active") return "deferred";
  try {
    return (await askAndroidNotificationPermission(true)) === "deferred" ? "deferred" : "complete";
  } catch {
    return "complete";
  }
}

async function ensurePermission(
  { sdk, messaging }: NonNullable<ReturnType<typeof getNativeMessaging>>,
  allowAndroidPrompt: boolean,
) {
  if (Platform.OS === "android") {
    if (Number(Platform.Version) < 33) return true;
    return allowAndroidPrompt
      ? (await askAndroidNotificationPermission(false)) === true
      : PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
  }
  const status = await sdk.requestPermission(messaging);
  return status === sdk.AuthorizationStatus.AUTHORIZED || status === sdk.AuthorizationStatus.PROVISIONAL;
}

export async function getNotificationPermission(): Promise<NotificationPermission> {
  const native = getNativeMessaging();
  if (!native) return "unavailable";
  try {
    const { sdk, messaging } = native;
    const status = await sdk.hasPermission(messaging);
    return status === sdk.AuthorizationStatus.AUTHORIZED || status === sdk.AuthorizationStatus.PROVISIONAL
      ? "allowed"
      : "blocked";
  } catch {
    return "unknown";
  }
}

export async function registerThisDevice({ allowAndroidPrompt = true } = {}): Promise<RegistrationResult> {
  const generation = authSession.generation();
  const native = getNativeMessaging();
  if (!native) return "unavailable";
  try {
    if (!(await ensurePermission(native, allowAndroidPrompt))) return "denied";
    const fcmToken = await native.sdk.getToken(native.messaging);
    if (authSession.generation() !== generation) return "session-changed";
    if (!fcmToken) return "failed";
    await api.post("/api/v1/devices", {
      fcmToken,
      platform: Platform.OS === "ios" ? "IOS" : "ANDROID",
    });
    return authSession.generation() === generation ? "registered" : "session-changed";
  } catch (error) {
    console.warn(
      "[push] device registration failed",
      error instanceof ApiClientError ? error.status : undefined,
    );
    return "failed";
  }
}

export async function unregisterThisDevice(bound?: { accessToken: string; isCurrent: () => boolean }): Promise<void> {
  const native = getNativeMessaging();
  if (!native) return;
  try {
    const fcmToken = await native.sdk.getToken(native.messaging);
    if (fcmToken && (!bound || bound.isCurrent())) {
      if (bound) await api.requestOnce("delete", "/api/v1/devices", { fcmToken }, bound.accessToken, bound.isCurrent);
      else await api.delete("/api/v1/devices", { fcmToken });
    }
  } catch {
    // Server deregistration is best-effort and local sign-out continues.
  }
}

function getConversationId(message: RemoteMessage | null) {
  const id = message?.data?.conversationId;
  return typeof id === "string" && /^[\w-]{1,64}$/.test(id) ? id : undefined;
}

export async function wirePushHandlers(router: PushRouter, signal: AbortSignal): Promise<() => void> {
  const generation = authSession.generation();
  const native = getNativeMessaging();
  const current = () => !signal.aborted && authSession.generation() === generation;
  if (!native || !current()) return () => undefined;
  const { sdk, messaging } = native;
  const subscriptions: (() => void)[] = [];
  const cleanup = () => {
    for (const unsubscribe of subscriptions.splice(0)) {
      try { unsubscribe(); } catch { /* Dispose the remaining listeners as well. */ }
    }
  };

  function handleTap(message: RemoteMessage | null) {
    const id = getConversationId(message);
    if (current() && id) router.push(`/conversations/${id}`);
  }

  try {
    subscriptions.push(sdk.onTokenRefresh(messaging, async (fcmToken) => {
      if (!current() || !fcmToken.trim()) return;
      try {
        // Token rotation must not reopen a system permission dialog. Android
        // 13+ checks its runtime permission; iOS reads its existing grant.
        let allowed: boolean;
        if (Platform.OS === "android") {
          allowed = Number(Platform.Version) < 33 || await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
        } else {
          const status = await sdk.hasPermission(messaging);
          allowed = status === sdk.AuthorizationStatus.AUTHORIZED || status === sdk.AuthorizationStatus.PROVISIONAL;
        }
        if (!allowed || !current()) return;
        await api.post("/api/v1/devices", { fcmToken, platform: Platform.OS === "ios" ? "IOS" : "ANDROID" });
      } catch (error) {
        console.warn("[push] refreshed device registration failed", error instanceof ApiClientError ? error.status : undefined);
      }
    }));
    subscriptions.push(sdk.onMessage(messaging, (message) => {
      if (!current()) return;
      useNotification.getState().show({
        title: message.notification?.title ?? "New WhatsApp message",
        body: message.notification?.body ?? `Open ${PARTNER_APP_BRAND?.appName ?? "NexaFlow"} to reply.`,
        conversationId: getConversationId(message),
      });
    }));
    subscriptions.push(sdk.onNotificationOpenedApp(messaging, handleTap));
    void sdk.getInitialNotification(messaging).then(handleTap).catch(() => undefined);
  } catch (error) {
    cleanup();
    throw error;
  }
  return cleanup;
}
