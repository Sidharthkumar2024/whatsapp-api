#!/usr/bin/env python3
# Self-contained public-source payload; prepared locally, not executed.
import base64, gzip, json
PAYLOAD = json.loads(gzip.decompress(base64.b64decode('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')))
#!/usr/bin/env python3
"""Guarded web-only deployment. Prepared locally; execute only on the verified VPS."""
import datetime
import fcntl
import gzip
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

TARGET_IP = "129.121.186.160"
BASE = "76891c3cf2359679c8bb612d543284f7507f9c25"
RELEASE = Path("/opt/nexaflow/releases") / BASE
CURRENT = Path("/opt/nexaflow/current")
BACKUP = Path("/root/nexaflow-migration/meta-policy-20261210")
MANIFEST = ".nexaflow-reviewed-source.json"
APK_PATH = "apps/web/src/lib/portalLinks.ts"
APK_SHA = "2c717ce02135cbf9c7cf11b38510c06ab171b8f4f85e2621bc173be5724b8ab7"
OLD_TAG = "nexaflow-web:before-meta-policies"
LOCAL_TAG = "nexaflow-web:local"
WEB = "nexaflow-web-1"
ENV_FILE = Path("/etc/nexaflow/production.env")
COMPOSE = ["docker", "compose", "--project-name", "nexaflow", "--env-file", str(ENV_FILE), "-f", "deploy/vps/docker-compose.prod.yml"]


def digest(data):
    return hashlib.sha256(data).hexdigest()


def command(argv, capture=False):
    result = subprocess.run(argv, cwd=RELEASE, text=True, check=True, capture_output=capture)
    return result.stdout.strip() if capture else None


def safe_path(root, name):
    rel = PurePosixPath(name)
    if rel.is_absolute() or ".." in rel.parts or not rel.parts:
        raise RuntimeError("Unsafe payload path")
    path = root.joinpath(*rel.parts)
    for item in [path, *list(path.parents)[:len(rel.parts) - 1]]:
        if item.is_symlink():
            raise RuntimeError("Symlink refused: " + name)
    if path.exists() and not path.is_file():
        raise RuntimeError("Not a regular file: " + name)
    return path


def file_state(path):
    if not path.exists():
        return {"sha256": None, "bytes": None, "mode": None, "uid": None, "gid": None}
    info = path.stat()
    return {"sha256": digest(path.read_bytes()), "bytes": info.st_size,
            "mode": stat.S_IMODE(info.st_mode), "uid": info.st_uid, "gid": info.st_gid}


def atomic_write(path, data, mode=0o644, uid=None, gid=None):
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, name = tempfile.mkstemp(prefix=".nexaflow-policy-", dir=path.parent)
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())
        os.chmod(name, mode)
        if uid is not None:
            os.chown(name, uid, gid)
        os.replace(name, path)
    finally:
        if os.path.exists(name):
            os.unlink(name)


def validate_sources(root, payload):
    states = {}
    if len(payload["files"]) != 8 or len({row["path"] for row in payload["files"]}) != 8:
        raise RuntimeError("Expected exactly eight distinct source files")
    for row in payload["files"]:
        if not row["path"].startswith("apps/web/") or not row["path"].endswith((".ts", ".tsx")):
            raise RuntimeError("Unexpected non-web source")
        data = row["content"].encode("utf-8")
        if digest(data) != row["afterSha256"] or len(data) != row["bytes"]:
            raise RuntimeError("Corrupt payload: " + row["path"])
        path = safe_path(root, row["path"])
        current = file_state(path)
        if current["sha256"] not in (row["beforeSha256"], row["afterSha256"]):
            raise RuntimeError("SOURCE_DRIFT: " + row["path"])
        states[row["path"]] = current
    for name, expected in payload["dependencies"].items():
        if file_state(safe_path(root, name))["sha256"] != expected:
            raise RuntimeError("DEPENDENCY_DRIFT: " + name)
    if file_state(safe_path(root, APK_PATH))["sha256"] != APK_SHA:
        raise RuntimeError("APK link changed; inspect before proceeding")
    manifest_path = safe_path(root, MANIFEST)
    raw = manifest_path.read_bytes()
    manifest = json.loads(raw)
    if not isinstance(manifest.get("files"), dict):
        raise RuntimeError("Invalid source manifest")
    for row in payload["files"]:
        existing = manifest["files"].get(row["path"])
        recorded = existing.get("sha256") if isinstance(existing, dict) else None
        if recorded not in (row["beforeSha256"], row["afterSha256"]):
            raise RuntimeError("MANIFEST_DRIFT: " + row["path"])
    return states, raw, manifest


def save_snapshot(root, payload, states, raw_manifest, image_id):
    meta_path = BACKUP / "snapshot.json"
    if meta_path.exists():
        snapshot = json.loads(meta_path.read_text())
        if snapshot["payloadSha256"] != payload["payloadSha256"] or snapshot["release"] != str(root):
            raise RuntimeError("Existing rollback snapshot belongs to another patch")
        if set(snapshot["files"]) != {row["path"] for row in payload["files"]}:
            raise RuntimeError("Rollback snapshot has unexpected source files")
        for row in payload["files"]:
            if snapshot["files"][row["path"]]["sha256"] != row["beforeSha256"]:
                raise RuntimeError("Rollback snapshot is not the original source")
        for name, state in snapshot["files"].items():
            if state["sha256"] is not None and digest((BACKUP / "source" / name).read_bytes()) != state["sha256"]:
                raise RuntimeError("Rollback source damaged: " + name)
        if digest((BACKUP / "source-manifest.json").read_bytes()) != snapshot["manifestSha256"]:
            raise RuntimeError("Rollback manifest damaged")
        return snapshot
    if any(states[row["path"]]["sha256"] == row["afterSha256"] for row in payload["files"]):
        raise RuntimeError("Already-patched source without matching rollback snapshot; inspect first")
    initial_manifest = json.loads(raw_manifest)
    if "metaPublicPoliciesPatch" in initial_manifest:
        raise RuntimeError("Existing policy metadata without matching rollback snapshot")
    for row in payload["files"]:
        entry = initial_manifest["files"].get(row["path"])
        if (entry.get("sha256") if isinstance(entry, dict) else None) != row["beforeSha256"]:
            raise RuntimeError("Original manifest does not match before source")
    if any(path.name not in (".deploy.lock",) for path in BACKUP.iterdir()):
        raise RuntimeError("Incomplete rollback directory; inspect it first")
    for name, state in states.items():
        if state["sha256"] is not None:
            atomic_write(BACKUP / "source" / name, (root / name).read_bytes(), 0o600)
    atomic_write(BACKUP / "source-manifest.json", raw_manifest, 0o600)
    snapshot = {"release": str(root), "payloadSha256": payload["payloadSha256"], "files": states,
                "manifestSha256": digest(raw_manifest), "manifestState": file_state(root / MANIFEST),
                "originalImage": image_id, "createdAt": datetime.datetime.now(datetime.timezone.utc).isoformat()}
    atomic_write(meta_path, (json.dumps(snapshot, indent=2) + "\n").encode(), 0o600)
    return snapshot


def patched_manifest_bytes(snapshot, payload):
    manifest = json.loads((BACKUP / "source-manifest.json").read_bytes())
    for row in payload["files"]:
        manifest["files"][row["path"]] = {"sha256": row["afterSha256"], "bytes": row["bytes"]}
    manifest["metaPublicPoliciesPatch"] = {
        "id": "meta-policy-20261210", "baseRelease": BASE, "payloadSha256": payload["payloadSha256"],
        "files": {row["path"]: row["afterSha256"] for row in payload["files"]},
        "appliedAt": snapshot["createdAt"],
    }
    return (json.dumps(manifest, indent=2) + "\n").encode()


def restore_sources(root, snapshot, payload, target_manifest):
    # Validate every rollback target before changing any of them. Never overwrite unknown edits.
    for row in payload["files"]:
        if file_state(safe_path(root, row["path"]))["sha256"] not in (
                snapshot["files"][row["path"]]["sha256"], row["afterSha256"]):
            raise RuntimeError("ROLLBACK_REFUSED_CONCURRENT_SOURCE: " + row["path"])
    if digest(safe_path(root, MANIFEST).read_bytes()) not in (snapshot["manifestSha256"], digest(target_manifest)):
        raise RuntimeError("ROLLBACK_REFUSED_CONCURRENT_MANIFEST: inspect private snapshot before recovery")
    for name, state in snapshot["files"].items():
        path = safe_path(root, name)
        if state["sha256"] is None:
            if path.exists():
                path.unlink()
        else:
            atomic_write(path, (BACKUP / "source" / name).read_bytes(), state["mode"], state["uid"], state["gid"])
    state = snapshot["manifestState"]
    atomic_write(root / MANIFEST, (BACKUP / "source-manifest.json").read_bytes(), state["mode"], state["uid"], state["gid"])
    for name, state in snapshot["files"].items():
        if file_state(root / name)["sha256"] != state["sha256"]:
            raise RuntimeError("Source restore verification failed: " + name)
    if digest((root / MANIFEST).read_bytes()) != snapshot["manifestSha256"]:
        raise RuntimeError("Manifest restore verification failed")


def apply_sources(root, payload, states, target_manifest):
    for row in payload["files"]:
        if states[row["path"]]["sha256"] != row["afterSha256"]:
            old = states[row["path"]]
            atomic_write(root / row["path"], row["content"].encode(), old["mode"] or 0o644, old["uid"], old["gid"])
    old = file_state(root / MANIFEST)
    atomic_write(root / MANIFEST, target_manifest, old["mode"], old["uid"], old["gid"])
    for row in payload["files"]:
        if file_state(root / row["path"])["sha256"] != row["afterSha256"]:
            raise RuntimeError("Patch write verification failed: " + row["path"])


def wait_healthy():
    deadline = time.monotonic() + 60
    while time.monotonic() < deadline:
        state = command(["docker", "inspect", WEB, "--format", "{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}"], True)
        if state == "running healthy":
            return
        if state.startswith(("exited", "dead", "restarting")) or state.endswith(" unhealthy"):
            raise RuntimeError("Web container failed health check: " + state)
        time.sleep(2)
    raise RuntimeError("Web health not confirmed within 60 seconds")


def verify_pages():
    expected = {"/privacy-policy": "Privacy Policy", "/terms-and-conditions": "Terms &amp; Conditions",
                "/refund-cancellation": "Refund &amp; Cancellation", "/data-deletion": "Data Deletion Instructions"}
    for route, title in expected.items():
        html = command(["docker", "exec", WEB, "wget", "-qO-", "http://127.0.0.1:3000" + route], True)
        if title not in html or "D-13 KHNO.62/10/1" not in html or "hello@nexadly.com" not in html:
            raise RuntimeError("Public policy content missing: " + route)
        print("POLICY_OK", route, flush=True)


def main():
    os.umask(0o077)
    if "PAYLOAD" in globals():
        payload = globals()["PAYLOAD"]
    else:
        payload = json.loads(gzip.decompress(Path(__file__).with_name("policy-payload.json.gz").read_bytes()))
    actual_payload_sha = digest(json.dumps({k: v for k, v in payload.items() if k != "payloadSha256"}, sort_keys=True, separators=(",", ":")).encode())
    if actual_payload_sha != payload["payloadSha256"] or payload["baseCommit"] != BASE:
        raise RuntimeError("Payload identity mismatch")
    if os.geteuid() != 0:
        raise RuntimeError("Run on the authenticated root console")
    if TARGET_IP not in subprocess.check_output(["hostname", "-I"], text=True).split():
        raise RuntimeError("Wrong VPS")
    if CURRENT.resolve(strict=True) != RELEASE or not RELEASE.is_dir():
        raise RuntimeError("Current release changed; inspect before deploying")
    if not ENV_FILE.is_file():
        raise RuntimeError("Existing production environment file is missing")
    if BACKUP.is_symlink() or BACKUP.parent.is_symlink():
        raise RuntimeError("Unsafe rollback directory")
    # The only writes before full source validation are the private advisory lock.
    BACKUP.mkdir(mode=0o700, parents=True, exist_ok=True)
    with (BACKUP / ".deploy.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise RuntimeError("Another policy deployment is active")
        states, raw, manifest = validate_sources(RELEASE, payload)
        image_id = command(["docker", "inspect", WEB, "--format", "{{.Image}}"], True)
        if not re.fullmatch(r"sha256:[0-9a-f]{64}", image_id):
            raise RuntimeError("Invalid live web image identity")
        snapshot = save_snapshot(RELEASE, payload, states, raw, image_id)
        target_manifest = patched_manifest_bytes(snapshot, payload)
        if digest(raw) not in (snapshot["manifestSha256"], digest(target_manifest)):
            raise RuntimeError("Manifest changed outside selected patch; inspect before proceeding")
        receipt_path = BACKUP / "result.json"
        if receipt_path.exists():
            receipt = json.loads(receipt_path.read_text())
            if (receipt.get("status") == "deployed" and receipt.get("payloadSha256") == payload["payloadSha256"]
                    and receipt.get("webImage") == image_id
                    and all(states[row["path"]]["sha256"] == row["afterSha256"] for row in payload["files"])
                    and manifest.get("metaPublicPoliciesPatch", {}).get("payloadSha256") == payload["payloadSha256"]):
                wait_healthy()
                verify_pages()
                print("ALREADY_DEPLOYED_AND_VERIFIED", flush=True)
                return
        existing_tag = subprocess.run(["docker", "image", "inspect", OLD_TAG, "--format", "{{.Id}}"], cwd=RELEASE, text=True, capture_output=True)
        if existing_tag.returncode == 0 and existing_tag.stdout.strip() != snapshot["originalImage"]:
            raise RuntimeError("Rollback tag already refers to a different image")
        command(["docker", "image", "tag", snapshot["originalImage"], OLD_TAG])
        # Recheck every source and the manifest after the rollback snapshot, before any source write.
        latest, latest_raw, latest_manifest = validate_sources(RELEASE, payload)
        if latest != states or latest_raw != raw:
            raise RuntimeError("Source changed during preflight")
        if command(["docker", "inspect", WEB, "--format", "{{.Image}}"], True) != image_id:
            raise RuntimeError("Live web image changed during preflight")
        restart_attempted = False
        try:
            apply_sources(RELEASE, payload, states, target_manifest)
            print("SOURCE_PATCH_VERIFIED; BUILDING_WEB_ONLY", flush=True)
            command(COMPOSE + ["build", "web"])
            restart_attempted = True
            command(COMPOSE + ["up", "-d", "--no-deps", "--no-build", "web"])
            wait_healthy()
            verify_pages()
            new_image = command(["docker", "inspect", WEB, "--format", "{{.Image}}"], True)
            receipt = {"status": "deployed", "payloadSha256": payload["payloadSha256"], "webImage": new_image,
                       "originalWebImage": snapshot["originalImage"], "verifiedAt": datetime.datetime.now(datetime.timezone.utc).isoformat()}
            atomic_write(receipt_path, (json.dumps(receipt, indent=2) + "\n").encode(), 0o600)
            print("POLICY_WEB_DEPLOYED_AND_HEALTHY", flush=True)
        except BaseException:
            print("Deployment failed; restoring selected source and manifest", file=sys.stderr, flush=True)
            restore_sources(RELEASE, snapshot, payload, target_manifest)
            command(["docker", "image", "tag", snapshot["originalImage"], LOCAL_TAG])
            if restart_attempted:
                command(COMPOSE + ["up", "-d", "--no-deps", "--no-build", "web"])
                wait_healthy()
            atomic_write(receipt_path, (json.dumps({"status": "rolled_back", "payloadSha256": payload["payloadSha256"]}) + "\n").encode(), 0o600)
            print("SELECTED_SOURCE_AND_MANIFEST_RESTORED", file=sys.stderr, flush=True)
            raise


if __name__ == "__main__":
    try:
        main()
    except BaseException as error:
        print("POLICY_DEPLOY_FAILED:", str(error), file=sys.stderr, flush=True)
        raise SystemExit(1)
