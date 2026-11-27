import { createHash } from "node:crypto";
import jwt from "jsonwebtoken";
import { z } from "zod";
import type { readPartnerAndroidBuildConfig } from "./partnerAndroidBuildConfig";

type Provisioner = NonNullable<ReturnType<typeof readPartnerAndroidBuildConfig>>["provisioner"];
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const FIREBASE_API = "https://firebase.googleapis.com/v1beta1";
const RESOURCE_MANAGER_API = "https://cloudresourcemanager.googleapis.com/v3";
const READ_ONLY_SCOPE = "https://www.googleapis.com/auth/cloud-platform.read-only";
const REQUIRED_APP_PERMISSIONS = ["firebase.clients.list", "firebase.clients.get", "firebase.clients.create"];
const ACCESS_CHECK_TIMEOUT_MS = 5000;
const appSchema = z.object({
  name: z.string().regex(/^projects\/[a-z0-9-]+\/androidApps\/[A-Za-z0-9:.-]+$/),
  packageName: z.string(),
  state: z.string().optional(),
});
const appListSchema = z.object({ apps: z.array(appSchema).default([]), nextPageToken: z.string().optional() });
const platformConfigSchema = z.object({
  project_info: z.object({ project_id: z.string() }),
  client: z.array(z.object({
    client_info: z.object({ android_client_info: z.object({ package_name: z.string() }) }),
  })),
});
let accessCheck: { credentialHash: string; expiresAt: number; result: Promise<boolean> } | undefined;

async function firebaseToken(
  credentials: Provisioner,
  scope = "https://www.googleapis.com/auth/firebase",
  signal = AbortSignal.timeout(12000),
): Promise<string> {
  const assertion = jwt.sign({ scope }, credentials.private_key, {
    algorithm: "RS256", issuer: credentials.client_email, audience: TOKEN_ENDPOINT, expiresIn: "5m",
  });
  const response = await fetch(TOKEN_ENDPOINT, {
    method: "POST",
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
    signal,
    redirect: "error",
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error("Android notification service setup could not authenticate.");
  }
  return z.object({ access_token: z.string().min(1) }).parse(await response.json()).access_token;
}

async function checkFirebaseAppManagementAccess(credentials: Provisioner): Promise<boolean> {
  const signal = AbortSignal.timeout(ACCESS_CHECK_TIMEOUT_MS);
  const token = await firebaseToken(credentials, READ_ONLY_SCOPE, signal);
  const project = `projects/${credentials.project_id}`;
  const headers = { Authorization: `Bearer ${token}` };
  const iamResponse = await fetch(`${RESOURCE_MANAGER_API}/${project}:testIamPermissions`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ permissions: REQUIRED_APP_PERMISSIONS }),
    signal,
    redirect: "error",
  });
  if (!iamResponse.ok) {
    await iamResponse.body?.cancel();
    return false;
  }
  const { permissions } = z.object({ permissions: z.array(z.string()).default([]) }).parse(await iamResponse.json());
  if (!REQUIRED_APP_PERMISSIONS.every(permission => permissions.includes(permission))) return false;

  const appsResponse = await fetch(`${FIREBASE_API}/${project}/androidApps?pageSize=1`, { headers, signal, redirect: "error" });
  if (!appsResponse.ok) {
    await appsResponse.body?.cancel();
    return false;
  }
  return appListSchema.safeParse(await appsResponse.json()).success;
}

export function hasPartnerAndroidFirebaseAppManagementAccess(credentials: Provisioner): Promise<boolean> {
  const credentialHash = createHash("sha256")
    .update(JSON.stringify([credentials.project_id, credentials.client_email, credentials.private_key]))
    .digest("hex");
  const now = Date.now();
  if (accessCheck?.credentialHash === credentialHash && now < accessCheck.expiresAt) return accessCheck.result;

  const result = checkFirebaseAppManagementAccess(credentials).catch(() => false);
  const check = { credentialHash, expiresAt: now + ACCESS_CHECK_TIMEOUT_MS, result };
  accessCheck = check;
  void result.then(ready => { check.expiresAt = Date.now() + (ready ? 60000 : 15000); });
  return result;
}

export async function provisionPartnerAndroidFirebase(
  credentials: Provisioner, manifest: { packageName: string; appName: string },
): Promise<string> {
  const token = await firebaseToken(credentials);
  const project = `projects/${credentials.project_id}`;
  const collection = `${project}/androidApps`;
  const operationSchema = z.object({ name: z.string().optional(), done: z.boolean().optional(), error: z.unknown(), response: appSchema.optional() });
  const headers = { Authorization: `Bearer ${token}` };
  const request = async (path: string, body?: unknown): Promise<unknown> => {
    const response = await fetch(`${FIREBASE_API}/${path}`, {
      headers: body ? { ...headers, "Content-Type": "application/json" } : headers,
      method: body ? "POST" : "GET", body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000), redirect: "error",
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`Android notification service configuration returned HTTP ${response.status}.`);
    }
    return response.json();
  };

  let app: z.infer<typeof appSchema> | undefined;
  let pageToken: string | undefined;
  do {
    const query = new URLSearchParams({ pageSize: "100" });
    if (pageToken) query.set("pageToken", pageToken);
    const page = appListSchema.parse(await request(`${collection}?${query}`));
    app = page.apps.find(candidate => candidate.packageName === manifest.packageName && candidate.state !== "DELETED");
    pageToken = page.nextPageToken;
  } while (!app && pageToken);

  if (!app) {
    let operation = operationSchema.parse(await request(collection, { packageName: manifest.packageName, displayName: manifest.appName }));
    for (let poll = 0; poll < 30 && !operation.done; poll++) {
      if (!operation.name || !/^operations\/[A-Za-z0-9:_.\/-]+$/.test(operation.name)) break;
      await new Promise(resolve => setTimeout(resolve, 2500));
      operation = operationSchema.parse(await request(operation.name));
    }
    if (!operation.done || operation.error || !operation.response) throw new Error("Android notification service did not finish app registration.");
    app = operation.response;
  }
  if (!app.name.startsWith(`${collection}/`) || app.packageName !== manifest.packageName) {
    throw new Error("Android notification service returned a different app.");
  }
  const response = z.object({ configFileContents: z.string().max(250000) }).parse(await request(`${app.name}/config`));
  const config = Buffer.from(response.configFileContents, "base64").toString("utf8");
  const parsed = platformConfigSchema.parse(JSON.parse(config));
  if (parsed.project_info.project_id !== credentials.project_id ||
      !parsed.client.some(client => client.client_info.android_client_info.package_name === manifest.packageName)) {
    throw new Error("Android notification service returned a different client configuration.");
  }
  return config;
}
