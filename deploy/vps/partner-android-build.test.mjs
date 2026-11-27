import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const here = dirname(fileURLToPath(import.meta.url));
const executable = "#!/bin/sh\nexit 0\n";

function fixture(run) {
  const root = mkdtempSync(join(tmpdir(), "nexa-runner-check-"));
  const sdk = join(root, "sdk");
  const java = join(root, "java");
  const signers = join(root, "signers");
  const put = (name, value = "synthetic", mode = 0o600) => {
    const target = join(sdk, name);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, value, { mode });
  };
  mkdirSync(join(java, "bin"), { recursive: true });
  writeFileSync(join(java, "bin/java"), executable, { mode: 0o700 });
  writeFileSync(join(java, "bin/keytool"), executable, { mode: 0o700 });
  mkdirSync(signers, { mode: 0o700 });
  for (const version of ["35.0.0", "36.0.0"]) {
    for (const name of ["aapt", "apksigner", "zipalign"]) put(`build-tools/${version}/${name}`, executable, 0o700);
    put(`build-tools/${version}/source.properties`);
  }
  put("platforms/android-36/android.jar");
  put("ndk/27.1.12297006/source.properties");
  put("cmake/3.22.1/source.properties");
  put("cmake/3.22.1/bin/cmake", executable, 0o700);
  put("cmake/3.22.1/bin/ninja", executable, 0o700);
  const check = () => spawnSync(process.execPath, [join(here, "partner-android-build.mjs"), "--check"], {
    cwd: resolve(here, "../.."), encoding: "utf8", timeout: 10000,
    env: { PATH: process.env.PATH, JAVA_HOME: java, ANDROID_SDK_ROOT: sdk, PARTNER_ANDROID_SIGNER_DIR: signers, PARTNER_ANDROID_SIGNER_MASTER_KEY: "1".repeat(64) },
  });
  try { run({ sdk, signers, check }); } finally { rmSync(root, { recursive: true, force: true }); }
}

test("readiness rejects a fresh SDK missing the library's Build Tools35 requirement", () => {
  fixture(({ sdk, check }) => {
    rmSync(join(sdk, "build-tools/35.0.0"), { recursive: true });
    const result = check();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Build Tools 35\.0\.0 and 36\.0\.0/);
  });
});

test("readiness rejects missing CMake before accepting an Android build", () => {
  fixture(({ sdk, check }) => {
    rmSync(join(sdk, "cmake/3.22.1/bin/cmake"));
    const result = check();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /CMake 3\.22\.1/);
  });
});

test("complete readiness creates no signing key and Docker provisions both required build tools", () => {
  fixture(({ signers, check }) => {
    const result = check();
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), { ready: true });
    assert.deepEqual(readdirSync(signers), []);
  });
  const dockerfile = readFileSync(join(here, "partner-android-runner.Dockerfile"), "utf8");
  for (const name of ["build-tools;35.0.0", "build-tools;36.0.0", "cmake;3.22.1"]) assert.ok(dockerfile.includes(`"${name}"`));
});
