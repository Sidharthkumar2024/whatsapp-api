const standalonePreview = process.env.APP_ENV === "preview" && process.env.NEXAFLOW_MOBILE_PREVIEW === "1";
const previewFirebasePlatforms = process.env.NEXAFLOW_ANDROID_PREVIEW_PUSH === "1"
  ? { ios: null }
  : { android: null, ios: null };

module.exports = standalonePreview ? {
  dependencies: {
    "@react-native-firebase/app": { platforms: previewFirebasePlatforms },
    "@react-native-firebase/messaging": { platforms: previewFirebasePlatforms },
  },
} : {};
