/** Build-time presentation flag; account and channel permissions stay on the API. */
export function isMetaSocialPublicEnabled(value = process.env.EXPO_PUBLIC_META_SOCIAL_PUBLIC_ENABLED) {
  return value?.trim().toLowerCase() !== "false";
}
