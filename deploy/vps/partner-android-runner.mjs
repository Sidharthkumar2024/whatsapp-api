import { timingSafeEqual } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, mkdtemp, realpath, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { pipeline } from "node:stream/promises";

const token = process.env.PARTNER_ANDROID_RUNNER_TOKEN?.trim();
if (!token || token.length < 32) throw new Error("Set a dedicated Android runner token.");
const runner = fileURLToPath(new URL("./partner-android-build.mjs", import.meta.url));
const root = resolve(process.env.PARTNER_ANDROID_WORK_DIR || tmpdir());
const REQUEST_LIMIT = 4 * 1024 * 1024;
const BUILD_LIMIT_MS = 37 * 60000;
const authValue = Buffer.from(`Bearer ${token}`);
const port = Number(process.env.PORT ?? 7837);
let busy = false;
let checkUntil = 0;
let checkInProgress;

function authorized(header) {
  if (typeof header !== "string") return false;
  const actual = Buffer.from(header);
  return actual.length === authValue.length && timingSafeEqual(actual, authValue);
}

function runCli(args, { input, timeout }) {
  return new Promise((resolveRun, reject) => {
    const env = { ...process.env };
    delete env.PARTNER_ANDROID_RUNNER_TOKEN;
    const child = spawn(process.execPath, [runner, ...args], {
      stdio: ["pipe", "pipe", "inherit"], env,
    });
    const timer = setTimeout(() => child.kill("SIGTERM"), timeout);
    let output = "";
    child.stdout.on("data", chunk => {
      output += chunk.toString("utf8");
      if (output.length > 65536) child.kill("SIGTERM");
    });
    child.stdin.on("error", reject);
    child.once("error", error => { clearTimeout(timer); reject(error); });
    child.once("close", code => {
      clearTimeout(timer);
      if (code === 0) resolveRun(output.trim());
      else reject(new Error("Android build tool did not complete."));
    });
    child.stdin.end(input);
  });
}

async function ready() {
  if (Date.now() < checkUntil) return true;
  if (!checkInProgress) {
    checkInProgress = runCli(["--check"], { timeout: 2600 }).then(() => {
      checkUntil = Date.now() + 30000;
      return true;
    }).catch(() => false).finally(() => { checkInProgress = undefined; });
  }
  return checkInProgress;
}

async function readBuildRequest(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > REQUEST_LIMIT) throw new Error("Request size exceeds limit.");
    chunks.push(chunk);
  }
  const payload = JSON.parse(Buffer.concat(chunks, size).toString("utf8"));
  if (!payload || !/^[A-Za-z0-9]{10,64}$/.test(payload.buildId) ||
      !payload.manifest || Array.isArray(payload.manifest) || typeof payload.manifest !== "object" ||
      typeof payload.firebaseClientConfig !== "string" || payload.firebaseClientConfig.length > 200000 ||
      (payload.iconPng !== undefined && (typeof payload.iconPng !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(payload.iconPng)))) {
    throw new Error("Invalid Android build request.");
  }
  return payload;
}

function reply(res, status) {
  res.writeHead(status, { "Cache-Control": "no-store" });
  res.end();
}

const server = createServer(async (req, res) => {
  if (!authorized(req.headers.authorization)) return reply(res, 401);
  if (req.method === "GET" && req.url === "/ready") return reply(res, await ready() ? 204 : 503);
  if (req.method !== "POST" || req.url !== "/v1/build") return reply(res, 404);
  if (busy) return reply(res, 503);
  if (!/^application\/json(?:;|$)/i.test(req.headers["content-type"] ?? "")) return reply(res, 415);
  busy = true;
  let staging;
  try {
    if (!await ready()) return reply(res, 503);
    const payload = await readBuildRequest(req);
    staging = await mkdtemp(join(root, "partner-android-"));
    const inputDir = join(staging, "input");
    const outputDir = join(staging, "output");
    await mkdir(inputDir, { mode: 0o700 });
    await mkdir(outputDir, { mode: 0o700 });
    await writeFile(join(inputDir, "google-services.json"), payload.firebaseClientConfig, { mode: 0o600 });
    if (payload.iconPng) {
      const icon = Buffer.from(payload.iconPng, "base64");
      if (!icon.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) throw new Error("Invalid PNG.");
      await writeFile(join(inputDir, "icon.png"), icon, { mode: 0o600 });
    }
    const result = JSON.parse(await runCli(["--input-dir", inputDir, "--output-dir", outputDir], {
      input: JSON.stringify(payload.manifest), timeout: BUILD_LIMIT_MS,
    }));
    const artifact = await realpath(join(outputDir, "app.apk"));
    const size = (await stat(artifact)).size;
    if (!isAbsolute(result.path) || resolve(result.path) !== artifact || size !== result.sizeBytes ||
        !/^[a-f0-9]{64}$/.test(result.sha256) || !/^[a-f0-9]{64}$/.test(result.signerSha256) ||
        result.packageName !== payload.manifest.packageName || result.versionCode !== payload.manifest.versionCode) {
      throw new Error("Unexpected artifact from the Android build tool.");
    }
    res.writeHead(200, {
      "Content-Type": "application/vnd.android.package-archive", "Content-Length": size, "Cache-Control": "no-store",
      "X-APK-SHA256": result.sha256, "X-APK-Signer-SHA256": result.signerSha256,
      "X-Android-Package": result.packageName, "X-Android-Version-Code": result.versionCode,
    });
    await pipeline(createReadStream(artifact), res);
  } catch (error) {
    console.error("Android runner failed:", error instanceof Error ? error.name : "RunnerError");
    if (!res.headersSent && !res.destroyed) reply(res, 502);
    else if (!res.destroyed) res.destroy();
  } finally {
    if (staging) await rm(staging, { recursive: true, force: true }).catch(() => {});
    busy = false;
  }
});
server.listen(port, process.env.HOST || "0.0.0.0");
