import { generateKeyPairSync } from "node:crypto";
import { tmpdir } from "node:os";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isPartnerAndroidRunnerReady } from "./partnerAndroidBuildConfig";

const privateKey = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey
  .export({ type: "pkcs8", format: "pem" }).toString();
const permissions = ["firebase.clients.list", "firebase.clients.get", "firebase.clients.create"];
const tokenUrl = "https://oauth2.googleapis.com/token";
const runnerUrl = "http://partner-android-runner:7860/ready";
let fixtureNumber = 0;
let projectId: string;

function fixture({ granted = permissions, listStatus = 200, runnerStatus = 200 } = {}) {
  const fetchFixture = vi.fn(async (url: string, options: RequestInit) => {
    if (url === runnerUrl) return new Response(null, { status: runnerStatus });
    if (url === tokenUrl) {
      const assertion = (options.body as URLSearchParams).get("assertion")!;
      const claims = JSON.parse(Buffer.from(assertion.split(".")[1]!, "base64url").toString());
      expect(claims.scope).toBe("https://www.googleapis.com/auth/cloud-platform.read-only");
      expect(claims.iss).toBe("provisioner@example.test");
      return Response.json({ access_token: "fixture-token" });
    }
    expect(new Headers(options.headers).get("Authorization")).toBe("Bearer fixture-token");
    if (url === `https://cloudresourcemanager.googleapis.com/v3/projects/${projectId}:testIamPermissions`) {
      expect(options.method).toBe("POST");
      expect(JSON.parse(String(options.body))).toEqual({ permissions });
      return Response.json({ permissions: granted });
    }
    if (url === `https://firebase.googleapis.com/v1beta1/projects/${projectId}/androidApps?pageSize=1`) {
      expect(options.method).toBeUndefined();
      return Response.json({}, { status: listStatus });
    }
    throw new Error(`Unexpected provider request: ${url}`);
  });
  vi.stubGlobal("fetch", fetchFixture);
  return fetchFixture;
}

beforeEach(() => {
  projectId = `android-fixture-${++fixtureNumber}`;
  const credentials = { project_id: projectId, private_key: privateKey };
  vi.stubEnv("PARTNER_ANDROID_BUILD_ENABLED", "true");
  vi.stubEnv("PARTNER_ANDROID_RUNNER_TOKEN", "test".repeat(8));
  vi.stubEnv("PARTNER_ANDROID_RUNNER_URL", new URL(runnerUrl).origin);
  vi.stubEnv("PARTNER_ANDROID_APK_DIR", tmpdir());
  vi.stubEnv("API_URL", "https://api.example.test");
  vi.stubEnv("PARTNER_ANDROID_FCM_PROVISIONER_JSON", JSON.stringify({ ...credentials, client_email: "provisioner@example.test" }));
  vi.stubEnv("FIREBASE_SERVICE_ACCOUNT_JSON", JSON.stringify({ ...credentials, client_email: "sender@example.test" }));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("paid partner APK readiness", () => {
  it("checks the provisioner's project permissions once for concurrent and repeated readiness requests", async () => {
    const fetchFixture = fixture();
    await expect(Promise.all([isPartnerAndroidRunnerReady(), isPartnerAndroidRunnerReady()])).resolves.toEqual([true, true]);
    await expect(isPartnerAndroidRunnerReady()).resolves.toBe(true);
    expect(fetchFixture.mock.calls.filter(([url]) => url === tokenUrl)).toHaveLength(1);
    expect(fetchFixture.mock.calls.filter(([url]) => url.startsWith("https://firebase.googleapis.com/"))).toHaveLength(1);
  });

  it("stays closed when Firebase list and config permissions omit app creation", async () => {
    const fetchFixture = fixture({ granted: permissions.slice(0, 2) });
    await expect(isPartnerAndroidRunnerReady()).resolves.toBe(false);
    expect(fetchFixture.mock.calls.map(([url]) => url)).not.toContain(expect.stringMatching(/^https:\/\/firebase\.googleapis\.com\//));
  });

  it("stays closed when Firebase app list returns 403 despite a successful IAM probe", async () => {
    fixture({ listStatus: 403 });
    await expect(isPartnerAndroidRunnerReady()).resolves.toBe(false);
  });

  it("skips Google while the native runner is unavailable", async () => {
    const fetchFixture = fixture({ runnerStatus: 503 });
    await expect(isPartnerAndroidRunnerReady()).resolves.toBe(false);
    expect(fetchFixture.mock.calls.map(([url]) => url)).toEqual([runnerUrl]);
  });

  it("refreshes a previously successful access verdict after the cache expires", async () => {
    let now = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => now);
    fixture();
    await expect(isPartnerAndroidRunnerReady()).resolves.toBe(true);
    now += 61000;
    fixture({ granted: [] });
    await expect(isPartnerAndroidRunnerReady()).resolves.toBe(false);
  });
});
