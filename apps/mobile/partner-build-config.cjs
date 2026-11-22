const { isIP } = require("node:net");

const TEXT_CONTROL = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
const FIELDS = new Set(["appName", "packageName", "versionName", "versionCode", "brandColor", "welcomeText", "portalOrigin", "apiOrigin", "signerSha256"]);

function publicText(value, name, maximum) {
  if (typeof value !== "string" || !value.trim() || value.length > maximum || TEXT_CONTROL.test(value)) {
    throw new Error(`Invalid Android build ${name}.`);
  }
  return value.trim();
}

function httpsOrigin(value, name) {
  const message = `Android build ${name} must be an HTTPS origin with a DNS hostname.`;
  if (typeof value !== "string" || value.length > 256 || !/^https:\/\/[^/?#]+\/?$/.test(value)) {
    throw new Error(message);
  }
  let url;
  try { url = new URL(value); } catch { throw new Error(message); }
  if (
    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/.test(url.hostname) ||
    isIP(url.hostname) || url.port || url.username || url.password
  ) throw new Error(message);
  return url.origin;
}

function validatePartnerManifest(input) {
  if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some((key) => !FIELDS.has(key))) {
    throw new Error("Invalid partner Android build manifest.");
  }
  const appName = publicText(input.appName, "app name", 45);
  if (
    typeof input.packageName !== "string" || input.packageName.length > 120 ||
    !/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2,}$/.test(input.packageName) ||
    input.packageName === "com.nexaflow.ai" || input.packageName.startsWith("com.nexaflow.ai.")
  ) throw new Error("Invalid Android package for a branded app.");
  if (typeof input.versionName !== "string" || !/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(input.versionName)) {
    throw new Error("Invalid Android build version name.");
  }
  if (!Number.isInteger(input.versionCode) || input.versionCode < 1 || input.versionCode > 2_100_000_000) {
    throw new Error("Invalid Android build version code.");
  }
  if (typeof input.brandColor !== "string" || !/^#[0-9a-f]{6}$/i.test(input.brandColor)) {
    throw new Error("Invalid Android build brand color.");
  }
  if (input.signerSha256 !== undefined && (typeof input.signerSha256 !== "string" || !/^[a-f0-9]{64}$/i.test(input.signerSha256))) {
    throw new Error("Invalid Android signer fingerprint.");
  }
  return {
    appName,
    packageName: input.packageName,
    versionName: input.versionName,
    versionCode: input.versionCode,
    brandColor: input.brandColor.toUpperCase(),
    ...(input.welcomeText !== undefined && { welcomeText: publicText(input.welcomeText, "welcome text", 200) }),
    portalOrigin: httpsOrigin(input.portalOrigin, "portal origin"),
    apiOrigin: httpsOrigin(input.apiOrigin, "API origin"),
    ...(input.signerSha256 !== undefined && { signerSha256: input.signerSha256.toLowerCase() }),
  };
}

function publicFirebaseAndroidConfig(config, packageName) {
  if (config?.type === "service_account" || config?.private_key || config?.private_key_id) {
    throw new Error("Use the Firebase Android client config. Server credentials belong on the API.");
  }
  const projectNumber = config?.project_info?.project_number;
  const projectId = config?.project_info?.project_id;
  const matches = Array.isArray(config?.client) ? config.client.filter(
    (client) => client?.client_info?.android_client_info?.package_name === packageName,
  ) : [];
  const id = matches[0]?.client_info?.mobilesdk_app_id;
  const key = matches[0]?.api_key?.[0]?.current_key;
  if (
    typeof projectId !== "string" || !/^[a-z][a-z0-9-]{4,48}[a-z0-9]$/.test(projectId) ||
    typeof projectNumber !== "string" || !/^\d{5,20}$/.test(projectNumber) ||
    matches.length !== 1 || typeof id !== "string" || !id.startsWith(`1:${projectNumber}:android:`) ||
    !/^[a-zA-Z0-9]+$/.test(id.split(":")[3] ?? "") || id.split(":").length !== 4 ||
    typeof key !== "string" || !/^[a-zA-Z0-9_-]{10,128}$/.test(key)
  ) throw new Error(`Firebase config must contain exactly one Android client for ${packageName}.`);

  // Include only the public push settings the Android Google Services plugin needs.
  return {
    project_info: { project_number: projectNumber, project_id: projectId },
    client: [{
      client_info: { mobilesdk_app_id: id, android_client_info: { package_name: packageName } },
      api_key: [{ current_key: key }],
    }],
    configuration_version: "1",
  };
}

module.exports = { publicFirebaseAndroidConfig, validatePartnerManifest };
