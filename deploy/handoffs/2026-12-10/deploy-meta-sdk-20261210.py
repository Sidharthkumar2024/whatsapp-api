#!/usr/bin/env python3
# Public-source-only; prepared locally, not executed.
import base64,gzip,json
PAYLOAD=json.loads(gzip.decompress(base64.b64decode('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')))
#!/usr/bin/env python3
"""Guarded single-source, web-only deploy. Never run by local preparation/tests."""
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
BACKUP = Path("/root/nexaflow-migration/meta-sdk-readiness-20261210")
CONFIG_DIR = Path("/root/nexaflow-migration/youtube-config-20261210")
CONFIG_RECEIPT = CONFIG_DIR / "result.json"
CONFIG_SNAPSHOT = CONFIG_DIR / "snapshot.json"
SOURCE_RECEIPTS = {
    "metaPublicPoliciesPatch": (Path("/root/nexaflow-migration/meta-policy-20261210/result.json"), "6742217bd81d3af40c5a7272bca7c8636255a2c8b70973d63d91d108e6a85ca4"),
    "metaSocialConnectPatch": (Path("/root/nexaflow-migration/meta-connect-20261210/result.json"), "58b04c323f74928ec2b987409e731d3697ec783c92cfe97ae16d976e3f834465"),
    "youTubeOAuthHandoffPatch": (Path("/root/nexaflow-migration/youtube-oauth-20261210/result.json"), "0c0febfa48ea71b7726948500b687ede2c61e747093d990eb0bd379f436a1ea4"),
    "metaApiFollowupPatch": (Path("/root/nexaflow-migration/meta-publishing-scope-20261210/result.json"), 'f28c3df46ed0c8d878c088cb69805a3cacfa9a40cb06654b68b9839d4b2fbc10'),
    "homeMetaLearnPatch": (Path("/root/nexaflow-migration/home-meta-learn-20261210/result.json"), '5c051def0bc1be01c8b992124dd2d56751e2fa669a4e28b2e8745cde21f60e3a'),
}
SOURCE_HASHES = {'apps/web/src/lib/metaEmbeddedSignup.ts': ('c15cc392b7716add1a98a483092596315af194bd010acf67ee5a420439a80150', 'f1834328419786cf6d2fd544fcfcbe827a18be304bccf669411e7de43a616fb4')}
MANIFEST = ".nexaflow-reviewed-source.json"
PATCH_KEY = "metaSdkReadinessPatch"
APK_PATH = "apps/web/src/lib/portalLinks.ts"
APK_SHA = "2c717ce02135cbf9c7cf11b38510c06ab171b8f4f85e2621bc173be5724b8ab7"
CONTAINERS = {service: "nexaflow-" + service + "-1" for service in ("api", "web", "worker")}
LOCAL_IMAGE = "nexaflow-web:local"
PIN_IMAGE = "nexaflow-web:before-meta-sdk-readiness"
PROOF_PAYLOAD_LABEL = "com.nexaflow.web.payload-sha256"
PROOF_SOURCE_LABEL = "com.nexaflow.web.selected-sources"


def digest(value):
    return hashlib.sha256(value).hexdigest()


def safe_file(path, allow_missing=False):
    if any(item.is_symlink() for item in (path, *path.parents)) or (path.exists() and not path.is_file()) or (not allow_missing and not path.is_file()):
        raise RuntimeError("Protected regular file missing or symlink refused")
    return path


def source_path(name, allow_missing=False):
    relative = PurePosixPath(name)
    if relative.is_absolute() or ".." in relative.parts or not relative.parts:
        raise RuntimeError("Unsafe source path")
    return safe_file(RELEASE.joinpath(*relative.parts), allow_missing=allow_missing)


def file_state(path, allow_missing=False):
    safe_file(path, allow_missing=allow_missing)
    if not path.exists():
        return {"sha256": None, "mode": None, "uid": None, "gid": None}
    info = path.stat()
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
    if payload.get("baseCommit") != BASE or len(payload.get("files", [])) != 1 or {row.get("path") for row in payload["files"]} != set(SOURCE_HASHES):
        raise RuntimeError("Unexpected single-source web payload")
    for row in payload["files"]:
        if not row["path"].startswith("apps/web/") or not row["path"].endswith((".ts", ".tsx")):
            raise RuntimeError("Unexpected non-web source")
        if (row.get("beforeSha256"), row.get("afterSha256")) != SOURCE_HASHES[row["path"]] or digest(row["content"].encode()) != row["afterSha256"] or row["path"] in payload["dependencies"]:
            raise RuntimeError("Corrupt source payload")
    encoded = json.dumps({key: value for key, value in payload.items() if key != "payloadSha256"}, sort_keys=True, separators=(",", ":")).encode()
    if digest(encoded) != payload.get("payloadSha256"):
        raise RuntimeError("Payload identity mismatch")


def validate_sources(payload):
    if CURRENT.resolve(strict=True) != RELEASE or not RELEASE.is_dir():
        raise RuntimeError("Current release changed")
    for name, expected in payload["dependencies"].items():
        if file_state(source_path(name, allow_missing=True), allow_missing=True)["sha256"] != expected:
            raise RuntimeError("DEPENDENCY_DRIFT: " + name)
    if file_state(source_path(APK_PATH))["sha256"] != APK_SHA:
        raise RuntimeError("APK_SOURCE_DRIFT")
    states = {name: file_state(source_path(name, allow_missing=True), allow_missing=True) for name in SOURCE_HASHES}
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
        raise RuntimeError("Completed YouTube configuration receipt required")
    baseline = config_snapshot.get("baseline", {})
    api_followup = receipts["metaApiFollowupPatch"]["data"]
    web_followup = receipts["homeMetaLearnPatch"]["data"]
    if config_snapshot.get("release") != str(RELEASE) or config.get("images") != baseline.get("images") or api_followup.get("configuredEnvironmentUnchanged") is not True or web_followup.get("configuredEnvironmentUnchanged") is not True:
        raise RuntimeError("Configuration/source baseline mismatch")
    if api_followup.get("originalApi", {}).get("image") != config["images"].get("api") or api_followup.get("unchangedWorker", {}).get("image") != config["images"].get("worker") or api_followup.get("unchangedWeb") != baseline.get("web"):
        raise RuntimeError("API follow-up differs from configured baseline")
    if web_followup.get("unchangedApi") != api_followup.get("api") or web_followup.get("unchangedWorker") != api_followup.get("unchangedWorker") or web_followup.get("originalWeb") != api_followup.get("unchangedWeb"):
        raise RuntimeError("Completed web/API receipt chain differs")
    env = file_state(private_file(ENV_FILE))
    if env["sha256"] != config_snapshot.get("afterSha256"):
        raise RuntimeError("Configured environment changed")
    return {"configReceiptSha256": digest(config_raw), "configSnapshotSha256": digest(snapshot_raw), "sourceReceipts": {key: value["sha256"] for key, value in receipts.items()}, "env": env, "api": web_followup["unchangedApi"], "worker": web_followup["unchangedWorker"], "web": web_followup["web"], "localWebImage": image_id(LOCAL_IMAGE, missing=True)}


def verify_untouched(payload, saved):
    if CURRENT.resolve(strict=True) != RELEASE or file_state(private_file(ENV_FILE)) != saved["prerequisites"]["env"]:
        raise RuntimeError("CONCURRENT_RELEASE_OR_ENV_DRIFT")
    if digest(private_file(CONFIG_RECEIPT).read_bytes()) != saved["prerequisites"]["configReceiptSha256"] or digest(private_file(CONFIG_SNAPSHOT).read_bytes()) != saved["prerequisites"]["configSnapshotSha256"]:
        raise RuntimeError("CONCURRENT_CONFIG_RECEIPT_DRIFT")
    for key, (path, _) in SOURCE_RECEIPTS.items():
        if digest(private_file(path).read_bytes()) != saved["prerequisites"]["sourceReceipts"][key]:
            raise RuntimeError("CONCURRENT_SOURCE_RECEIPT_DRIFT")
    for name, expected in payload["dependencies"].items():
        if file_state(source_path(name, allow_missing=True), allow_missing=True)["sha256"] != expected:
            raise RuntimeError("CONCURRENT_DEPENDENCY_DRIFT")
    if file_state(source_path(APK_PATH))["sha256"] != APK_SHA or identity("api") != saved["api"] or identity("worker") != saved["worker"]:
        raise RuntimeError("CONCURRENT_API_APK_OR_WORKER_DRIFT")
    if image_id(LOCAL_IMAGE, missing=True) != saved["prerequisites"]["localWebImage"]:
        raise RuntimeError("CONCURRENT_LOCAL_IMAGE_TAG_DRIFT")
    only_one_worker()


def save_snapshot(payload, states, raw_manifest, required):
    path = BACKUP / "snapshot.json"
    if path.exists():
        saved = json.loads(private_file(path).read_bytes())
        if saved.get("release") != str(RELEASE) or saved.get("payloadSha256") != payload["payloadSha256"] or saved.get("prerequisites") != required or set(saved.get("sources", {})) != set(SOURCE_HASHES) or any(saved["sources"][name]["sha256"] != hashes[0] for name, hashes in SOURCE_HASHES.items()):
            raise RuntimeError("Existing rollback snapshot differs")
        if any(hashes[0] is not None and digest(private_file(BACKUP / "source" / name).read_bytes()) != hashes[0] for name, hashes in SOURCE_HASHES.items()) or digest(private_file(BACKUP / "manifest.before.json").read_bytes()) != saved["manifest"]["sha256"]:
            raise RuntimeError("Rollback snapshot damaged")
        return saved
    if any(states[name]["sha256"] != hashes[0] for name, hashes in SOURCE_HASHES.items()) or json.loads(raw_manifest).get(PATCH_KEY):
        raise RuntimeError("Already-patched source without matching snapshot")
    if any(json.loads(raw_manifest)["files"].get(name, {}).get("sha256") != hashes[0] for name, hashes in SOURCE_HASHES.items()):
        raise RuntimeError("Original manifest does not match before source")
    if any(item.name != ".deploy.lock" for item in BACKUP.iterdir()):
        raise RuntimeError("Incomplete rollback directory")
    current = {service: identity(service) for service in CONTAINERS}
    if any(value["status"] != "running" for value in current.values()) or any(current[service] != required[service] for service in CONTAINERS):
        raise RuntimeError("Running containers differ from completed API/configuration baseline")
    only_one_worker()
    saved = {"release": str(RELEASE), "payloadSha256": payload["payloadSha256"], "prerequisites": required, "sources": states, "manifest": file_state(source_path(MANIFEST)), "api": current["api"], "web": current["web"], "worker": current["worker"], "createdAt": datetime.datetime.now(datetime.timezone.utc).isoformat()}
    for name, hashes in SOURCE_HASHES.items():
        if hashes[0] is not None:
            atomic_write(BACKUP / "source" / name, source_path(name).read_bytes())
    atomic_write(BACKUP / "manifest.before.json", raw_manifest)
    atomic_write(path, (json.dumps(saved, indent=2) + "\n").encode())
    return saved


def target_manifest(payload, saved):
    manifest = json.loads(private_file(BACKUP / "manifest.before.json").read_bytes())
    for row in payload["files"]:
        manifest["files"][row["path"]] = {"sha256": row["afterSha256"], "bytes": len(row["content"].encode())}
    manifest[PATCH_KEY] = {"id": "meta-sdk-readiness-20261210", "payloadSha256": payload["payloadSha256"], "files": {name: values[1] for name, values in SOURCE_HASHES.items()}, "appliedAt": saved["createdAt"]}
    return (json.dumps(manifest, indent=2) + "\n").encode()


def pin_original(saved):
    expected = saved["web"]["image"]
    if image_id(PIN_IMAGE, missing=True) not in (None, expected):
        raise RuntimeError("Original web pin differs")
    command(["docker", "image", "tag", expected, PIN_IMAGE])
    path = BACKUP / "rollback.override.json"
    value = (json.dumps({"services": {"web": {"image": PIN_IMAGE, "pull_policy": "never"}}}, indent=2) + "\n").encode()
    if path.exists() and private_file(path).read_bytes() != value:
        raise RuntimeError("Web rollback override differs")
    atomic_write(path, value)
    return path


def wait_healthy(expected_image):
    deadline = time.monotonic() + 90
    while time.monotonic() < deadline:
        value = command(["docker", "inspect", CONTAINERS["web"], "--format", "{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}"])
        if value.startswith(("exited", "dead", "restarting")) or value.endswith(" unhealthy"):
            raise RuntimeError("Web failed health check")
        if value == "running healthy" and identity("web")["image"] == expected_image:
            return
        time.sleep(2)
    raise RuntimeError("Web health not confirmed")


def proof_labels(payload):
    return {PROOF_PAYLOAD_LABEL: payload["payloadSha256"], PROOF_SOURCE_LABEL: json.dumps({row["path"]: row["afterSha256"] for row in payload["files"]}, sort_keys=True, separators=(",", ":"))}


def verify_image_proof(image, payload):
    labels = json.loads(command(["docker", "image", "inspect", image, "--format", "{{json .Config.Labels}}"] ))
    if not isinstance(labels, dict) or any(labels.get(key) != value for key, value in proof_labels(payload).items()):
        raise RuntimeError("Built selected-source proof mismatch")


def verify_runtime(after, payload=None):
    for route in ("/privacy-policy", "/terms-and-conditions", "/refund-cancellation", "/data-deletion"):
        html = command(["docker", "exec", CONTAINERS["web"], "wget", "-qO-", "http://127.0.0.1:3000" + route])
        if "D-13 KHNO.62/10/1" not in html or "hello@nexadly.com" not in html:
            raise RuntimeError("Existing public policy missing")
    html = command(["docker", "exec", CONTAINERS["web"], "wget", "-qO-", "http://127.0.0.1:3000/docs"])
    if "channel-workflows" not in html or "/api/public/v1" not in html:
        raise RuntimeError("Developer documentation missing")
    if after:
        if any(marker not in html for marker in ("meta-connections", "youtube-authorization", "External Testing")):
            raise RuntimeError("Updated developer documentation missing")
        guide = command(["docker", "exec", CONTAINERS["web"], "wget", "-qO-", "http://127.0.0.1:3000/learn/guide/meta-whatsapp-connect"])
        if "Connect WhatsApp Business from Home" not in guide or "shared credit line" not in guide or "registration" not in guide:
            raise RuntimeError("New Home connection Learn guide missing")
        verify_image_proof(identity("web")["image"], payload)


def rollback(payload, saved, patched_manifest, built_image, restarted, override):
    # Check every protected target before restoring any source or retagging an image.
    verify_untouched(payload, saved)
    if any(file_state(source_path(name, allow_missing=True), allow_missing=True)["sha256"] not in values for name, values in SOURCE_HASHES.items()):
        raise RuntimeError("ROLLBACK_REFUSED_CONCURRENT_SOURCE")
    if file_state(source_path(MANIFEST))["sha256"] not in (saved["manifest"]["sha256"], digest(patched_manifest)):
        raise RuntimeError("ROLLBACK_REFUSED_CONCURRENT_MANIFEST")
    current = identity("web", missing=True)
    stopped_original = current is not None and all(current[key] == saved["web"][key] for key in ("id", "image", "startedAt"))
    if current != saved["web"] and not (restarted and (current is None or current["image"] == built_image or stopped_original)):
        raise RuntimeError("ROLLBACK_REFUSED_CONCURRENT_WEB")
    if image_id(LOCAL_IMAGE, missing=True) != saved["prerequisites"]["localWebImage"] or image_id(PIN_IMAGE) != saved["web"]["image"]:
        raise RuntimeError("ROLLBACK_REFUSED_CONCURRENT_IMAGE_TAG")
    files = [(name, BACKUP / "source" / name, value) for name, value in saved["sources"].items()] + [(MANIFEST, BACKUP / "manifest.before.json", saved["manifest"])]
    for name, backup_path, state in files:
        if state["sha256"] is None:
            continue
        value = private_file(backup_path).read_bytes()
        if digest(value) != state["sha256"]:
            raise RuntimeError("Rollback file damaged")
    for name, backup_path, state in files:
        if state["sha256"] is None:
            path = source_path(name, allow_missing=True)
            if path.exists(): path.unlink()
        else:
            atomic_write(RELEASE / name, backup_path.read_bytes(), state["mode"], state["uid"], state["gid"])
    if restarted:
        compose("up", "-d", "--no-deps", "--no-build", "--force-recreate", "--pull", "never", "web", override=override)
        wait_healthy(saved["web"]["image"]); verify_runtime(False)
    verify_untouched(payload, saved)
    if any(file_state(source_path(name, allow_missing=True), allow_missing=True) != value for name, value in saved["sources"].items()) or file_state(source_path(MANIFEST)) != saved["manifest"]:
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
        if receipt.get("status") == "deployed" and receipt.get("payloadSha256") == payload["payloadSha256"] and receipt.get("web") == identity("web") and all(states[name]["sha256"] == values[1] for name, values in SOURCE_HASHES.items()) and raw == patched:
            wait_healthy(receipt["web"]["image"]); verify_runtime(True, payload)
            print("ALREADY_DEPLOYED_AND_VERIFIED", flush=True); return
    if identity("web") != saved["web"]:
        raise RuntimeError("Web/source baseline needs investigation before deployment")
    wait_healthy(saved["web"]["image"]); verify_runtime(False)
    override = pin_original(saved)
    latest, latest_raw = validate_sources(payload)
    verify_untouched(payload, saved)
    if latest != states or latest_raw != raw or identity("web") != saved["web"]:
        raise RuntimeError("Concurrent preflight source/container drift")
    candidate_tag = "nexaflow-web:meta-sdk-readiness-" + payload["payloadSha256"][:16]
    candidate_receipt = BACKUP / "candidate-image.json"
    previous_candidate = image_id(candidate_tag, missing=True)
    if previous_candidate is not None:
        if not candidate_receipt.exists() or json.loads(private_file(candidate_receipt).read_bytes()) != {"payloadSha256": payload["payloadSha256"], "image": previous_candidate}:
            raise RuntimeError("Candidate image tag has no matching deployment record")
    build_override = BACKUP / "build.override.json"
    atomic_write(build_override, (json.dumps({"services": {"web": {"image": candidate_tag, "pull_policy": "never", "build": {"labels": proof_labels(payload)}}}}, indent=2) + "\n").encode())
    built_image = None; restarted = False
    try:
        for row in payload["files"]:
            state = states[row["path"]]
            atomic_write(RELEASE / row["path"], row["content"].encode(), state["mode"] or 0o644, state["uid"], state["gid"])
        meta = file_state(source_path(MANIFEST)); atomic_write(RELEASE / MANIFEST, patched, meta["mode"], meta["uid"], meta["gid"])
        print("SDK_SOURCE_PATCH_VERIFIED; BUILDING_WEB_ONLY", flush=True)
        compose("build", "web", override=build_override)
        built_image = image_id(candidate_tag)
        verify_image_proof(built_image, payload)
        atomic_write(candidate_receipt, (json.dumps({"payloadSha256": payload["payloadSha256"], "image": built_image}, indent=2) + "\n").encode())
        verify_untouched(payload, saved)
        if any(file_state(source_path(name, allow_missing=True), allow_missing=True)["sha256"] != values[1] for name, values in SOURCE_HASHES.items()) or source_path(MANIFEST).read_bytes() != patched or identity("web") != saved["web"]:
            raise RuntimeError("Concurrent source/container drift before web restart")
        run_override = BACKUP / "deploy.override.json"
        atomic_write(run_override, (json.dumps({"services": {"web": {"image": built_image, "pull_policy": "never"}}}, indent=2) + "\n").encode())
        restarted = True
        compose("up", "-d", "--no-deps", "--no-build", "--force-recreate", "--pull", "never", "web", override=run_override)
        wait_healthy(built_image); verify_runtime(True, payload); verify_untouched(payload, saved)
        if source_path(MANIFEST).read_bytes() != patched or any(file_state(source_path(name, allow_missing=True), allow_missing=True)["sha256"] != values[1] for name, values in SOURCE_HASHES.items()):
            raise RuntimeError("Source/manifest changed after restart")
        receipt = {"status": "deployed", "payloadSha256": payload["payloadSha256"], "web": identity("web"), "originalWeb": saved["web"], "unchangedApi": saved["api"], "unchangedWorker": saved["worker"], "selectedSourceProof": proof_labels(payload), "configuredEnvironmentUnchanged": True, "verifiedAt": datetime.datetime.now(datetime.timezone.utc).isoformat()}
        atomic_write(receipt_path, (json.dumps(receipt, indent=2) + "\n").encode())
        print("META_SDK_READINESS_WEB_DEPLOYED; ENV_API_APK_WORKER_UNCHANGED", flush=True)
    except BaseException:
        print("DEPLOY_FAILED; VALIDATING_PINNED_WEB_SOURCE_MANIFEST_ROLLBACK", file=sys.stderr, flush=True)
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
        print("META_SDK_READINESS_WEB_INSTALL_FAILED; NO_SECRET_OUTPUT", file=sys.stderr, flush=True)
        raise SystemExit(1)
