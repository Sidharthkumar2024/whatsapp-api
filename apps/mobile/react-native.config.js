const standalonePreview = process.env.APP_ENV === "preview" && process.env.NEXAFLOW_MOBILE_PREVIEW === "1";
const previewFirebasePlatforms = process.env.NEXAFLOW_ANDROID_PREVIEW_PUSH === "1"
  ? { ios: null }
  : { android: null, ios: null };

const partnerAndroid = Boolean(process.env.NEXAFLOW_PARTNER_ANDROID_MANIFEST);
const firebasePlatforms = partnerAndroid
  ? process.env.NEXAFLOW_PARTNER_ANDROID_FIREBASE === "1" ? { ios: null } : { android: null, ios: null }
  : previewFirebasePlatforms;

module.exports = standalonePreview || partnerAndroid ? {
  dependencies: {
    "@react-native-firebase/app": { platforms: firebasePlatforms },
    "@react-native-firebase/messaging": { platforms: firebasePlatforms },
  },
} : {};
