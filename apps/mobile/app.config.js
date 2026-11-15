module.exports = ({ config }) => {
  const preview = process.env.NEXAFLOW_MOBILE_PREVIEW === "1";
  if (preview && process.env.APP_ENV !== "preview") {
    throw new Error("NEXAFLOW_MOBILE_PREVIEW requires APP_ENV=preview.");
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

  // A standalone preview can be installed alongside the signed customer app.
  // It can run without a Firebase project or push provisioning profile.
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
    extra: { ...config.extra, nativePushEnabled: false },
    plugins: config.plugins.filter((plugin) => plugin !== "@react-native-firebase/app"),
    android: {
      ...android,
      package: `${android.package}.preview`,
      googleServicesFile: undefined,
      permissions: android.permissions?.filter((permission) => permission !== "POST_NOTIFICATIONS"),
      blockedPermissions: [...(android.blockedPermissions || []), "android.permission.POST_NOTIFICATIONS"],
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
