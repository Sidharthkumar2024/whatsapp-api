#!/usr/bin/env node
import { spawn, execFileSync } from "node:child_process";
import { createHash, createHmac, randomBytes } from "node:crypto";
import {
  accessSync, chmodSync, closeSync, constants, copyFileSync, cpSync, createReadStream, existsSync, fstatSync,
  linkSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, realpathSync, renameSync,
  rmSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import partnerConfig from "../../apps/mobile/partner-build-config.cjs";
import { fallbackIcon, notificationIcon, vettedIcon } from "./partner-android-build-icon.mjs";

const { publicFirebaseAndroidConfig, validatePartnerManifest } = partnerConfig;
const repository = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const app = join("apps", "mobile");
const builtName = "app.apk";
const releaseAlias = "partner-release";
const modePrivate = 0o700;
const bytesLimitForApk = 250 * 1024 * 1024;
const installTimeoutMs = 5 * 60_000;
const buildTimeoutMs = 25 * 60_000;
const phaseError = (message) => new Error(message);

process.umask(0o077);

function privateDir(path, label) {
  if (typeof path !== "string" || !path) throw phaseError(`${label} is required.`);
  const stat = lstatSync(path);
  if (!stat.isDirectory() || stat.uid !== process.getuid() || stat.mode & 0o077) {
    throw phaseError(`${label} must be a real directory owned by the build user with 0700 permissions.`);
  }
  return realpathSync(path);
}

function checkedFile(path, maximum, optional = false) {
  let fd;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (error) {
    if (error.code === "ENOENT" && optional) return undefined;
    throw phaseError(`Unable to read the fixed ${basename(path)} input.`);
  }
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size < 1 || stat.size > maximum) throw phaseError(`Invalid ${basename(path)} input size.`);
    return readFileSync(fd);
  } finally {
    closeSync(fd);
  }
}

function requireExecutable(path) {
  accessSync(path, constants.X_OK);
  return path;
}

function toolchain() {
  if (!process.env.JAVA_HOME || !(process.env.ANDROID_SDK_ROOT || process.env.ANDROID_HOME)) {
    throw phaseError("Configure the isolated Android build worker with JAVA_HOME and ANDROID_SDK_ROOT.");
  }
  const javaHome = realpathSync(process.env.JAVA_HOME);
  const sdkRoot = realpathSync(process.env.ANDROID_SDK_ROOT || process.env.ANDROID_HOME);
  const releases = readdirSync(join(sdkRoot, "build-tools")).filter((name) => /^\d+\.\d+\.\d+$/.test(name));
  const version = releases.sort((a, b) => b.localeCompare(a, "en", { numeric: true })).find((release) =>
    ["aapt", "apksigner", "zipalign"].every((name) => existsSync(join(sdkRoot, "build-tools", release, name))),
  );
  if (!version || Number(version.split(".")[0]) < 35) throw phaseError("Install Android SDK Build Tools 35 or newer.");
  const tool = (name) => requireExecutable(join(sdkRoot, "build-tools", version, name));
  const java = requireExecutable(join(javaHome, "bin", "java"));
  const keytool = requireExecutable(join(javaHome, "bin", "keytool"));
  const path = [dirname(process.execPath), join(javaHome, "bin"), process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin"].join(":");
  for (const component of [
    "platforms/android-36/android.jar", "ndk/27.1.12297006/source.properties",
    "build-tools/35.0.0/source.properties", "build-tools/36.0.0/source.properties",
    "cmake/3.22.1/source.properties", "cmake/3.22.1/bin/cmake", "cmake/3.22.1/bin/ninja",
  ]) {
    if (!existsSync(join(sdkRoot, component))) throw phaseError("Install Android SDK platform 36, Build Tools 35.0.0 and 36.0.0, NDK 27.1.12297006 and CMake 3.22.1.");
  }
  requireExecutable(join(sdkRoot, "cmake/3.22.1/bin/cmake"));
  requireExecutable(join(sdkRoot, "cmake/3.22.1/bin/ninja"));
  const env = {
    PATH: path,
    LANG: "en_US.UTF-8",
    JAVA_HOME: javaHome,
    ANDROID_HOME: sdkRoot,
    ANDROID_SDK_ROOT: sdkRoot,
    ...(process.env.PARTNER_ANDROID_GRADLE_USER_HOME && { GRADLE_USER_HOME: realpathSync(process.env.PARTNER_ANDROID_GRADLE_USER_HOME) }),
    ...(process.env.PARTNER_ANDROID_NPM_CACHE && { npm_config_cache: realpathSync(process.env.PARTNER_ANDROID_NPM_CACHE) }),
  };
  return { env, java, keytool, aapt: tool("aapt"), apksigner: tool("apksigner"), zipalign: tool("zipalign") };
}

function signerConfig() {
  const directory = privateDir(process.env.PARTNER_ANDROID_SIGNER_DIR, "Signing volume");
  const key = process.env.PARTNER_ANDROID_SIGNER_MASTER_KEY;
  if (!key || !/^[a-f0-9]{64}$/i.test(key)) {
    throw phaseError("Configure the build worker with a persistent 32-byte PARTNER_ANDROID_SIGNER_MASTER_KEY (hexadecimal).");
  }
  return { directory, key: Buffer.from(key, "hex") };
}

function command(tool, args, env, label) {
  try {
    return execFileSync(tool, args, { stdio: ["ignore", "pipe", "pipe"], encoding: "utf8", timeout: 120_000, maxBuffer: 1024 * 1024, env });
  } catch {
    throw phaseError(`${label} failed.`);
  }
}

function run(tool, args, cwd, env, timeout, label) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(tool, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"], detached: true });
    let printed = 0;
    let tail = Buffer.alloc(0);
    const log = (bytes) => {
      // Keep successful results on stdout machine-readable and bound diagnostics.
      if (printed < 32 * 1024) process.stderr.write(bytes.subarray(0, 32 * 1024 - printed));
      printed += bytes.length;
    };
    child.stdout.on("data", log);
    child.stderr.on("data", (bytes) => {
      log(bytes);
      tail = Buffer.concat([tail, bytes]).subarray(-16 * 1024);
    });
    function terminate(killSignal) {
      if (!child.pid) return;
      try { process.kill(-child.pid, killSignal); } catch {}
    }
    let expired = false;
    let interrupted = false;
    let killTimer;
    const stop = () => {
      terminate("SIGTERM");
      killTimer ??= setTimeout(() => terminate("SIGKILL"), 5_000);
    };
    const signal = () => {
      interrupted = true;
      stop();
    };
    const timeoutTimer = setTimeout(() => {
      expired = true;
      stop();
    }, timeout);
    process.once("SIGTERM", signal);
    process.once("SIGINT", signal);
    function cleanup() {
      clearTimeout(timeoutTimer);
      clearTimeout(killTimer);
      process.removeListener("SIGTERM", signal);
      process.removeListener("SIGINT", signal);
    }
    child.once("error", () => {
      cleanup();
      reject(phaseError(`${label} could not start.`));
    });
    child.once("close", (code) => {
      cleanup();
      if (code === 0 && !expired && !interrupted) resolveRun();
      else {
        if (tail.length) process.stderr.write(tail);
        reject(phaseError(`${label} ${expired ? "timed out" : "failed"}.`));
      }
    });
  });
}

function loadSigner(manifest, build, tools, signer) {
  const identity = createHash("sha256").update(manifest.packageName).digest("hex");
  const keyDirectory = join(signer.directory, identity);
  const store = join(keyDirectory, "key.p12");
  const password = createHmac("sha256", signer.key).update("nexaflow-partner-android-pkcs12-v1\0" + manifest.packageName).digest("hex");
  const keyEnvironment = { ...tools.env, PARTNER_ANDROID_KEY_PASSWORD: password };

  if (!existsSync(keyDirectory)) {
    if (manifest.signerSha256) throw phaseError("The original Android signing key is missing. Restore the signing backup before rebuilding.");
    const next = mkdtempSync(join(signer.directory, "new-key-"));
    try {
      const pending = join(next, "key.p12");
      command(tools.keytool, [
        "-genkeypair", "-noprompt", "-alias", releaseAlias, "-keyalg", "RSA", "-keysize", "3072", "-validity", "12000",
        "-storetype", "PKCS12", "-dname", "CN=Android App Release", "-keystore", pending,
        "-storepass:env", "PARTNER_ANDROID_KEY_PASSWORD", "-keypass:env", "PARTNER_ANDROID_KEY_PASSWORD",
      ], keyEnvironment, "Android key provisioning");
      chmodSync(pending, 0o600);
      try { renameSync(next, keyDirectory); } catch (error) {
        if (!["EEXIST", "ENOTEMPTY"].includes(error.code)) throw error;
      }
    } finally {
      rmSync(next, { force: true, recursive: true });
    }
  }
  privateDir(keyDirectory, "App signing key directory");
  const keyStat = lstatSync(store);
  if (!keyStat.isFile() || keyStat.mode & 0o077 || keyStat.uid !== process.getuid()) throw phaseError("App signing key storage is invalid.");
  const certificate = join(build, "signer-certificate.der");
  command(tools.keytool, [
    "-exportcert", "-alias", releaseAlias, "-keystore", store, "-file", certificate, "-storepass:env", "PARTNER_ANDROID_KEY_PASSWORD",
  ], keyEnvironment, "Android signer certificate extraction");
  const fingerprint = createHash("sha256").update(readFileSync(certificate)).digest("hex");
  if (manifest.signerSha256 && fingerprint !== manifest.signerSha256) throw phaseError("The Android signing certificate does not match the previous release.");
  return { store, keyEnvironment, fingerprint };
}

function stageSource(work, manifest, icon, firebase) {
  const files = [
    "package.json", "package-lock.json", "packages/shared/src/nextedlyOrigins.ts",
    ...["app", "src", "assets", "package.json", "app.json", "app.config.js", "partner-build-config.cjs",
      "metro.config.js", "react-native.config.js", "babel.config.js", "tsconfig.json"].map((name) => join(app, name)),
  ];
  for (const relative of files) {
    const destination = join(work, relative);
    mkdirSync(dirname(destination), { recursive: true, mode: modePrivate });
    cpSync(join(repository, relative), destination, { recursive: true, filter: (source) => !lstatSync(source).isSymbolicLink() });
  }
  const mobile = join(work, app);
  for (const name of ["icon.png", "adaptive-icon.png", "splash-icon.png", "favicon.png"]) {
    writeFileSync(join(mobile, "assets", name), icon, { mode: 0o600 });
  }
  const path = join(mobile, "partner-manifest.json");
  writeFileSync(path, JSON.stringify(manifest), { mode: 0o600, flag: "wx" });
  if (firebase) writeFileSync(join(mobile, "google-services.json"), JSON.stringify(firebase), { mode: 0o600, flag: "wx" });
  return path;
}

function configureNotifications(android, manifest) {
  const main = join(android, "app", "src", "main");
  const folder = join(main, "res", "drawable-xxxhdpi");
  mkdirSync(folder, { recursive: true, mode: modePrivate });
  writeFileSync(join(folder, "partner_notification_icon.png"), notificationIcon(manifest.appName), { mode: 0o600, flag: "wx" });
  const path = join(main, "AndroidManifest.xml");
  const xml = readFileSync(path, "utf8");
  const iconKey = "com.google.firebase.messaging.default_notification_icon";
  const channelKey = "com.google.firebase.messaging.default_notification_channel_id";
  if (xml.includes(iconKey) || xml.includes(channelKey) || !xml.includes("</application>")) {
    throw phaseError("Unable to configure branded Android push metadata.");
  }
  const channel = "partner_messages";
  const metadata = [
    `<meta-data android:name="${iconKey}" android:resource="@drawable/partner_notification_icon" />`,
    `<meta-data android:name="${channelKey}" android:value="${channel}" tools:replace="android:value" />`,
  ];
  writeFileSync(path, xml.replace("</application>", `  ${metadata.join("\n    ")}\n  </application>`));
  const mainApp = join(main, "java", ...manifest.packageName.split("."), "MainApplication.kt");
  const kotlin = readFileSync(mainApp, "utf8");
  const anchor = "    super.onCreate()";
  if (!kotlin.includes(anchor)) throw phaseError("Unable to configure the branded Android notification channel.");
  writeFileSync(mainApp, kotlin.replace(anchor, `${anchor}
    if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
      val manager = getSystemService(android.app.NotificationManager::class.java)
      manager?.createNotificationChannel(android.app.NotificationChannel(
        "${channel}",
        getString(R.string.app_name),
        android.app.NotificationManager.IMPORTANCE_DEFAULT
      ))
    }`));
}

async function validateArtifact(path, manifest, tools, expectedSigner, usesPush = false) {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.size < 64 * 1024 || stat.size > bytesLimitForApk) throw phaseError("The Android build output has an invalid size.");
  const badging = command(tools.aapt, ["dump", "badging", path], tools.env, "Android package inspection");
  const [firstLine] = badging.split("\n");
  const identity = /^package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'/.exec(firstLine);
  if (
    !identity || identity[1] !== manifest.packageName || Number(identity[2]) !== manifest.versionCode ||
    identity[3] !== manifest.versionName || /^application-debuggable\b/m.test(badging)
  ) throw phaseError("Android package, version, or release mode does not match the build request.");
  if (usesPush) {
    const xml = command(tools.aapt, ["dump", "xmltree", path, "AndroidManifest.xml"], tools.env, "Android push setup inspection");
    if (
      !xml.includes("com.google.firebase.messaging.default_notification_icon") ||
      !xml.includes("com.google.firebase.messaging.default_notification_channel_id") ||
      !xml.includes("android.permission.POST_NOTIFICATIONS")
    ) {
      throw phaseError("Firebase was requested but Android push metadata is missing from the APK.");
    }
  }
  const certs = command(tools.apksigner, ["verify", "--verbose", "--print-certs", path], tools.env, "APK signature verification");
  const trust = [...certs.matchAll(/^Signer #\d+ certificate SHA-256 digest: ([a-f0-9]{64})$/gim)];
  if (
    trust.length !== 1 || trust[0][1].toLowerCase() !== expectedSigner ||
    !/^Verified using v[23] scheme[^\r\n]*: true$/m.test(certs)
  ) throw phaseError("The APK is not signed with its expected Android release certificate.");
  const hash = createHash("sha256");
  for await (const buffer of createReadStream(path)) hash.update(buffer);
  return {
    path, sha256: hash.digest("hex"), sizeBytes: stat.size, packageName: identity[1],
    versionCode: Number(identity[2]), versionName: identity[3], signerSha256: expectedSigner,
  };
}

async function manifestFromStdin() {
  const parts = [];
  let size = 0;
  for await (const bytes of process.stdin) {
    size += bytes.length;
    if (size > 8192) throw phaseError("Android build manifest is too large.");
    parts.push(bytes);
  }
  return validatePartnerManifest(JSON.parse(Buffer.concat(parts).toString("utf8")));
}

async function buildRelease(manifest, input, output, tools, signer) {
  if (input === output) throw phaseError("Use separate private directories for Android build inputs and outputs.");
  if (existsSync(join(output, builtName))) throw phaseError("An artifact already exists. Use a new build attempt directory.");
  const localIcon = checkedFile(join(input, "icon.png"), 4 * 1024 * 1024, true);
  const icon = localIcon ? vettedIcon(localIcon) : fallbackIcon(manifest.appName, manifest.brandColor);
  const googleServices = checkedFile(join(input, "google-services.json"), 384 * 1024, true);
  const firebase = googleServices && publicFirebaseAndroidConfig(JSON.parse(googleServices.toString("utf8")), manifest.packageName);
  const work = mkdtempSync(join(tmpdir(), "nexa-partner-android-"));
  try {
    const mobile = join(work, app);
    const home = join(work, "home");
    mkdirSync(home, { mode: modePrivate });
    const env = {
      ...tools.env,
      HOME: home,
      APP_ENV: "production",
      CI: "1",
      NODE_ENV: "production",
      EXPO_NO_DOTENV: "1",
      EXPO_NO_TELEMETRY: "1",
      EXPO_SKIP_TELEMETRY: "1",
      NEXAFLOW_PARTNER_ANDROID_MANIFEST: stageSource(work, manifest, icon, firebase),
      NEXAFLOW_PARTNER_ANDROID_FIREBASE: firebase ? "1" : "0",
      EXPO_PUBLIC_API_URL: manifest.apiOrigin,
    };
    await run("npm", ["ci", "--workspace", "@nexaflow/mobile", "--include-workspace-root=false", "--include=dev", "--legacy-peer-deps", "--ignore-scripts", "--no-audit", "--no-fund"], work, env, installTimeoutMs, "Locked mobile dependency installation");
    await run(process.execPath, [join(work, "node_modules", "expo", "bin", "cli"), "prebuild", "--platform", "android", "--no-install"], mobile, env, installTimeoutMs, "Expo Android prebuild");
    const android = join(mobile, "android");
    if (firebase) configureNotifications(android, manifest);
    const gradle = join(android, "app", "build.gradle");
    // Keep the release signer out of Gradle and shared dependency caches.
    const generated = readFileSync(gradle, "utf8");
    writeFileSync(gradle, generated + "\nandroid.buildTypes.release.signingConfig = null\n", { mode: 0o600 });
    await run(join(android, "gradlew"), [
      "--no-daemon", "--build-cache", "--max-workers=2", "-Dorg.gradle.jvmargs=-Xmx3072m -XX:MaxMetaspaceSize=512m",
      "-PreactNativeArchitectures=arm64-v8a,x86_64", ":app:assembleRelease",
    ], android, env, buildTimeoutMs, "Isolated Android release build");
    const signing = loadSigner(manifest, work, { ...tools, env }, signer);
    const unsigned = join(android, "app", "build", "outputs", "apk", "release", "app-release-unsigned.apk");
    const aligned = join(work, "app-aligned.apk");
    const signed = join(work, "app-signed.apk");
    command(tools.zipalign, ["-P", "16", "-f", "4", unsigned, aligned], env, "APK alignment");
    command(tools.apksigner, [
      "sign", "--ks", signing.store, "--ks-key-alias", releaseAlias, "--ks-pass", "env:PARTNER_ANDROID_KEY_PASSWORD",
      "--out", signed, aligned,
    ], signing.keyEnvironment, "Android release signing");
    command(tools.zipalign, ["-c", "-P", "16", "4", signed], env, "APK alignment verification");
    const result = await validateArtifact(signed, manifest, { ...tools, env }, signing.fingerprint, Boolean(firebase));

    const path = join(output, builtName);
    const temporary = join(output, `.apk-${randomBytes(12).toString("hex")}`);
    try {
      copyFileSync(signed, temporary, constants.COPYFILE_EXCL);
      chmodSync(temporary, 0o600);
      linkSync(temporary, path);
    } finally {
      rmSync(temporary, { force: true });
    }
    return { ...result, path };
  } finally {
    rmSync(work, { force: true, recursive: true });
  }
}

try {
  const { values } = parseArgs({ options: {
    check: { type: "boolean" }, verify: { type: "boolean" },
    "input-dir": { type: "string" }, "output-dir": { type: "string" },
  } });
  const tools = toolchain();
  if (values.check) {
    signerConfig();
    command(tools.java, ["-version"], tools.env, "Java readiness check");
    command("npm", ["--version"], tools.env, "npm readiness check");
    accessSync(join(repository, app, "app.config.js"), constants.R_OK);
    console.log(JSON.stringify({ ready: true }));
  } else {
    const manifest = await manifestFromStdin();
    const input = privateDir(values["input-dir"], "Build input");
    if (values.verify) {
      if (!manifest.signerSha256) throw phaseError("Verification requires the expected Android signing certificate fingerprint.");
      console.log(JSON.stringify(await validateArtifact(join(input, builtName), manifest, tools, manifest.signerSha256)));
    } else {
      const output = privateDir(values["output-dir"], "Build output");
      console.log(JSON.stringify(await buildRelease(manifest, input, output, tools, signerConfig())));
    }
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : "Partner Android build failed.");
  process.exitCode = 1;
}
