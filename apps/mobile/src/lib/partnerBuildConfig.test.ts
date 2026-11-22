import type { ExpoConfig } from "expo/config";

jest.mock("node:fs", () => ({ readFileSync: jest.fn() }));

const buildConfig = jest.requireActual<{
  validatePartnerManifest: (input: object) => object;
  publicFirebaseAndroidConfig: (input: object, packageName: string) => object;
}>("../../partner-build-config.cjs");
const configure = jest.requireActual<(options: { config: ExpoConfig }) => ExpoConfig>("../../app.config.js");
const { expo } = jest.requireActual<{ expo: ExpoConfig }>("../../app.json");
const { readFileSync } = jest.requireMock<{ readFileSync: jest.Mock }>("node:fs");

const manifest = {
  appName: "Studio Bloom",
  packageName: "com.nexaflow.partner.testbloom",
  versionName: "1.2.3",
  versionCode: 23,
  brandColor: "#a7dd88",
  portalOrigin: "https://bloom.example.test",
  apiOrigin: "https://api.nexadly.com",
  signerSha256: "a".repeat(64),
};

const previousEnv = process.env;

beforeEach(() => {
  process.env = {
    ...previousEnv,
    APP_ENV: "production",
    NEXAFLOW_MOBILE_PREVIEW: "0",
    NEXAFLOW_PARTNER_ANDROID_MANIFEST: "/test/partner-manifest.json",
    NEXAFLOW_PARTNER_ANDROID_FIREBASE: "1",
  };
  readFileSync.mockReturnValue(JSON.stringify(manifest));
});

afterEach(() => { process.env = previousEnv; });

it("puts only public branding into the Android build and does not inherit the platform app identity", () => {
  const config = configure({ config: expo });
  expect(config).toMatchObject({
    name: manifest.appName,
    version: "1.2.3",
    platforms: ["android"],
    android: {
      package: manifest.packageName,
      versionCode: manifest.versionCode,
      googleServicesFile: "./google-services.json",
      allowBackup: false,
    },
    extra: {
      nativePushEnabled: true,
      partnerAndroid: {
        appName: "Studio Bloom",
        brandColor: "#A7DD88",
        portalOrigin: manifest.portalOrigin,
        apiOrigin: manifest.apiOrigin,
      },
    },
  });
  expect(config.extra?.partnerAndroid.signerSha256).toBeUndefined();
  expect(config.plugins).toEqual(expect.arrayContaining([
    ["expo-build-properties", expect.objectContaining({
      android: expect.objectContaining({ enableMinifyInReleaseBuilds: true, enableShrinkResourcesInReleaseBuilds: true }),
    })],
  ]));
});

it("does not inherit platform Firebase when building without a partner client config", () => {
  process.env.GOOGLE_SERVICES_JSON = "existing-platform-config.json";
  process.env.NEXAFLOW_PARTNER_ANDROID_FIREBASE = "0";
  const config = configure({ config: expo });
  expect(config.android?.googleServicesFile).toBeUndefined();
  expect(config.android?.blockedPermissions).toContain("android.permission.POST_NOTIFICATIONS");
  expect(config.extra?.nativePushEnabled).toBe(false);
});

it.each([
  { packageName: "com.nexaflow.ai.preview" },
  { appName: "Studio\nBloom" },
  { portalOrigin: "https://app.example.test/reset-password" },
  { portalOrigin: "http://app.example.test" },
  { portalOrigin: "https://12.34.56.78" },
  { versionCode: -1 },
  { private_key: "unused fixture" },
])("rejects invalid or unrecognized Android build manifest values %#", (unexpected) => {
  expect(() => buildConfig.validatePartnerManifest({ ...manifest, ...unexpected })).toThrow();
});

it("selects just the matching Firebase Android app and removes unrelated data", () => {
  const matchedClient = {
    client_info: {
      mobilesdk_app_id: "1:1234567890:android:fa12bc",
      android_client_info: { package_name: manifest.packageName },
    },
    api_key: [{ current_key: "synthetic-public-token" }],
  };
  const incoming = {
    project_info: { project_number: "1234567890", project_id: "sample-project" },
    client: [
      { client_info: { android_client_info: { package_name: "com.nexaflow.ai" } } },
      { ...matchedClient, services: { fixture: "not bundled" } },
    ],
  };
  expect(buildConfig.publicFirebaseAndroidConfig(incoming, manifest.packageName)).toEqual({
    project_info: incoming.project_info,
    client: [matchedClient],
    configuration_version: "1",
  });
  expect(() => buildConfig.publicFirebaseAndroidConfig(incoming, "com.example.other")).toThrow();
  expect(() => buildConfig.publicFirebaseAndroidConfig({ type: "service_account", private_key: "fixture" }, manifest.packageName)).toThrow();
});
