#!/usr/bin/env python3
# Public-source-only; prepared locally, not executed.
import base64,gzip,json
PAYLOAD=json.loads(gzip.decompress(base64.b64decode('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')))
#!/usr/bin/env python3
"""Guarded two-source, API-only deploy. Never run by local preparation/tests."""
import datetime
import fcntl
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import stat
import subprocess
import sys
import tempfile
import time

BASE = "76891c3cf2359679c8bb612d543284f7507f9c25"
TARGET_IP = "129.121.186.160"
ROOT_UID = 0
RELEASE = Path("/opt/nexaflow/releases") / BASE
CURRENT = Path("/opt/nexaflow/current")
ENV_FILE = Path("/etc/nexaflow/production.env")
BACKUP = Path("/root/nexaflow-migration/meta-publishing-scope-20261210")
CONFIG_DIR = Path("/root/nexaflow-migration/youtube-config-20261210")
CONFIG_RECEIPT = CONFIG_DIR / "result.json"
CONFIG_SNAPSHOT = CONFIG_DIR / "snapshot.json"
SOURCE_RECEIPTS = {
    "metaPublicPoliciesPatch": (Path("/root/nexaflow-migration/meta-policy-20261210/result.json"), "6742217bd81d3af40c5a7272bca7c8636255a2c8b70973d63d91d108e6a85ca4"),
    "metaSocialConnectPatch": (Path("/root/nexaflow-migration/meta-connect-20261210/result.json"), "58b04c323f74928ec2b987409e731d3697ec783c92cfe97ae16d976e3f834465"),
    "youTubeOAuthHandoffPatch": (Path("/root/nexaflow-migration/youtube-oauth-20261210/result.json"), "0c0febfa48ea71b7726948500b687ede2c61e747093d990eb0bd379f436a1ea4"),
}
SOURCE = "apps/api/src/services/socialMetaOAuth.service.ts"
BEFORE_SHA = "b4f3c53a9fafb209c9f912128afc0258646418b5ae0bd4995bacce7e9260b073"
AFTER_SHA = "0077f0ff3ee564ee2bf5e1f351adcbbc19be4f0032bac28dcb69212dce37c160"
LOGGER = "apps/api/src/lib/logger.ts"
LOGGER_BEFORE_SHA = "dc13243e58a36c852df6d150412a8c255cde6f4403f5c61aa7280b2ead25376f"
LOGGER_AFTER_SHA = "e499f9fc4c2407a62777363a4e4396f63174ec600fef8576a9c7fd78fbe540b1"
SOURCE_HASHES = {SOURCE: (BEFORE_SHA, AFTER_SHA), LOGGER: (LOGGER_BEFORE_SHA, LOGGER_AFTER_SHA)}
MANIFEST = ".nexaflow-reviewed-source.json"
PATCH_KEY = "metaApiFollowupPatch"
APK_PATH = "apps/web/src/lib/portalLinks.ts"
APK_SHA = "2c717ce02135cbf9c7cf11b38510c06ab171b8f4f85e2621bc173be5724b8ab7"
CONTAINERS = {service: "nexaflow-" + service + "-1" for service in ("api", "web", "worker")}
LOCAL_IMAGE = "nexaflow-api:local"
PIN_IMAGE = "nexaflow-api:before-meta-publishing-scope"


def digest(value):
    return hashlib.sha256(value).hexdigest()


def safe_file(path):
    if any(item.is_symlink() for item in (path, *path.parents)) or not path.is_file():
        raise RuntimeError("Protected regular file missing or symlink refused")
    return path


def source_path(name):
    relative = PurePosixPath(name)
    if relative.is_absolute() or ".." in relative.parts or not relative.parts:
        raise RuntimeError("Unsafe source path")
    return safe_file(RELEASE.joinpath(*relative.parts))


def file_state(path):
    info = safe_file(path).stat()
    return {"sha256": digest(path.read_bytes()), "mode": stat.S_IMODE(info.st_mode), "uid": info.st_uid, "gid": info.st_gid}


def private_file(path):
    safe_file(path)
    if path.stat().st_uid != ROOT_UID or stat.S_IMODE(path.stat().st_mode) != 0o600:
        raise RuntimeError("Private root file must have mode 600")
    return path


def atomic_write(path, value, mode=0o600, uid=None, gid=None):
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    fd, temporary = tempfile.mkstemp(prefix=".meta-scope-", dir=path.parent)
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(value); handle.flush(); os.fsync(handle.fileno())
        os.chmod(temporary, mode)
        if uid is not None:
            os.chown(temporary, uid, gid)
        os.replace(temporary, path)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def command(argv, missing=False):
    result = subprocess.run(argv, cwd=RELEASE, text=True, capture_output=True, timeout=1200 if "build" in argv else 120)
    if result.returncode:
        if missing and result.returncode == 1:
            return None
        raise RuntimeError("Bounded server command failed (exit " + str(result.returncode) + ")")
    return result.stdout.strip()


def compose(*arguments, override=None):
    argv = ["docker", "compose", "--project-name", "nexaflow", "--env-file", str(ENV_FILE), "-f", "deploy/vps/docker-compose.prod.yml"]
    return command(argv + (["-f", str(override)] if override else []) + list(arguments))


def identity(service, missing=False):
    value = command(["docker", "inspect", CONTAINERS[service], "--format", "{{.Id}} {{.Image}} {{.State.Status}} {{.State.StartedAt}}"], missing=missing)
    if value is None:
        return None
    parts = value.split()
    if len(parts) != 4 or not re.fullmatch(r"[0-9a-f]{64}", parts[0]) or not re.fullmatch(r"sha256:[0-9a-f]{64}", parts[1]):
        raise RuntimeError("Invalid container identity")
    return {"id": parts[0], "image": parts[1], "status": parts[2], "startedAt": parts[3]}


def image_id(tag, missing=False):
    value = command(["docker", "image", "inspect", tag, "--format", "{{.Id}}"], missing=missing)
    if value is not None and not re.fullmatch(r"sha256:[0-9a-f]{64}", value):
        raise RuntimeError("Invalid image identity")
    return value


def only_one_worker():
    names = command(["docker", "ps", "-a", "--filter", "label=com.docker.compose.project=nexaflow", "--filter", "label=com.docker.compose.service=worker", "--format", "{{.Names}}"])
    if names.splitlines() != [CONTAINERS["worker"]]:
        raise RuntimeError("Expected exactly one existing worker")


def validate_payload(payload):
    if payload.get("baseCommit") != BASE or len(payload.get("files", [])) != 2 or {row.get("path") for row in payload["files"]} != set(SOURCE_HASHES):
        raise RuntimeError("Unexpected two-source payload")
    for row in payload["files"]:
        if (row.get("beforeSha256"), row.get("afterSha256")) != SOURCE_HASHES[row["path"]] or digest(row["content"].encode()) != row["afterSha256"] or row["path"] in payload["dependencies"]:
            raise RuntimeError("Corrupt source payload")
    encoded = json.dumps({key: value for key, value in payload.items() if key != "payloadSha256"}, sort_keys=True, separators=(",", ":")).encode()
    if digest(encoded) != payload.get("payloadSha256"):
        raise RuntimeError("Payload identity mismatch")


def validate_sources(payload):
    if CURRENT.resolve(strict=True) != RELEASE or not RELEASE.is_dir():
        raise RuntimeError("Current release changed")
    for name, expected in payload["dependencies"].items():
        if file_state(source_path(name))["sha256"] != expected:
            raise RuntimeError("DEPENDENCY_DRIFT: " + name)
    if file_state(source_path(APK_PATH))["sha256"] != APK_SHA:
        raise RuntimeError("APK_SOURCE_DRIFT")
    states = {name: file_state(source_path(name)) for name in SOURCE_HASHES}
    if any(value["sha256"] not in SOURCE_HASHES[name] for name, value in states.items()):
        raise RuntimeError("SOURCE_DRIFT")
    raw = source_path(MANIFEST).read_bytes(); manifest = json.loads(raw)
    if not isinstance(manifest.get("files"), dict) or any(manifest["files"].get(name, {}).get("sha256") not in values for name, values in SOURCE_HASHES.items()):
        raise RuntimeError("MANIFEST_DRIFT")
    for key, (_, expected) in SOURCE_RECEIPTS.items():
        if manifest.get(key, {}).get("payloadSha256") != expected:
            raise RuntimeError("Required reviewed source metadata missing")
        for name, expected_file in payload["requiredPatchFiles"][key].items():
            if manifest[key].get("files", {}).get(name) != expected_file:
                raise RuntimeError("Prior patch metadata drift")
    return states, raw


def prerequisites(raw_manifest):
    receipts = {}
    for key, (path, expected) in SOURCE_RECEIPTS.items():
        raw = private_file(path).read_bytes(); receipt = json.loads(raw)
        if receipt.get("status") != "deployed" or receipt.get("payloadSha256") != expected:
            raise RuntimeError("Prerequisite source deployment incomplete")
        receipts[key] = {"sha256": digest(raw), "data": receipt}
    config_raw = private_file(CONFIG_RECEIPT).read_bytes(); config = json.loads(config_raw)
    snapshot_raw = private_file(CONFIG_SNAPSHOT).read_bytes(); config_snapshot = json.loads(snapshot_raw)
    if config.get("status") != "configured" or config.get("sourcePayloadSha256") != SOURCE_RECEIPTS["youTubeOAuthHandoffPatch"][1] or config.get("checks") != {"credentialsMatch": True, "commentsEnabled": True, "liveEnabled": True}:
        raise RuntimeError("Completed verified YouTube configuration receipt required")
    baseline = config_snapshot.get("baseline", {})
    if config_snapshot.get("release") != str(RELEASE) or config.get("images") != baseline.get("images") or baseline.get("manifestSha256") != digest(raw_manifest):
        raise RuntimeError("Configuration source/image baseline mismatch")
    if config["images"].get("api") != receipts["youTubeOAuthHandoffPatch"]["data"].get("images", {}).get("api") or baseline.get("web", {}).get("image") != receipts["youTubeOAuthHandoffPatch"]["data"].get("images", {}).get("web"):
        raise RuntimeError("Configuration differs from prior YouTube deployment")
    env = file_state(private_file(ENV_FILE))
    if env["sha256"] != config_snapshot.get("afterSha256"):
        raise RuntimeError("Configured environment changed")
    return {"configReceiptSha256": digest(config_raw), "configSnapshotSha256": digest(snapshot_raw), "sourceReceipts": {key: value["sha256"] for key, value in receipts.items()}, "env": env, "images": config["images"], "web": baseline["web"]}


def verify_untouched(payload, saved):
    if CURRENT.resolve(strict=True) != RELEASE or file_state(private_file(ENV_FILE)) != saved["prerequisites"]["env"]:
        raise RuntimeError("CONCURRENT_RELEASE_OR_ENV_DRIFT")
    if digest(private_file(CONFIG_RECEIPT).read_bytes()) != saved["prerequisites"]["configReceiptSha256"] or digest(private_file(CONFIG_SNAPSHOT).read_bytes()) != saved["prerequisites"]["configSnapshotSha256"]:
        raise RuntimeError("CONCURRENT_CONFIG_RECEIPT_DRIFT")
    for key, (path, _) in SOURCE_RECEIPTS.items():
        if digest(private_file(path).read_bytes()) != saved["prerequisites"]["sourceReceipts"][key]:
            raise RuntimeError("CONCURRENT_SOURCE_RECEIPT_DRIFT")
    for name, expected in payload["dependencies"].items():
        if file_state(source_path(name))["sha256"] != expected:
            raise RuntimeError("CONCURRENT_DEPENDENCY_DRIFT")
    if file_state(source_path(APK_PATH))["sha256"] != APK_SHA or identity("web") != saved["web"] or identity("worker") != saved["worker"]:
        raise RuntimeError("CONCURRENT_WEB_APK_OR_WORKER_DRIFT")
    only_one_worker()


def save_snapshot(payload, states, raw_manifest, required):
    path = BACKUP / "snapshot.json"
    if path.exists():
        saved = json.loads(private_file(path).read_bytes())
        if saved.get("release") != str(RELEASE) or saved.get("payloadSha256") != payload["payloadSha256"] or saved.get("prerequisites") != required or set(saved.get("sources", {})) != set(SOURCE_HASHES) or any(saved["sources"][name]["sha256"] != hashes[0] for name, hashes in SOURCE_HASHES.items()):
            raise RuntimeError("Existing rollback snapshot differs")
        if any(digest(private_file(BACKUP / "source" / name).read_bytes()) != hashes[0] for name, hashes in SOURCE_HASHES.items()) or digest(private_file(BACKUP / "manifest.before.json").read_bytes()) != saved["manifest"]["sha256"]:
            raise RuntimeError("Rollback snapshot damaged")
        return saved
    if any(states[name]["sha256"] != hashes[0] for name, hashes in SOURCE_HASHES.items()) or json.loads(raw_manifest).get(PATCH_KEY):
        raise RuntimeError("Already-patched source without matching snapshot")
    if any(json.loads(raw_manifest)["files"].get(name, {}).get("sha256") != hashes[0] for name, hashes in SOURCE_HASHES.items()):
        raise RuntimeError("Original manifest does not match before source")
    if any(item.name != ".deploy.lock" for item in BACKUP.iterdir()):
        raise RuntimeError("Incomplete rollback directory")
    current = {service: identity(service) for service in CONTAINERS}
    if any(value["status"] != "running" for value in current.values()) or current["api"]["image"] != required["images"]["api"] or current["worker"]["image"] != required["images"]["worker"] or current["web"] != required["web"]:
        raise RuntimeError("Running containers differ from configured baseline")
    only_one_worker()
    saved = {"release": str(RELEASE), "payloadSha256": payload["payloadSha256"], "prerequisites": required, "sources": states, "manifest": file_state(source_path(MANIFEST)), "api": current["api"], "web": current["web"], "worker": current["worker"], "createdAt": datetime.datetime.now(datetime.timezone.utc).isoformat()}
    for name in SOURCE_HASHES:
        atomic_write(BACKUP / "source" / name, source_path(name).read_bytes())
    atomic_write(BACKUP / "manifest.before.json", raw_manifest)
    atomic_write(path, (json.dumps(saved, indent=2) + "\n").encode())
    return saved


def target_manifest(payload, saved):
    manifest = json.loads(private_file(BACKUP / "manifest.before.json").read_bytes())
    for row in payload["files"]:
        manifest["files"][row["path"]] = {"sha256": row["afterSha256"], "bytes": len(row["content"].encode())}
    manifest[PATCH_KEY] = {"id": "meta-api-followup-20261210", "payloadSha256": payload["payloadSha256"], "files": {name: values[1] for name, values in SOURCE_HASHES.items()}, "appliedAt": saved["createdAt"]}
    return (json.dumps(manifest, indent=2) + "\n").encode()


def pin_original(saved):
    expected = saved["api"]["image"]
    if image_id(PIN_IMAGE, missing=True) not in (None, expected):
        raise RuntimeError("Original API pin differs")
    command(["docker", "image", "tag", expected, PIN_IMAGE])
    path = BACKUP / "rollback.override.json"
    value = (json.dumps({"services": {"api": {"image": PIN_IMAGE, "pull_policy": "never"}}}, indent=2) + "\n").encode()
    if path.exists() and private_file(path).read_bytes() != value:
        raise RuntimeError("API rollback override differs")
    atomic_write(path, value)
    return path


def wait_healthy(expected_image):
    deadline = time.monotonic() + 90
    while time.monotonic() < deadline:
        value = command(["docker", "inspect", CONTAINERS["api"], "--format", "{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}"])
        if value.startswith(("exited", "dead", "restarting")) or value.endswith(" unhealthy"):
            raise RuntimeError("API failed health check")
        if value == "running healthy" and identity("api")["image"] == expected_image:
            return
        time.sleep(2)
    raise RuntimeError("API health not confirmed")


def verify_runtime(after):
    expected = {name: values[1 if after else 0] for name, values in SOURCE_HASHES.items()}
    check = 'const fs=require("node:fs"),c=require("node:crypto");const files=' + json.dumps(expected) + ';for(const [p,h] of Object.entries(files)){if(c.createHash("sha256").update(fs.readFileSync("/app/"+p)).digest("hex")!==h)process.exit(1)}const e=process.env;if(!e.YOUTUBE_OAUTH_CLIENT_ID||!e.YOUTUBE_OAUTH_CLIENT_SECRET||e.YOUTUBE_COMMENT_REPLIES_ENABLED!=="true"||e.YOUTUBE_LIVE_CHAT_ENABLED!=="true"||e.NEXAFLOW_SCHEMA_MODE!=="external"||e.APP_MODE!=="api"||e.API_URL!=="https://api.nexadly.com")process.exit(1);Promise.all(["/api/v1/social/meta/oauth/readiness","/api/v1/social/youtube/oauth/enabled"].map(async p=>{if((await fetch("http://127.0.0.1:3001"+p,{signal:AbortSignal.timeout(5000)})).status!==401)throw Error("auth guard")})).catch(()=>process.exitCode=1)'
    command(["docker", "exec", CONTAINERS["api"], "node", "-e", check])


def rollback(payload, saved, patched_manifest, built_image, restarted, override):
    # Check every protected target before restoring any source or retagging an image.
    verify_untouched(payload, saved)
    if any(file_state(source_path(name))["sha256"] not in values for name, values in SOURCE_HASHES.items()):
        raise RuntimeError("ROLLBACK_REFUSED_CONCURRENT_SOURCE")
    if file_state(source_path(MANIFEST))["sha256"] not in (saved["manifest"]["sha256"], digest(patched_manifest)):
        raise RuntimeError("ROLLBACK_REFUSED_CONCURRENT_MANIFEST")
    current = identity("api", missing=True)
    if current != saved["api"] and not (restarted and (current is None or current["image"] == built_image)):
        raise RuntimeError("ROLLBACK_REFUSED_CONCURRENT_API")
    if image_id(LOCAL_IMAGE) not in (saved["api"]["image"], built_image) or image_id(PIN_IMAGE) != saved["api"]["image"]:
        raise RuntimeError("ROLLBACK_REFUSED_CONCURRENT_IMAGE_TAG")
    files = [(name, BACKUP / "source" / name, value) for name, value in saved["sources"].items()] + [(MANIFEST, BACKUP / "manifest.before.json", saved["manifest"])]
    for name, backup_path, state in files:
        value = private_file(backup_path).read_bytes()
        if digest(value) != state["sha256"]:
            raise RuntimeError("Rollback file damaged")
    for name, backup_path, state in files:
        atomic_write(RELEASE / name, backup_path.read_bytes(), state["mode"], state["uid"], state["gid"])
    command(["docker", "image", "tag", saved["api"]["image"], LOCAL_IMAGE])
    if restarted:
        compose("up", "-d", "--no-deps", "--no-build", "--force-recreate", "--pull", "never", "api", override=override)
        wait_healthy(saved["api"]["image"]); verify_runtime(False)
    verify_untouched(payload, saved)
    if any(file_state(source_path(name)) != value for name, value in saved["sources"].items()) or file_state(source_path(MANIFEST)) != saved["manifest"]:
        raise RuntimeError("Source/manifest rollback verification failed")
    atomic_write(BACKUP / "result.json", (json.dumps({"status": "rolled_back", "payloadSha256": payload["payloadSha256"]}) + "\n").encode())


def install(payload):
    validate_payload(payload)
    states, raw = validate_sources(payload)
    original_raw = private_file(BACKUP / "manifest.before.json").read_bytes() if (BACKUP / "snapshot.json").exists() else raw
    required = prerequisites(original_raw)
    saved = save_snapshot(payload, states, raw, required)
    patched = target_manifest(payload, saved)
    if digest(raw) not in (saved["manifest"]["sha256"], digest(patched)):
        raise RuntimeError("Manifest changed outside this patch")
    verify_untouched(payload, saved)
    receipt_path = BACKUP / "result.json"
    if receipt_path.exists():
        receipt = json.loads(private_file(receipt_path).read_bytes())
        if receipt.get("status") == "deployed" and receipt.get("payloadSha256") == payload["payloadSha256"] and receipt.get("api") == identity("api") and all(states[name]["sha256"] == values[1] for name, values in SOURCE_HASHES.items()) and raw == patched:
            wait_healthy(receipt["api"]["image"]); verify_runtime(True)
            print("ALREADY_DEPLOYED_AND_VERIFIED", flush=True); return
    if identity("api") != saved["api"] or image_id(LOCAL_IMAGE) != saved["api"]["image"]:
        raise RuntimeError("API/source baseline needs investigation before deployment")
    wait_healthy(saved["api"]["image"]); verify_runtime(False)
    override = pin_original(saved)
    latest, latest_raw = validate_sources(payload)
    verify_untouched(payload, saved)
    if latest != states or latest_raw != raw or identity("api") != saved["api"]:
        raise RuntimeError("Concurrent preflight source/container drift")
    candidate_tag = "nexaflow-api:meta-api-followup-" + payload["payloadSha256"][:16]
    candidate_receipt = BACKUP / "candidate-image.json"
    previous_candidate = image_id(candidate_tag, missing=True)
    if previous_candidate is not None:
        if not candidate_receipt.exists() or json.loads(private_file(candidate_receipt).read_bytes()) != {"payloadSha256": payload["payloadSha256"], "image": previous_candidate}:
            raise RuntimeError("Candidate image tag has no matching deployment record")
    build_override = BACKUP / "build.override.json"
    atomic_write(build_override, (json.dumps({"services": {"api": {"image": candidate_tag, "pull_policy": "never"}}}, indent=2) + "\n").encode())
    built_image = None; restarted = False
    try:
        for row in payload["files"]:
            state = states[row["path"]]
            atomic_write(RELEASE / row["path"], row["content"].encode(), state["mode"], state["uid"], state["gid"])
        meta = file_state(source_path(MANIFEST)); atomic_write(RELEASE / MANIFEST, patched, meta["mode"], meta["uid"], meta["gid"])
        print("TWO_SOURCE_PATCH_VERIFIED; BUILDING_API_ONLY", flush=True)
        compose("build", "api", override=build_override)
        built_image = image_id(candidate_tag)
        atomic_write(candidate_receipt, (json.dumps({"payloadSha256": payload["payloadSha256"], "image": built_image}, indent=2) + "\n").encode())
        verify_untouched(payload, saved)
        if any(file_state(source_path(name))["sha256"] != values[1] for name, values in SOURCE_HASHES.items()) or source_path(MANIFEST).read_bytes() != patched or identity("api") != saved["api"] or image_id(LOCAL_IMAGE) != saved["api"]["image"]:
            raise RuntimeError("Concurrent source/container drift before API restart")
        run_override = BACKUP / "deploy.override.json"
        atomic_write(run_override, (json.dumps({"services": {"api": {"image": built_image, "pull_policy": "never"}}}, indent=2) + "\n").encode())
        restarted = True
        compose("up", "-d", "--no-deps", "--no-build", "--force-recreate", "--pull", "never", "api", override=run_override)
        wait_healthy(built_image); verify_runtime(True); verify_untouched(payload, saved)
        if source_path(MANIFEST).read_bytes() != patched or any(file_state(source_path(name))["sha256"] != values[1] for name, values in SOURCE_HASHES.items()):
            raise RuntimeError("Source/manifest changed after restart")
        receipt = {"status": "deployed", "payloadSha256": payload["payloadSha256"], "api": identity("api"), "originalApi": saved["api"], "unchangedWeb": saved["web"], "unchangedWorker": saved["worker"], "configuredEnvironmentUnchanged": True, "verifiedAt": datetime.datetime.now(datetime.timezone.utc).isoformat()}
        atomic_write(receipt_path, (json.dumps(receipt, indent=2) + "\n").encode())
        print("META_PUBLISHING_SCOPE_API_DEPLOYED; ENV_WEB_APK_WORKER_UNCHANGED", flush=True)
    except BaseException:
        print("DEPLOY_FAILED; VALIDATING_PINNED_API_SOURCE_MANIFEST_ROLLBACK", file=sys.stderr, flush=True)
        rollback(payload, saved, patched, built_image, restarted, override)
        raise


def main():
    os.umask(0o077)
    if os.geteuid() != 0 or TARGET_IP not in subprocess.check_output(["hostname", "-I"], text=True).split():
        raise RuntimeError("Use the authenticated root console on the selected VPS")
    if any(item.is_symlink() for item in (BACKUP, *BACKUP.parents)):
        raise RuntimeError("Unsafe rollback directory")
    BACKUP.mkdir(parents=True, exist_ok=True, mode=0o700)
    if BACKUP.stat().st_uid != ROOT_UID:
        raise RuntimeError("Rollback directory must be root-owned")
    os.chmod(BACKUP, 0o700)
    lock_path = BACKUP / ".deploy.lock"
    if lock_path.is_symlink():
        raise RuntimeError("Unsafe deployment lock")
    with lock_path.open("a") as lock, private_file(CONFIG_DIR / ".install.lock").open("a") as config_lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB); fcntl.flock(config_lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise RuntimeError("Another source deployment or YouTube configuration install is active") from None
        install(PAYLOAD)


if __name__ == "__main__":
    try:
        main()
    except BaseException:
        print("META_PUBLISHING_SCOPE_INSTALL_FAILED; NO_SECRET_OUTPUT", file=sys.stderr, flush=True)
        raise SystemExit(1)
