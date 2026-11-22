import * as messaging from "@react-native-firebase/messaging";
import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";
import { AppState, PermissionsAndroid, Platform } from "react-native";
import { useNotification } from "../store/notification";
import { api, authSession } from "./api";
import { getNotificationPermission, registerThisDevice, requestFirstAndroidNotificationPermission, unregisterThisDevice, wirePushHandlers } from "./push";

jest.mock("@react-native-firebase/messaging", () => ({
  __esModule: true,
  AuthorizationStatus: { AUTHORIZED: 1, PROVISIONAL: 2 },
  getMessaging: jest.fn(() => ({})),
  hasPermission: jest.fn(),
  getToken: jest.fn(),
  requestPermission: jest.fn(),
  onMessage: jest.fn(),
  onNotificationOpenedApp: jest.fn(),
  getInitialNotification: jest.fn(),
}));
jest.mock("expo-constants", () => ({
  __esModule: true,
  default: { get expoConfig() { return null; } },
}));
jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));
jest.mock("./api", () => ({
  api: { post: jest.fn(), delete: jest.fn() },
  authSession: { generation: jest.fn(() => 0) },
  ApiClientError: class extends Error {},
}));

const platformProperties = Object.getOwnPropertyDescriptors(Platform);
const originalAppState = AppState.currentState;

beforeEach(() => {
  jest.clearAllMocks();
  Object.defineProperties(Platform, {
    OS: { configurable: true, value: "android" },
    Version: { configurable: true, value: 33 },
  });
  jest.spyOn(PermissionsAndroid, "check");
  jest.spyOn(PermissionsAndroid, "request");
  AppState.currentState = "active";
  let attempted: string | null = null;
  jest.mocked(SecureStore.getItemAsync).mockImplementation(async () => attempted);
  jest.mocked(SecureStore.setItemAsync).mockImplementation(async (_key, value) => { attempted = value; });
  jest.mocked(SecureStore.deleteItemAsync).mockImplementation(async () => { attempted = null; });
  useNotification.getState().clear();
});

afterEach(() => {
  jest.restoreAllMocks();
  Object.defineProperties(Platform, { OS: platformProperties.OS, Version: platformProperties.Version });
  AppState.currentState = originalAppState;
});

it("registers a native Android 13 device only after the OS grants notification permission", async () => {
  jest.mocked(PermissionsAndroid.check).mockResolvedValue(false);
  jest.mocked(PermissionsAndroid.request).mockResolvedValue(PermissionsAndroid.RESULTS.GRANTED);
  jest.mocked(messaging.getToken).mockResolvedValue("android-token");

  await registerThisDevice();

  expect(PermissionsAndroid.request).toHaveBeenCalledWith(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
  expect(messaging.requestPermission).not.toHaveBeenCalled();
  expect(api.post).toHaveBeenCalledWith("/api/v1/devices", { fcmToken: "android-token", platform: "ANDROID" });
});

it("does not register an Android device whose notification permission was denied", async () => {
  jest.mocked(PermissionsAndroid.check).mockResolvedValue(false);
  jest.mocked(PermissionsAndroid.request).mockResolvedValue(PermissionsAndroid.RESULTS.DENIED);

  await registerThisDevice();

  expect(messaging.getToken).not.toHaveBeenCalled();
  expect(api.post).not.toHaveBeenCalled();
});

it("asks once on Android first open even before sign-in, then leaves retries to Settings", async () => {
  jest.mocked(PermissionsAndroid.check).mockResolvedValue(false);
  jest.mocked(PermissionsAndroid.request).mockResolvedValueOnce(PermissionsAndroid.RESULTS.DENIED);

  await expect(requestFirstAndroidNotificationPermission()).resolves.toBe("complete");
  await expect(requestFirstAndroidNotificationPermission()).resolves.toBe("complete");
  await expect(registerThisDevice({ allowAndroidPrompt: false })).resolves.toBe("denied");
  expect(PermissionsAndroid.request).toHaveBeenCalledTimes(1);
  expect(api.post).not.toHaveBeenCalled();

  jest.mocked(PermissionsAndroid.request).mockResolvedValueOnce(PermissionsAndroid.RESULTS.GRANTED);
  jest.mocked(messaging.getToken).mockResolvedValue("allowed-after-settings");
  await expect(registerThisDevice()).resolves.toBe("registered");
  expect(PermissionsAndroid.request).toHaveBeenCalledTimes(2);
  expect(api.post).toHaveBeenCalledWith("/api/v1/devices", { fcmToken: "allowed-after-settings", platform: "ANDROID" });
});

it("joins the same native dialog when Settings setup overlaps a first-open prompt", async () => {
  jest.mocked(PermissionsAndroid.check).mockResolvedValue(false);
  jest.mocked(PermissionsAndroid.request).mockResolvedValue(PermissionsAndroid.RESULTS.GRANTED);
  jest.mocked(messaging.getToken).mockResolvedValue("shared-dialog-token");

  await expect(Promise.all([requestFirstAndroidNotificationPermission(), registerThisDevice()]))
    .resolves.toEqual(["complete", "registered"]);
  expect(PermissionsAndroid.request).toHaveBeenCalledTimes(1);
});

it("defers the Android prompt until the app is in the foreground", async () => {
  AppState.currentState = "background";
  await expect(requestFirstAndroidNotificationPermission()).resolves.toBe("deferred");
  expect(PermissionsAndroid.request).not.toHaveBeenCalled();
  expect(SecureStore.setItemAsync).not.toHaveBeenCalled();

  AppState.currentState = "active";
  jest.mocked(PermissionsAndroid.check).mockResolvedValue(false);
  jest.mocked(PermissionsAndroid.request).mockResolvedValue(PermissionsAndroid.RESULTS.GRANTED);
  await expect(requestFirstAndroidNotificationPermission()).resolves.toBe("complete");
  expect(PermissionsAndroid.request).toHaveBeenCalledTimes(1);
});

it("skips the first-open Android permission flow on older versions and disabled previews", async () => {
  Object.defineProperty(Platform, "Version", { configurable: true, value: 32 });
  await expect(requestFirstAndroidNotificationPermission()).resolves.toBe("complete");
  expect(messaging.getMessaging).not.toHaveBeenCalled();

  Object.defineProperty(Platform, "Version", { configurable: true, value: 33 });
  jest.spyOn(Constants, "expoConfig", "get").mockReturnValue({ name: "Preview", slug: "nexaflow", extra: { nativePushEnabled: false } });
  await expect(requestFirstAndroidNotificationPermission()).resolves.toBe("complete");
  expect(messaging.getMessaging).not.toHaveBeenCalled();
  expect(PermissionsAndroid.request).not.toHaveBeenCalled();
});

it("reads the phone's permission without asking for it or registering the device", async () => {
  jest.mocked(messaging.hasPermission).mockResolvedValue(messaging.AuthorizationStatus.AUTHORIZED);
  expect(await getNotificationPermission()).toBe("allowed");
  jest.mocked(messaging.hasPermission).mockResolvedValue(0);
  expect(await getNotificationPermission()).toBe("blocked");
  expect(PermissionsAndroid.request).not.toHaveBeenCalled();
  expect(api.post).not.toHaveBeenCalled();
});

it("does not register the device if the active account changes during setup", async () => {
  jest.mocked(authSession.generation).mockReturnValueOnce(1).mockReturnValueOnce(2);
  jest.mocked(PermissionsAndroid.check).mockResolvedValue(true);
  jest.mocked(messaging.getToken).mockResolvedValue("android-token");
  expect(await registerThisDevice()).toBe("session-changed");
  expect(api.post).not.toHaveBeenCalled();
});

it("does not initialize Firebase or ask for notifications in a standalone preview", async () => {
  jest.spyOn(Constants, "expoConfig", "get").mockReturnValue({ name: "Nexa Flow Preview", slug: "nexaflow-ai", extra: { nativePushEnabled: false } });
  const router = { push: jest.fn() };
  await registerThisDevice();
  await unregisterThisDevice();
  const cleanup = await wirePushHandlers(router, new AbortController().signal);
  cleanup();
  expect(messaging.getMessaging).not.toHaveBeenCalled();
  expect(PermissionsAndroid.request).not.toHaveBeenCalled();
  expect(api.post).not.toHaveBeenCalled();
});

it("allows Firebase registration only on Android when preview push is opted in", async () => {
  jest.spyOn(Constants, "expoConfig", "get").mockReturnValue({
    name: "Nexa Flow Preview", slug: "nexaflow-ai",
    extra: { nativePushEnabled: false, previewAndroidPushEnabled: true },
  });
  jest.mocked(PermissionsAndroid.check).mockResolvedValue(true);
  jest.mocked(messaging.getToken).mockResolvedValue("android-preview-token");
  await expect(registerThisDevice()).resolves.toBe("registered");
  expect(api.post).toHaveBeenCalledWith("/api/v1/devices", { fcmToken: "android-preview-token", platform: "ANDROID" });

  Object.defineProperty(Platform, "OS", { configurable: true, value: "ios" });
  jest.mocked(messaging.getMessaging).mockClear();
  jest.mocked(api.post).mockClear();
  await expect(registerThisDevice()).resolves.toBe("unavailable");
  expect(messaging.getMessaging).not.toHaveBeenCalled();
  expect(api.post).not.toHaveBeenCalled();
});

it("registers and unregisters an iOS device with the modular Firebase API", async () => {
  Object.defineProperty(Platform, "OS", { configurable: true, value: "ios" });
  jest.mocked(messaging.requestPermission).mockResolvedValue(messaging.AuthorizationStatus.PROVISIONAL);
  jest.mocked(messaging.getToken).mockResolvedValue("ios-token");

  await registerThisDevice();
  await unregisterThisDevice();

  expect(PermissionsAndroid.request).not.toHaveBeenCalled();
  expect(api.post).toHaveBeenCalledWith("/api/v1/devices", { fcmToken: "ios-token", platform: "IOS" });
  expect(api.delete).toHaveBeenCalledWith("/api/v1/devices", { fcmToken: "ios-token" });
});

it("handles foreground, tapped and cold-start notifications and stops after sign-out", async () => {
  const foregroundCleanup = jest.fn();
  const openCleanup = jest.fn();
  jest.mocked(messaging.onMessage).mockReturnValue(foregroundCleanup);
  jest.mocked(messaging.onNotificationOpenedApp).mockReturnValue(openCleanup);
  jest.mocked(messaging.getInitialNotification).mockResolvedValue({ data: { conversationId: "cold-start" }, fcmOptions: {} });
  const router = { push: jest.fn() };
  const controller = new AbortController();

  const cleanup = await wirePushHandlers(router, controller.signal);
  const onForeground = jest.mocked(messaging.onMessage).mock.calls[0][1];
  const onOpen = jest.mocked(messaging.onNotificationOpenedApp).mock.calls[0][1];
  onForeground({ data: { conversationId: "new-message" }, notification: { title: "New", body: "Hello" }, fcmOptions: {} });
  onOpen({ data: { conversationId: "../inbox" }, fcmOptions: {} });
  onOpen({ data: { conversationId: "opened" }, fcmOptions: {} });
  expect(useNotification.getState().notice).toMatchObject({ conversationId: "new-message", title: "New", body: "Hello" });
  expect(router.push.mock.calls).toEqual([["/conversations/cold-start"], ["/conversations/opened"]]);

  controller.abort();
  cleanup();
  onOpen({ data: { conversationId: "signed-out" }, fcmOptions: {} });
  expect(router.push).toHaveBeenCalledTimes(2);
  expect(foregroundCleanup).toHaveBeenCalledTimes(1);
  expect(openCleanup).toHaveBeenCalledTimes(1);
});
