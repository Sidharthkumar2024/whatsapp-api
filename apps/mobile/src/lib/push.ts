import type { RemoteMessage } from "@react-native-firebase/messaging";
import Constants from "expo-constants";
import type { Href } from "expo-router";
import { PermissionsAndroid, Platform } from "react-native";
import { api, ApiClientError, authSession } from "./api";
import { useNotification } from "../store/notification";

interface PushRouter {
  push: (href: Href) => void;
}

type NotificationPermission = "allowed" | "blocked" | "unavailable" | "unknown";
type RegistrationResult = "registered" | "denied" | "unavailable" | "failed" | "session-changed";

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

async function ensurePermission({ sdk, messaging }: NonNullable<ReturnType<typeof getNativeMessaging>>) {
  if (Platform.OS === "android") {
    if (Number(Platform.Version) < 33) return true;
    const permission = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
    if (await PermissionsAndroid.check(permission)) return true;
    return (await PermissionsAndroid.request(permission)) === PermissionsAndroid.RESULTS.GRANTED;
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

export async function registerThisDevice(): Promise<RegistrationResult> {
  const generation = authSession.generation();
  const native = getNativeMessaging();
  if (!native) return "unavailable";
  try {
    if (!(await ensurePermission(native))) return "denied";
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
  const native = getNativeMessaging();
  if (!native || signal.aborted) return () => undefined;
  const { sdk, messaging } = native;

  function handleTap(message: RemoteMessage | null) {
    const id = getConversationId(message);
    if (!signal.aborted && id) router.push(`/conversations/${id}`);
  }

  const unsubscribeForeground = sdk.onMessage(messaging, (message) => {
    if (signal.aborted) return;
    useNotification.getState().show({
      title: message.notification?.title ?? "New WhatsApp message",
      body: message.notification?.body ?? "Open NexaFlow to reply.",
      conversationId: getConversationId(message),
    });
  });
  const unsubscribeOpened = sdk.onNotificationOpenedApp(messaging, handleTap);
  void sdk.getInitialNotification(messaging).then(handleTap).catch(() => undefined);

  return () => {
    unsubscribeForeground();
    unsubscribeOpened();
  };
}
