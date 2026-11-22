/* global __dirname */
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");

const PREVIEW_ANDROID_PACKAGE = "com.nexaflow.ai.preview";
const POST_NOTIFICATIONS = "android.permission.POST_NOTIFICATIONS";

function androidPreviewGoogleServices(file) {
  if (!file) throw new Error("Android preview push requires GOOGLE_SERVICES_JSON.");
  const filename = resolve(__dirname, file);
  let googleServices;
  try {
    googleServices = JSON.parse(readFileSync(filename, "utf8"));
  } catch {
    throw new Error("GOOGLE_SERVICES_JSON must point to a readable Firebase Android client config.");
  }
  if (googleServices?.type === "service_account" || googleServices?.private_key) {
    throw new Error("Use the Firebase Android client config. Server credentials belong on the API.");
  }
  const projectId = googleServices?.project_info?.project_id;
  const projectNumber = googleServices?.project_info?.project_number;
  const clients = googleServices?.client;
  const matchingClients = Array.isArray(clients) ? clients.filter(
    (client) => client?.client_info?.android_client_info?.package_name === PREVIEW_ANDROID_PACKAGE,
  ) : [];
  const client = matchingClients[0];
  if (
    typeof projectId !== "string" || !projectId.trim() ||
    typeof projectNumber !== "string" || !/^\d+$/.test(projectNumber) ||
    matchingClients.length !== 1 ||
    typeof client.client_info?.mobilesdk_app_id !== "string" ||
    !client.client_info.mobilesdk_app_id.startsWith(`1:${projectNumber}:android:`) ||
    !Array.isArray(client.api_key) ||
    !client.api_key.some((key) => typeof key?.current_key === "string" && key.current_key.trim())
  ) {
    throw new Error(`GOOGLE_SERVICES_JSON must contain a Firebase Android client for ${PREVIEW_ANDROID_PACKAGE}.`);
  }
  return file;
}

module.exports = ({ config }) => {
  const preview = process.env.NEXAFLOW_MOBILE_PREVIEW === "1";
  const previewAndroidPushEnabled = process.env.NEXAFLOW_ANDROID_PREVIEW_PUSH === "1";
  if (preview && process.env.APP_ENV !== "preview") {
    throw new Error("NEXAFLOW_MOBILE_PREVIEW requires APP_ENV=preview.");
  }
  if (previewAndroidPushEnabled && !preview) {
    throw new Error("NEXAFLOW_ANDROID_PREVIEW_PUSH requires NEXAFLOW_MOBILE_PREVIEW=1.");
  }

  const android = {
    ...config.android,
    googleServicesFile: process.env.GOOGLE_SERVICES_JSON || config.android?.googleServicesFile,
  };
  const ios = {
    ...config.ios,
    googleServicesFile: process.env.GOOGLE_SERVICE_INFO_PLIST || config.ios?.googleServicesFile,
  };

  if (!preview) return { ...config, android, ios };

  // Expo's Android prebuild configures Google Services from this file.
  // The cross-platform Firebase plugin stays off so iOS needs no Firebase plist.
  const previewPackage = `${android.package}.preview`;
  let previewGoogleServicesFile;
  if (previewAndroidPushEnabled) {
    if (previewPackage !== PREVIEW_ANDROID_PACKAGE) {
      throw new Error(`Android preview push requires the package ${PREVIEW_ANDROID_PACKAGE}.`);
    }
    previewGoogleServicesFile = androidPreviewGoogleServices(android.googleServicesFile);
  }
  const blockedPermissions = android.blockedPermissions?.filter(
    (permission) => permission !== POST_NOTIFICATIONS && permission !== "POST_NOTIFICATIONS",
  ) ?? [];

  const entitlements = { ...ios.entitlements };
  delete entitlements["aps-environment"];
  const infoPlist = { ...ios.infoPlist };
  const backgroundModes = infoPlist.UIBackgroundModes?.filter((mode) => mode !== "remote-notification");
  if (backgroundModes?.length) infoPlist.UIBackgroundModes = backgroundModes;
  else delete infoPlist.UIBackgroundModes;

  return {
    ...config,
    name: `${config.name} Preview`,
    scheme: `${config.scheme}-preview`,
    extra: { ...config.extra, nativePushEnabled: false, previewAndroidPushEnabled },
    plugins: config.plugins.filter((plugin) => plugin !== "@react-native-firebase/app"),
    android: {
      ...android,
      package: previewPackage,
      googleServicesFile: previewGoogleServicesFile,
      permissions: previewAndroidPushEnabled
        ? [...new Set([...(android.permissions || []), "POST_NOTIFICATIONS"])]
        : android.permissions?.filter((permission) => permission !== "POST_NOTIFICATIONS" && permission !== POST_NOTIFICATIONS),
      blockedPermissions: previewAndroidPushEnabled
        ? blockedPermissions
        : [...blockedPermissions, POST_NOTIFICATIONS],
    },
    ios: {
      ...ios,
      bundleIdentifier: `${ios.bundleIdentifier}.preview`,
      googleServicesFile: undefined,
      entitlements,
      infoPlist,
    },
  };
};
