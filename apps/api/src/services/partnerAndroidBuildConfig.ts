import { isAbsolute } from "node:path";
import { constants } from "node:fs";
import { access } from "node:fs/promises";
import { z } from "zod";
import { hasPartnerAndroidFirebaseAppManagementAccess } from "./partnerAndroidFirebase.service";

const serviceAccountSchema = z.object({
  project_id: z.string().regex(/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/),
  client_email: z.string().email(),
  private_key: z.string().min(100),
});

function readFirebaseCredentials(raw: string | undefined) {
  if (!raw) return null;
  try {
    const credentials = serviceAccountSchema.parse(JSON.parse(raw));
    return { ...credentials, private_key: credentials.private_key.replace(/\\n/g, "\n") };
  } catch {
    return null;
  }
}

export function readPartnerAndroidBuildConfig(env = process.env) {
  if (env.PARTNER_ANDROID_BUILD_ENABLED !== "true") return null;
  const runnerToken = env.PARTNER_ANDROID_RUNNER_TOKEN?.trim();
  const artifactDir = env.PARTNER_ANDROID_APK_DIR?.trim();
  const provisioner = readFirebaseCredentials(env.PARTNER_ANDROID_FCM_PROVISIONER_JSON);
  const sender = readFirebaseCredentials(env.FIREBASE_SERVICE_ACCOUNT_JSON);
  if (!runnerToken || runnerToken.length < 32 || !artifactDir || !isAbsolute(artifactDir) || !provisioner ||
      !sender || provisioner.project_id !== sender.project_id) return null;
  try {
    const runner = new URL(env.PARTNER_ANDROID_RUNNER_URL ?? "");
    const api = new URL(env.API_URL ?? "");
    if (!/^https?:$/.test(runner.protocol) || api.protocol !== "https:" ||
        [runner, api].some(url => url.pathname !== "/" || url.username || url.password || url.search || url.hash)) return null;
    if (runner.protocol === "http:" && !["partner-android-runner", "localhost", "127.0.0.1"].includes(runner.hostname)) return null;
    return { runnerOrigin: runner.origin, runnerToken, artifactDir, apiOrigin: api.origin, provisioner };
  } catch {
    return null;
  }
}

export function isPartnerAndroidBuildConfigured(): boolean {
  return readPartnerAndroidBuildConfig() !== null;
}

export async function isPartnerAndroidRunnerReady(): Promise<boolean> {
  const config = readPartnerAndroidBuildConfig();
  if (!config) return false;
  try {
    await access(config.artifactDir, constants.R_OK);
    const response = await fetch(`${config.runnerOrigin}/ready`, {
      headers: { Authorization: `Bearer ${config.runnerToken}` },
      signal: AbortSignal.timeout(4000),
      redirect: "error",
    });
    await response.body?.cancel();
    return response.ok && await hasPartnerAndroidFirebaseAppManagementAccess(config.provisioner);
  } catch {
    return false;
  }
}
