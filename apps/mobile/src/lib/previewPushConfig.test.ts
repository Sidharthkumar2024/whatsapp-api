import type { ExpoConfig } from "expo/config";

jest.mock("node:fs", () => ({ readFileSync: jest.fn() }));

const configure = jest.requireActual<(context: { config: ExpoConfig }) => ExpoConfig>("../../app.config.js");
const { expo } = jest.requireActual<{ expo: ExpoConfig }>("../../app.json");
const { readFileSync } = jest.requireMock<{ readFileSync: jest.Mock<string, [string, string]> }>("node:fs");
const previewPackage = "com.nexaflow.ai.preview";
const googleServicesFile = "./google-services.json";
const previousEnv = process.env;

function mockAndroidClient(packageName: string) {
  readFileSync.mockReturnValue(JSON.stringify({
    project_info: { project_id: "nexaflow-test", project_number: "1234567890" },
    client: [{
      client_info: { mobilesdk_app_id: "1:1234567890:android:test", android_client_info: { package_name: packageName } },
      api_key: [{ current_key: "synthetic-not-a-real-key" }],
    }],
  }));
}

function readFirebaseAutolinking() {
  let autolinking: unknown;
  jest.isolateModules(() => { autolinking = jest.requireActual("../../react-native.config.js"); });
  return autolinking;
}

beforeEach(() => {
  process.env = { ...previousEnv, APP_ENV: "preview", NEXAFLOW_MOBILE_PREVIEW: "1", NEXAFLOW_ANDROID_PREVIEW_PUSH: "0" };
  delete process.env.GOOGLE_SERVICES_JSON;
  readFileSync.mockReset();
});
afterEach(() => { process.env = previousEnv; });

it("keeps the usual preview offline from Firebase even with a configured client file", () => {
  mockAndroidClient(previewPackage);
  process.env.GOOGLE_SERVICES_JSON = googleServicesFile;
  const config = configure({ config: expo });
  expect(config.android).toMatchObject({ package: previewPackage, blockedPermissions: expect.arrayContaining(["android.permission.POST_NOTIFICATIONS"]) });
  expect(config.android?.googleServicesFile).toBeUndefined();
  expect(config.extra?.nativePushEnabled).toBe(false);
  expect(config.extra?.previewAndroidPushEnabled).toBe(false);
  expect(readFileSync).not.toHaveBeenCalled();
  expect(readFirebaseAutolinking()).toEqual({ dependencies: {
    "@react-native-firebase/app": { platforms: { android: null, ios: null } },
    "@react-native-firebase/messaging": { platforms: { android: null, ios: null } },
  } });
});

it("opts in for the matching Android client without enabling iOS Firebase", () => {
  mockAndroidClient(previewPackage);
  process.env.NEXAFLOW_ANDROID_PREVIEW_PUSH = "1";
  process.env.GOOGLE_SERVICES_JSON = googleServicesFile;
  process.env.GOOGLE_SERVICE_INFO_PLIST = "/nonexistent/ios-config.plist";
  const config = configure({ config: expo });
  expect(config.android).toMatchObject({
    package: previewPackage,
    googleServicesFile,
    permissions: expect.arrayContaining(["POST_NOTIFICATIONS"]),
  });
  expect(config.android?.blockedPermissions).not.toContain("android.permission.POST_NOTIFICATIONS");
  expect(config.android?.blockedPermissions).toContain("android.permission.SYSTEM_ALERT_WINDOW");
  expect(config.extra?.previewAndroidPushEnabled).toBe(true);
  expect(config.ios?.googleServicesFile).toBeUndefined();
  expect(config.ios?.entitlements?.["aps-environment"]).toBeUndefined();
  expect(config.plugins).not.toContain("@react-native-firebase/app");
  expect(readFileSync).toHaveBeenCalledWith(expect.stringMatching(/[/\\]apps[/\\]mobile[/\\]google-services\.json$/), "utf8");
  expect(readFirebaseAutolinking()).toEqual({ dependencies: {
    "@react-native-firebase/app": { platforms: { ios: null } },
    "@react-native-firebase/messaging": { platforms: { ios: null } },
  } });
});

it("rejects a missing file, the production app config and a service account file", () => {
  process.env.NEXAFLOW_ANDROID_PREVIEW_PUSH = "1";
  expect(() => configure({ config: expo })).toThrow("requires GOOGLE_SERVICES_JSON");
  process.env.GOOGLE_SERVICES_JSON = googleServicesFile;
  mockAndroidClient("com.nexaflow.ai");
  expect(() => configure({ config: expo })).toThrow(previewPackage);
  readFileSync.mockReturnValue(JSON.stringify({ type: "service_account", private_key: "synthetic" }));
  expect(() => configure({ config: expo })).toThrow("Server credentials belong on the API");
});

it("rejects using the Android-only preview opt-in for the customer app", () => {
  process.env.NEXAFLOW_MOBILE_PREVIEW = "0";
  process.env.NEXAFLOW_ANDROID_PREVIEW_PUSH = "1";
  expect(() => configure({ config: expo })).toThrow("requires NEXAFLOW_MOBILE_PREVIEW=1");
  expect(readFirebaseAutolinking()).toEqual({});
});
