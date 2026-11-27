const standalonePreview = process.env.APP_ENV === "preview" && process.env.NEXAFLOW_MOBILE_PREVIEW === "1";

module.exports = standalonePreview ? {
  dependencies: {
    "@react-native-firebase/app": { platforms: { android: null, ios: null } },
    "@react-native-firebase/messaging": { platforms: { android: null, ios: null } },
  },
} : {};
