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
  onTokenRefresh: jest.fn(),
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
  jest.mocked(authSession.generation).mockReturnValue(0);
  jest.mocked(api.post).mockResolvedValue({});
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
  jest.mocked(messaging.getInitialNotification).mockResolvedValue(null);
  jest.mocked(messaging.onTokenRefresh).mockReturnValue(jest.fn());
  jest.mocked(messaging.onMessage).mockReturnValue(jest.fn());
  jest.mocked(messaging.onNotificationOpenedApp).mockReturnValue(jest.fn());
});

afterEach(() => {
  useNotification.getState().clear();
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


it("uploads a rotated FCM token for the same permitted signed-in session without asking again", async () => {
  const unsubscribe = jest.fn();
  jest.mocked(messaging.onTokenRefresh).mockReturnValue(unsubscribe);
  jest.mocked(PermissionsAndroid.check).mockResolvedValue(true);
  const controller = new AbortController();
  const cleanup = await wirePushHandlers({ push: jest.fn() }, controller.signal);
  expect(messaging.onTokenRefresh).toHaveBeenCalledTimes(1);
  const onRefresh = jest.mocked(messaging.onTokenRefresh).mock.calls[0][1];
  await onRefresh("rotated-android-token");
  expect(api.post).toHaveBeenCalledWith("/api/v1/devices", { fcmToken: "rotated-android-token", platform: "ANDROID" });
  expect(messaging.getToken).not.toHaveBeenCalled();
  expect(PermissionsAndroid.request).not.toHaveBeenCalled();
  controller.abort(); cleanup();
  expect(unsubscribe).toHaveBeenCalledTimes(1);
  jest.mocked(api.post).mockClear();
  await onRefresh("late-after-signout");
  expect(api.post).not.toHaveBeenCalled();
});


it("does not re-register a rotated token when Android alerts are denied", async () => {
  jest.mocked(PermissionsAndroid.check).mockResolvedValue(false);
  const cleanup = await wirePushHandlers({ push: jest.fn() }, new AbortController().signal);
  await jest.mocked(messaging.onTokenRefresh).mock.calls[0][1]("denied-token");
  expect(api.post).not.toHaveBeenCalled(); expect(PermissionsAndroid.request).not.toHaveBeenCalled();
  cleanup();
});

it.each(["account", "abort"])("discards token rotation after %s changes during permission lookup", async change => {
  let resolve!: (value: boolean) => void;
  jest.mocked(PermissionsAndroid.check).mockReturnValueOnce(new Promise(done => { resolve = done; }));
  jest.mocked(authSession.generation).mockReturnValue(20);
  const controller = new AbortController();
  const cleanup = await wirePushHandlers({ push: jest.fn() }, controller.signal);
  const registering = jest.mocked(messaging.onTokenRefresh).mock.calls[0][1]("old-account-token");
  if (change === "account") jest.mocked(authSession.generation).mockReturnValue(21);
  else controller.abort();
  resolve(true); await registering;
  expect(api.post).not.toHaveBeenCalled(); cleanup();
});

it("ignores foreground content and notification taps immediately after the account epoch changes", async () => {
  jest.mocked(authSession.generation).mockReturnValue(30);
  const router = { push: jest.fn() };
  const cleanup = await wirePushHandlers(router, new AbortController().signal);
  jest.mocked(authSession.generation).mockReturnValue(31);
  jest.mocked(messaging.onMessage).mock.calls[0][1]({ data: { conversationId: "old-private-chat" }, notification: { title: "Old account", body: "Private text" }, fcmOptions: {} });
  jest.mocked(messaging.onNotificationOpenedApp).mock.calls[0][1]({ data: { conversationId: "old-private-chat" }, fcmOptions: {} });
  expect(useNotification.getState().notice).toBeNull(); expect(router.push).not.toHaveBeenCalled();
  cleanup();
});

it("reads existing iOS permission on token refresh without requesting it again", async () => {
  Object.defineProperty(Platform, "OS", { configurable: true, value: "ios" });
  jest.mocked(messaging.hasPermission).mockResolvedValue(messaging.AuthorizationStatus.PROVISIONAL);
  const cleanup = await wirePushHandlers({ push: jest.fn() }, new AbortController().signal);
  await jest.mocked(messaging.onTokenRefresh).mock.calls[0][1]("new-ios-token");
  expect(api.post).toHaveBeenCalledWith("/api/v1/devices", { fcmToken: "new-ios-token", platform: "IOS" });
  expect(messaging.requestPermission).not.toHaveBeenCalled(); cleanup();
});

it("handles a token upload failure without logging the token and leaves later refreshes available", async () => {
  const warning = jest.spyOn(console, "warn").mockImplementation(() => undefined);
  jest.mocked(PermissionsAndroid.check).mockResolvedValue(true);
  jest.mocked(api.post).mockRejectedValueOnce(new Error("fixture-sensitive-token"));
  const cleanup = await wirePushHandlers({ push: jest.fn() }, new AbortController().signal);
  const refresh = jest.mocked(messaging.onTokenRefresh).mock.calls[0][1];
  await refresh("fixture-sensitive-token");
  expect(JSON.stringify(warning.mock.calls)).not.toContain("fixture-sensitive-token");
  await refresh("recovered-token");
  expect(api.post).toHaveBeenLastCalledWith("/api/v1/devices", { fcmToken: "recovered-token", platform: "ANDROID" });
  cleanup();
});

it("cleans partially installed native listeners if setup fails", async () => {
  const rotated = jest.fn(), foreground = jest.fn();
  jest.mocked(messaging.onTokenRefresh).mockReturnValue(rotated);
  jest.mocked(messaging.onMessage).mockReturnValue(foreground);
  jest.mocked(messaging.onNotificationOpenedApp).mockImplementationOnce(() => { throw new Error("listener unavailable"); });
  await expect(wirePushHandlers({ push: jest.fn() }, new AbortController().signal)).rejects.toThrow("listener unavailable");
  expect(rotated).toHaveBeenCalledTimes(1); expect(foreground).toHaveBeenCalledTimes(1);
});
